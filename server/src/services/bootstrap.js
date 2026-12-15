// Builds EVERYTHING the logged-in user's screens need, in one call (GET /api/bootstrap).
// What you get depends on your role:
//   admin   → whole school        teacher → only their classes        parent → only their children
// (The React app only calls this when GET /api/version says something changed.)
import {
  Attendance, AttendanceSession, AuditLog, AutomationLog, Class, Comment, Conversation, Document, Fee, Notification, ParentLink, Reminder, Student, Ticket, User,
} from '../models/index.js';
import { env } from '../config/env.js';
import { stampLabel, todayISO } from '../utils/dates.js';
import {
  avatarFor, initialsOf, serializeAudit, serializeFee, serializeNotification, serializeTicket, shapeDoc,
} from './serialize.js';
import { loadCurriculum } from './curriculum.js';
import { currentCounts } from './limits.js';
import { getUsage } from './usage.js';
import { serializeAutomationLog, serializeReminder } from './automation.js';

const CODE = { Present: 'P', Absent: 'A', Late: 'L' };
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const EMPTY = { classes: [], invoices: [], reminders: [], tickets: [], notifications: [], audit: [], automationLogs: [], documents: [], conversations: [], analytics: { feeTrend: [], attTrend: [] } };

function buildFeeTrend(fees) {
  const byMonth = new Map();
  for (const f of fees) {
    const ym = String(f.dueDate || '').slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(ym)) continue;
    const entry = byMonth.get(ym) || { ym, m: MONTHS_SHORT[Number(ym.slice(5)) - 1], collected: 0, pending: 0 };
    if (f.paidAt) entry.collected += f.amount; else entry.pending += f.amount;
    byMonth.set(ym, entry);
  }
  return [...byMonth.values()].sort((a, b) => a.ym.localeCompare(b.ym)).slice(-6).map(({ m, collected, pending }) => ({ m, collected, pending }));
}

async function buildAttTrend(schoolId) {
  const rows = await Attendance.find({ schoolId }).sort({ date: -1 }).limit(3000).select('date status').lean();
  if (!rows.length) return [];
  const dates = [...new Set(rows.map((r) => r.date))].sort();
  const buckets = [];
  for (let i = 0; i < dates.length; i += 5) {
    const slice = new Set(dates.slice(i, i + 5));
    const sub = rows.filter((r) => slice.has(r.date));
    const ok = sub.filter((r) => r.status !== 'Absent').length;
    buckets.push({ w: `Wk ${buckets.length + 1}`, pct: Math.round((ok / Math.max(sub.length, 1)) * 100) });
  }
  return buckets.slice(-7);
}

const schoolInfo = async (school, user) => ({
  name: school.name, plan: school.plan, status: school.status, timezone: school.timezone, trialEndsAt: school.trialEndsAt, version: school.dataVersion,
  chatEnabled: !!(school.chat?.websiteToken && school.chat?.hmacToken && (school.chat?.publicUrl || env.chatwootPublicUrl)), // flags only: the secrets never leave the server
  ...(user.role === 'admin' ? { chatAutoLearn: env.chatAutoLearn, limits: school.limits, usage: await getUsage(school._id, school.timezone), counts: await currentCounts(school._id) } : {}),
});

export async function buildBootstrap(user, school, lock, lockMessage) {
  if (user.role === 'superadmin') return { ...EMPTY, platform: true, school: null };
  const info = await schoolInfo(school, user);
  if (lock) return { ...EMPTY, school: info, locked: { reason: lock, message: lockMessage } };

  const schoolId = user.schoolId;
  const tz = school.timezone;
  const today = todayISO(new Date(), tz);
  const month = today.slice(0, 7);

  // 1) Which students and classes may this user see?
  let students; let classes;
  if (user.role === 'admin') {
    classes = await Class.find({ schoolId }).sort({ name: 1 }).lean();
    students = await Student.find({ schoolId }).lean();
  } else if (user.role === 'teacher') {
    classes = await Class.find({ schoolId, teacherIds: user.id }).sort({ name: 1 }).lean();
    students = await Student.find({ schoolId, classId: { $in: classes.map((c) => c._id) } }).lean();
  } else {
    const links = await ParentLink.find({ schoolId, parentId: user.id }).lean();
    students = await Student.find({ schoolId, _id: { $in: links.map((l) => l.studentId) } }).lean();
    classes = await Class.find({ schoolId, _id: { $in: students.map((s) => s.classId) } }).sort({ name: 1 }).lean();
  }
  const ids = students.map((s) => s._id);
  const classIds = classes.map((c) => c._id);

  // 2) Their data (all filtered by schoolId)
  const [monthAtt, absentAll, sessions, comments, links, curriculum] = await Promise.all([
    Attendance.find({ schoolId, studentId: { $in: ids }, date: { $gte: `${month}-01`, $lte: `${month}-31` } }).lean(),
    Attendance.find({ schoolId, studentId: { $in: ids }, status: 'Absent' }).select('studentId').lean(),
    AttendanceSession.find({ schoolId, date: today, classId: { $in: classIds } }).lean(),
    Comment.find({ schoolId, studentId: { $in: ids } }).lean(),
    ParentLink.find({ schoolId, studentId: { $in: ids } }).lean(),
    loadCurriculum(schoolId, classes, user),
  ]);

  const history = {}; const todayStatus = {}; const absences = {};
  for (const a of monthAtt) {
    const sid = String(a.studentId);
    (history[sid] ||= {})[Number(a.date.slice(8))] = CODE[a.status];
    if (a.date === today) todayStatus[sid] = a.status;
  }
  for (const a of absentAll) absences[String(a.studentId)] = (absences[String(a.studentId)] || 0) + 1;
  const submitted = new Set(sessions.map((s) => String(s.classId)));
  const commentBy = new Map(comments.map((c) => [String(c.studentId), c]));
  const parentOf = new Map(links.map((l) => [String(l.studentId), String(l.parentId)]));

  const shapeStudent = (s) => {
    const id = String(s._id); const c = commentBy.get(id);
    const hidden = user.role === 'parent' && c?.status !== 'approved'; // Parents must NEVER receive AI drafts
    return {
      id, roll: s.roll, initials: initialsOf(s.name), avatarBg: avatarFor(s.name), name: s.name,
      parent: s.parentName, phone: s.parentPhone,
      parentId: user.role === 'parent' ? user.id : parentOf.get(id) || '',
      status: submitted.has(String(s.classId)) ? todayStatus[id] || 'Present' : 'Present',
      absences: absences[id] || 0, scores: curriculum.scoresByStudent.get(id) || {},
      commentStatus: hidden ? 'none' : c?.status || 'none', commentText: hidden ? '' : c?.text || '',
      draftVariant: 0, history: history[id] || {},
    };
  };

  // class teachers' names (so parents see who teaches their child)
  const teacherUsers = await User.find({ schoolId, _id: { $in: classes.flatMap((c) => c.teacherIds) } }).select('name').lean();
  const teacherName = new Map(teacherUsers.map((u) => [String(u._id), u.name]));

  const classesOut = classes.map((c) => ({
    id: c.name, dbId: String(c._id), room: c.room || '', teachers: c.teacherIds.map((t) => teacherName.get(String(t))).filter(Boolean),
    submittedToday: submitted.has(String(c._id)), isEditing: false,
    subjects: curriculum.subjectsByClass.get(String(c._id)) || [],
    students: students.filter((s) => String(s.classId) === String(c._id)).sort((a, b) => a.roll - b.roll).map(shapeStudent),
  }));

  // 3) Money, tickets, notifications, audit, documents: only what each role needs
  let fees = []; let tickets = []; let notifications = []; let audit = []; let documents = []; let conversations = []; let reminders = []; let automationLogs = [];
  let analytics = { feeTrend: [], attTrend: [] };
  if (user.role === 'admin') {
    fees = await Fee.find({ schoolId }).sort({ createdAt: -1 }).limit(1000).lean();
    reminders = await Reminder.find({ schoolId }).sort({ createdAt: -1 }).limit(300).lean();
    automationLogs = await AutomationLog.find({ schoolId }).sort({ createdAt: -1 }).limit(100).lean();
    tickets = await Ticket.find({ schoolId }).sort({ number: -1 }).limit(200).lean();
    audit = await AuditLog.find({ schoolId }).sort({ createdAt: -1 }).limit(100).lean();
    documents = await Document.find({ schoolId }).sort({ createdAt: -1 }).limit(200).lean();
    analytics = { feeTrend: buildFeeTrend(fees), attTrend: await buildAttTrend(schoolId) };
    const convs = await Conversation.find({ schoolId }).sort({ updatedAt: -1 }).limit(100).lean();
    const base = (school.chat?.publicUrl || env.chatwootPublicUrl || '').replace(/\/$/, '');
    conversations = convs.map((c) => ({
      id: String(c._id), chatId: c.chatwootConversationId, status: c.status, role: c.role, who: c.contactName || (c.role === 'visitor' ? 'Visitor' : c.role),
      question: c.lastQuestion, staffReply: c.lastStaffReply || '', learned: !!c.learnedAt,
      qaItems: (c.qaItems || []).slice().reverse().map((q) => ({ id: String(q._id), question: q.question, answer: q.answer, learned: !!q.learnedAt })),
      reason: c.handoffReason, botReplies: c.botReplies, at: stampLabel(c.updatedAt, tz),
      link: base && school.chat?.accountId ? `${base}/app/accounts/${school.chat.accountId}/conversations/${c.chatwootConversationId}` : '',
    }));
  } else if (user.role === 'parent') {
    fees = await Fee.find({ schoolId, studentId: { $in: ids } }).sort({ createdAt: -1 }).lean();
    tickets = await Ticket.find({ schoolId, parentId: user.id }).sort({ number: -1 }).lean();
    notifications = await Notification.find({ schoolId, $or: [{ studentId: { $in: ids } }, { studentId: null }] }).sort({ createdAt: -1 }).limit(100).lean();
  }

  return {
    school: info, classes: classesOut,
    invoices: fees.map((f) => serializeFee(f, today)),
    reminders: reminders.map(serializeReminder),
    tickets: tickets.map(serializeTicket),
    notifications: notifications.map((n) => serializeNotification(n, user.id)),
    audit: audit.map(serializeAudit),
    automationLogs: automationLogs.map(serializeAutomationLog),
    documents: documents.map(shapeDoc), conversations, analytics,
  };
}
