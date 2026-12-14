// Business logic for the two n8n automation workflows:
//   A) Automated Fee Reminders (daily overdue check -> AI draft -> Admin approval -> WhatsApp/SMS/Email -> log)
//   B) Absence Alerts          (teacher marks absent -> n8n webhook -> linked parent alert -> 3+ flag admin -> log)
import { Attendance, AuditLog, AutomationLog, Class, Fee, ParentLink, Reminder, School, Student, User } from '../models/index.js';
import { env } from '../config/env.js';
import { generateText } from '../ai/index.js';
import { buildFeeReminderPrompt } from '../ai/prompt.js';
import { consume } from './usage.js';
import { logAudit, notifyAbout, touchSchool } from './helpers.js';
import { deliverMessage } from './messaging.js';
import { isoToLabel, stampLabel, todayISO } from '../utils/dates.js';
import { HttpError, notFound } from '../utils/errors.js';

const getAutomationEnv = () => ({
  secret: process.env.AUTOMATION_WEBHOOK_SECRET ?? env.automationWebhookSecret ?? '',
  absenceUrl: (process.env.N8N_ABSENCE_WEBHOOK_URL ?? env.n8nAbsenceWebhookUrl ?? '').trim(),
  feeSendUrl: (process.env.N8N_FEE_SEND_WEBHOOK_URL ?? env.n8nFeeSendWebhookUrl ?? '').trim(),
  timeoutMs: Number(process.env.N8N_TIMEOUT_MS || env.n8nTimeoutMs || 8000),
});

export const serializeReminder = (r) => ({
  id: String(r._id),
  dbId: String(r._id),
  feeId: String(r.feeId),
  studentId: String(r.studentId),
  student: r.studentName,
  className: r.className || '',
  parent: r.parentName || 'Parent',
  parentPhone: r.parentPhone || '',
  parentEmail: r.parentEmail || '',
  invoiceNo: r.invoiceNo,
  term: r.term,
  amount: r.amount,
  days: r.daysOverdue,
  channel: r.channel,
  status: r.status,
  draft: r.draft,
  deliveryError: r.deliveryError || '',
  sentAt: r.sentAt || null,
});

export const serializeAutomationLog = (l) => ({
  id: String(l._id),
  workflow: l.workflow,
  type: l.type,
  channel: l.channel || '',
  status: l.status,
  text: l.text,
  time: stampLabel(l.createdAt),
});

function diffDays(fromISO, toISO) {
  const a = new Date(`${fromISO}T00:00:00Z`).getTime();
  const b = new Date(`${toISO}T00:00:00Z`).getTime();
  return Math.max(0, Math.round((b - a) / 86400000));
}

export async function findParentContact(schoolId, student) {
  const link = await ParentLink.findOne({ schoolId, studentId: student._id }).lean();
  const parent = link ? await User.findOne({ _id: link.parentId, schoolId, active: true }).select('name email phone').lean() : null;
  const name = parent?.name || student.parentName || 'Parent';
  const phone = parent?.phone || student.parentPhone || '';
  const email = parent?.email || '';
  return { parentId: parent ? String(parent._id) : null, name, phone, email };
}

export async function recordAutomationLog({ schoolId, workflow, type, channel = '', studentId = null, text, status = 'success', meta = {} }) {
  const log = await AutomationLog.create({ schoolId, workflow, type, channel, studentId, text, status, meta });
  await touchSchool(schoolId);
  return log;
}

// ── Workflow A: Automated Fee Reminders ───────────────────────────────────────

export async function listOverdueFeesForAutomation({ schoolId = null } = {}) {
  const today = todayISO();
  const schoolFilter = { status: { $in: ['active', 'trial'] } };
  if (schoolId) schoolFilter._id = schoolId;
  const schools = await School.find(schoolFilter).select('name status trialEndsAt').lean();
  const activeSchools = schools.filter((s) => !(s.status === 'trial' && s.trialEndsAt && new Date(s.trialEndsAt) < new Date()));
  if (!activeSchools.length) return [];

  const schoolMap = new Map(activeSchools.map((s) => [String(s._id), s]));
  const schoolIds = activeSchools.map((s) => s._id);

  const overdueFees = await Fee.find({ schoolId: { $in: schoolIds }, paidAt: null, dueDate: { $lt: today } }).sort({ dueDate: 1 }).lean();
  if (!overdueFees.length) return [];

  const feeIds = overdueFees.map((f) => f._id);
  const existingReminders = await Reminder.find({ schoolId: { $in: schoolIds }, feeId: { $in: feeIds } }).select('feeId status sentAt createdAt').lean();
  const skipFeeIds = new Set();
  for (const r of existingReminders) {
    if (r.status === 'pending') skipFeeIds.add(String(r.feeId));
    if (r.status === 'sent' && r.sentAt && todayISO(new Date(r.sentAt)) === today) skipFeeIds.add(String(r.feeId));
  }

  const pendingFees = overdueFees.filter((f) => !skipFeeIds.has(String(f._id)));
  if (!pendingFees.length) return [];

  const studentIds = [...new Set(pendingFees.map((f) => String(f.studentId)))];
  const students = await Student.find({ _id: { $in: studentIds } }).lean();
  const studentMap = new Map(students.map((s) => [String(s._id), s]));
  const classIds = [...new Set(students.map((s) => String(s.classId)))];
  const classes = await Class.find({ _id: { $in: classIds } }).select('name').lean();
  const classMap = new Map(classes.map((c) => [String(c._id), c.name]));
  const links = await ParentLink.find({ studentId: { $in: studentIds } }).lean();
  const parentIds = [...new Set(links.map((l) => String(l.parentId)))];
  const parents = parentIds.length ? await User.find({ _id: { $in: parentIds }, active: true }).select('name email phone').lean() : [];
  const parentMap = new Map(parents.map((p) => [String(p._id), p]));
  const linkByStudent = new Map(links.map((l) => [String(l.studentId), String(l.parentId)]));

  const items = [];
  for (const fee of pendingFees) {
    const s = studentMap.get(String(fee.studentId));
    if (!s) continue;
    const school = schoolMap.get(String(fee.schoolId));
    const parentUser = parentMap.get(linkByStudent.get(String(s._id)));
    const parentPhone = parentUser?.phone || s.parentPhone || '';
    const parentEmail = parentUser?.email || '';
    const channel = parentPhone ? 'WhatsApp' : parentEmail ? 'Email' : 'WhatsApp';
    items.push({
      schoolId: String(fee.schoolId),
      schoolName: school?.name || 'School',
      feeId: String(fee._id),
      invoiceNo: fee.invoiceNo,
      studentId: String(s._id),
      studentName: s.name,
      className: classMap.get(String(s.classId)) || '',
      parentId: parentUser ? String(parentUser._id) : null,
      parentName: parentUser?.name || s.parentName || 'Parent',
      parentPhone,
      parentEmail,
      term: fee.term,
      amount: fee.amount,
      dueDate: fee.dueDate,
      dueDateLabel: isoToLabel(fee.dueDate),
      daysOverdue: diffDays(fee.dueDate, today),
      channel,
    });
  }
  return items;
}

export async function createFeeReminderDraft({ schoolId, feeId, channel }) {
  const [school, fee] = await Promise.all([
    School.findById(schoolId).select('name status trialEndsAt').lean(),
    Fee.findOne({ _id: feeId, schoolId }).lean(),
  ]);
  if (!school) throw notFound('School');
  if (!fee) throw notFound('Invoice');
  if (fee.paidAt) return { skipped: true, reason: 'already_paid' };

  const existingPending = await Reminder.findOne({ schoolId, feeId: fee._id, status: 'pending' }).lean();
  if (existingPending) return { skipped: true, reason: 'already_pending', reminder: serializeReminder(existingPending) };

  const student = await Student.findOne({ _id: fee.studentId, schoolId }).lean();
  if (!student) throw notFound('Student');
  const [cls, contact] = await Promise.all([
    Class.findOne({ _id: student.classId, schoolId }).select('name').lean(),
    findParentContact(schoolId, student),
  ]);

  const today = todayISO();
  const daysOverdue = fee.dueDate < today ? diffDays(fee.dueDate, today) : 0;
  const chosenChannel = ['WhatsApp', 'SMS', 'Email'].includes(channel) ? channel : (contact.phone ? 'WhatsApp' : contact.email ? 'Email' : 'WhatsApp');

  await consume(schoolId, 'aiReplies');
  const promptArgs = buildFeeReminderPrompt({
    schoolName: school.name,
    studentName: student.name,
    className: cls?.name || '',
    parentName: contact.name,
    term: fee.term,
    amount: fee.amount,
    dueDateLabel: isoToLabel(fee.dueDate),
    daysOverdue,
    channel: chosenChannel,
  });
  const draft = (await generateText(promptArgs)).replace(/\s+/g, ' ').trim().slice(0, 1500);

  const reminder = await Reminder.create({
    schoolId,
    feeId: fee._id,
    studentId: student._id,
    parentId: contact.parentId,
    studentName: student.name,
    className: cls?.name || '',
    parentName: contact.name,
    parentPhone: contact.phone,
    parentEmail: contact.email,
    invoiceNo: fee.invoiceNo,
    term: fee.term,
    amount: fee.amount,
    dueDate: fee.dueDate,
    daysOverdue,
    draft,
    channel: chosenChannel,
    status: 'pending',
  });

  await recordAutomationLog({
    schoolId,
    workflow: 'fee_reminders',
    type: 'reminder',
    channel: chosenChannel,
    studentId: student._id,
    text: `Drafted ${chosenChannel} fee reminder for ${student.name} (${fee.invoiceNo})`,
    status: 'success',
    meta: { reminderId: String(reminder._id), feeId: String(fee._id) },
  });
  await AuditLog.create({ schoolId, userLabel: 'n8n workflow', action: 'Drafted fee reminder', target: `${student.name} · ${fee.invoiceNo}` });
  return { skipped: false, reminder: serializeReminder(reminder.toObject()) };
}

async function callN8nWebhook(url, payload) {
  const { secret, timeoutMs } = getAutomationEnv();
  const headers = { 'Content-Type': 'application/json', ...(secret ? { 'x-automation-secret': secret } : {}) };
  const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(payload), signal: AbortSignal.timeout(timeoutMs) });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

export async function finalizeFeeReminderStatus({ schoolId, reminderId, ok, externalMessageId = '', error = '', actorLabel = 'n8n workflow', approvedBy = null }) {
  const reminder = await Reminder.findOne({ _id: reminderId, schoolId });
  if (!reminder) throw notFound('Reminder');

  if (!ok) {
    reminder.deliveryError = String(error || 'Delivery failed.');
    await reminder.save();
    await recordAutomationLog({
      schoolId,
      workflow: 'fee_reminders',
      type: 'error',
      channel: reminder.channel,
      studentId: reminder.studentId,
      text: `Fee reminder delivery failed for ${reminder.studentName} (${reminder.channel}): ${reminder.deliveryError}`,
      status: 'failed',
      meta: { reminderId: String(reminder._id) },
    });
    return { ok: false, reminder: serializeReminder(reminder.toObject()) };
  }

  const alreadySent = reminder.status === 'sent';
  reminder.status = 'sent';
  reminder.deliveryError = '';
  if (externalMessageId) reminder.externalMessageId = String(externalMessageId);
  if (approvedBy && !reminder.approvedBy) reminder.approvedBy = approvedBy;
  if (!reminder.approvedAt) reminder.approvedAt = new Date();
  if (!reminder.sentAt) reminder.sentAt = new Date();
  await reminder.save();

  if (!alreadySent) {
    await notifyAbout(schoolId, reminder.studentId, {
      type: 'fee',
      channel: reminder.channel,
      title: 'Fee reminder',
      body: reminder.draft,
    });
    await AuditLog.create({ schoolId, userId: approvedBy || undefined, userLabel: actorLabel, action: 'Approved fee reminder', target: `${reminder.studentName} (${reminder.channel})` });
    await recordAutomationLog({
      schoolId,
      workflow: 'fee_reminders',
      type: 'reminder',
      channel: reminder.channel,
      studentId: reminder.studentId,
      text: `Fee reminder sent to ${reminder.parentName} for ${reminder.studentName} (${reminder.channel})`,
      status: 'success',
      meta: { reminderId: String(reminder._id), externalMessageId: reminder.externalMessageId },
    });
  }
  return { ok: true, reminder: serializeReminder(reminder.toObject()) };
}

export async function approveAndSendReminder({ schoolId, reminderId, user, draft, channel }) {
  const reminder = await Reminder.findOne({ _id: reminderId, schoolId });
  if (!reminder) throw notFound('Reminder');
  if (reminder.status !== 'pending') throw new HttpError(400, `This reminder is already ${reminder.status}.`);

  if (typeof draft === 'string' && draft.trim()) reminder.draft = draft.trim().slice(0, 2000);
  if (['WhatsApp', 'SMS', 'Email'].includes(channel)) reminder.channel = channel;
  reminder.approvedBy = user.id;
  reminder.approvedAt = new Date();
  await reminder.save();

  if (reminder.channel === 'WhatsApp') await consume(schoolId, 'whatsapp');

  const { feeSendUrl } = getAutomationEnv();
  const payload = {
    event: 'fee_reminder_approved',
    schoolId: String(schoolId),
    reminderId: String(reminder._id),
    invoiceNo: reminder.invoiceNo,
    term: reminder.term,
    amount: reminder.amount,
    channel: reminder.channel,
    draft: reminder.draft,
    student: { id: String(reminder.studentId), name: reminder.studentName, className: reminder.className },
    parent: { id: reminder.parentId ? String(reminder.parentId) : null, name: reminder.parentName, phone: reminder.parentPhone, email: reminder.parentEmail },
  };

  let delivery;
  if (feeSendUrl) {
    try {
      const hook = await callN8nWebhook(feeSendUrl, payload);
      // n8n may already call /api/automation/fee-reminders/status, or return { ok, externalMessageId, error }
      const refreshed = await Reminder.findById(reminder._id).lean();
      if (refreshed?.status === 'sent') return { ok: true, via: 'n8n', reminder: serializeReminder(refreshed) };
      if (hook.ok && hook.data?.ok !== false) {
        return finalizeFeeReminderStatus({
          schoolId,
          reminderId: reminder._id,
          ok: true,
          externalMessageId: hook.data?.externalMessageId || '',
          actorLabel: `${user.name} (Admin)`,
          approvedBy: user.id,
        });
      }
      const errMsg = hook.data?.error || `n8n webhook returned HTTP ${hook.status}`;
      await finalizeFeeReminderStatus({ schoolId, reminderId: reminder._id, ok: false, error: errMsg });
      throw new HttpError(502, errMsg);
    } catch (e) {
      if (e instanceof HttpError) throw e;
      const errMsg = `Could not reach n8n fee-send webhook (${e.message}). Start n8n or check N8N_FEE_SEND_WEBHOOK_URL.`;
      await finalizeFeeReminderStatus({ schoolId, reminderId: reminder._id, ok: false, error: errMsg });
      throw new HttpError(502, errMsg);
    }
  } else {
    delivery = await deliverMessage({
      channel: reminder.channel,
      toPhone: reminder.parentPhone,
      toEmail: reminder.parentEmail,
      subject: `Fee Reminder: ${reminder.term} (${reminder.invoiceNo})`,
      text: reminder.draft,
    });
    if (!delivery.ok) {
      await finalizeFeeReminderStatus({ schoolId, reminderId: reminder._id, ok: false, error: delivery.error });
      throw new HttpError(delivery.configured ? 502 : 503, delivery.error);
    }
    return finalizeFeeReminderStatus({
      schoolId,
      reminderId: reminder._id,
      ok: true,
      externalMessageId: delivery.externalMessageId || '',
      actorLabel: `${user.name} (Admin)`,
      approvedBy: user.id,
    });
  }
}

export async function rejectFeeReminder({ schoolId, reminderId, user }) {
  const reminder = await Reminder.findOne({ _id: reminderId, schoolId });
  if (!reminder) throw notFound('Reminder');
  if (reminder.status !== 'pending') throw new HttpError(400, `This reminder is already ${reminder.status}.`);
  reminder.status = 'rejected';
  await reminder.save();
  await logAudit(user, 'Rejected fee reminder', `${reminder.studentName} · ${reminder.invoiceNo}`);
  await recordAutomationLog({
    schoolId,
    workflow: 'fee_reminders',
    type: 'reminder',
    channel: reminder.channel,
    studentId: reminder.studentId,
    text: `Admin rejected fee reminder draft for ${reminder.studentName} (${reminder.invoiceNo})`,
    status: 'skipped',
  });
  return serializeReminder(reminder.toObject());
}

// ── Workflow B: Absence Alerts ────────────────────────────────────────────────

export async function triggerAbsenceAutomation({ schoolId, classId, className, student, date, totalAbsences, markedBy }) {
  const { absenceUrl } = getAutomationEnv();
  const [school, contact] = await Promise.all([
    School.findById(schoolId).select('name').lean(),
    findParentContact(schoolId, student),
  ]);

  const firstName = student.name.split(' ')[0];
  const thresholdReached = totalAbsences >= 3;
  const message = `Assalam-o-Alaikum ${contact.name}, ${student.name} (${className}) was marked absent on ${isoToLabel(date)}.${thresholdReached ? ` This is absence #${totalAbsences}; the school administration has been notified.` : ''} — ${school?.name || 'ParentDesk'}`;

  if (!absenceUrl) {
    await recordAutomationLog({
      schoolId,
      workflow: 'absence_alerts',
      type: 'alert',
      channel: 'In-app',
      studentId: student._id,
      text: `n8n absence webhook skipped for ${student.name} (N8N_ABSENCE_WEBHOOK_URL not configured)`,
      status: 'skipped',
      meta: { totalAbsences, thresholdReached },
    });
    return { triggered: false, reason: 'not_configured' };
  }

  const payload = {
    event: 'student_absent',
    schoolId: String(schoolId),
    schoolName: school?.name || 'School',
    date,
    classId: String(classId),
    className,
    student: { id: String(student._id), name: student.name, firstName, roll: student.roll },
    parent: { id: contact.parentId, name: contact.name, phone: contact.phone, email: contact.email },
    totalAbsences,
    threshold: 3,
    thresholdReached,
    markedBy: markedBy ? { id: String(markedBy.id), name: markedBy.name } : null,
    message,
  };

  try {
    const res = await callN8nWebhook(absenceUrl, payload);
    if (!res.ok) {
      await recordAutomationLog({
        schoolId,
        workflow: 'absence_alerts',
        type: 'error',
        studentId: student._id,
        text: `n8n absence webhook returned HTTP ${res.status} for ${student.name}`,
        status: 'failed',
      });
      return { triggered: false, status: res.status };
    }
    return { triggered: true, status: res.status };
  } catch (e) {
    await recordAutomationLog({
      schoolId,
      workflow: 'absence_alerts',
      type: 'error',
      studentId: student._id,
      text: `n8n absence webhook unreachable for ${student.name}: ${e.message}`,
      status: 'failed',
    });
    return { triggered: false, error: e.message };
  }
}

export async function flagStudentAbsenceForAdmin({ schoolId, studentId, totalAbsences, channel = 'In-app' }) {
  const student = await Student.findOne({ _id: studentId, schoolId }).lean();
  if (!student) throw notFound('Student');
  const cls = await Class.findOne({ _id: student.classId, schoolId }).select('name').lean();
  const count = totalAbsences ?? await Attendance.countDocuments({ schoolId, studentId: student._id, status: 'Absent' });

  await AuditLog.create({
    schoolId,
    userLabel: 'n8n workflow',
    action: 'Flagged 3+ absences',
    target: `${student.name} (${cls?.name || ''}) · ${count} absences`,
  });
  await recordAutomationLog({
    schoolId,
    workflow: 'absence_alerts',
    type: 'flag',
    channel,
    studentId: student._id,
    text: `Flagged to admin: ${student.name} reached ${count} absences`,
    status: 'success',
    meta: { totalAbsences: count },
  });

  // Optionally email school admins if SMTP is configured
  const admins = await User.find({ schoolId, role: 'admin', active: true }).select('email name').lean();
  let adminNotifiedEmail = false;
  for (const adm of admins) {
    if (!adm.email) continue;
    const r = await deliverMessage({
      channel: 'Email',
      toEmail: adm.email,
      subject: `Attendance Alert: ${student.name} reached ${count} absences`,
      text: `Hello ${adm.name},\n\n${student.name} (${cls?.name || 'Class'}) has reached ${count} total absences and has been flagged for administrative attention in ParentDesk.\n`,
    });
    if (r.ok) adminNotifiedEmail = true;
  }

  return { ok: true, flagged: true, totalAbsences: count, adminNotifiedEmail };
}
