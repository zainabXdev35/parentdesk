// End-to-end tests for the Automation Layer (Workflow A: Automated Fee Reminders, Workflow B: Absence Alerts).
// Run with: npm test (uses local mock HTTP servers for n8n & Twilio; no external API keys required).
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import mongoose from 'mongoose';

const n8nCalls = { absence: [], feeSend: [] };
const twilioCalls = [];
const wahaCalls = [];
let mockN8nMode = 'succeed'; // 'succeed' | 'fail'

// Local mock n8n webhook server + local mock Twilio & WAHA API server
const mockApp = express();
mockApp.use(express.json());
mockApp.use(express.urlencoded({ extended: false }));

mockApp.post('/waha/api/sendText', (req, res) => {
  wahaCalls.push({ key: req.headers['x-api-key'], body: req.body });
  res.json({ key: { id: 'waha-msg-1' } });
});

mockApp.post('/webhook/parentdesk-absence-alert', (req, res) => {
  n8nCalls.absence.push(req.body);
  res.json({ ok: true, received: true });
});
mockApp.post('/webhook/parentdesk-fee-reminder-send', (req, res) => {
  n8nCalls.feeSend.push(req.body);
  if (mockN8nMode === 'fail') return res.status(502).json({ ok: false, error: 'Simulated n8n send failure' });
  res.json({ ok: true, externalMessageId: 'n8n-msg-123' });
});
mockApp.post('/2010-04-01/Accounts/:sid/Messages.json', (req, res) => {
  twilioCalls.push({ sid: req.params.sid, ...req.body });
  res.status(201).json({ sid: `SM-mock-${twilioCalls.length}` });
});

const mockServer = await new Promise((r) => { const s = mockApp.listen(0, '127.0.0.1', () => r(s)); });
const mockUrl = `http://127.0.0.1:${mockServer.address().port}`;

Object.assign(process.env, {
  LLM_PROVIDER: 'mock',
  AUTOMATION_WEBHOOK_SECRET: 'test-auto-secret-1234',
  N8N_ABSENCE_WEBHOOK_URL: `${mockUrl}/webhook/parentdesk-absence-alert`,
  N8N_FEE_SEND_WEBHOOK_URL: `${mockUrl}/webhook/parentdesk-fee-reminder-send`,
  TWILIO_BASE_URL: mockUrl,
  TWILIO_ACCOUNT_SID: 'AC_TEST_123',
  TWILIO_AUTH_TOKEN: 'auth_test_token',
  TWILIO_SMS_FROM: '+15550001111',
  TWILIO_WHATSAPP_FROM: 'whatsapp:+14155238886',
  WHATSAPP_PROVIDER: 'twilio',
  SMTP_HOST: '',
  SMTP_USER: '',
  SMTP_PASS: '',
});

const { connectDB } = await import('../src/config/db.js');
const M = await import('../src/models/index.js');
const { createApp } = await import('../src/app.js');
const { signToken } = await import('../src/middleware/auth.js');
const { limitsFor } = await import('../src/config/plans.js');

let server; let base; let schoolA; let schoolB;
let adminA; let teacherA; let parentA; let clsA; let studentA; let studentB; let overdueFee; let paidFee;
const made = [];

const api = async (method, path, { token, secret, body } = {}) => {
  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(secret !== undefined ? { 'x-automation-secret': secret } : {}),
  };
  const r = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, data: await r.json().catch(() => ({})) };
};

before(async () => {
  await connectDB();
  server = await new Promise((r) => { const s = createApp().listen(0, '127.0.0.1', () => r(s)); });
  base = `http://127.0.0.1:${server.address().port}`;

  schoolA = await M.School.create({
    name: 'Automation Test School A',
    slug: 'auto-a-' + Math.random().toString(36).slice(2),
    plan: 'standard',
    status: 'active',
    limits: limitsFor('standard'),
  });
  schoolB = await M.School.create({
    name: 'Automation Test School B',
    slug: 'auto-b-' + Math.random().toString(36).slice(2),
    plan: 'standard',
    status: 'active',
    limits: limitsFor('standard'),
  });
  made.push(schoolA._id, schoolB._id);

  const mk = (schoolId, name, role, extra = {}) =>
    M.User.create({ schoolId, name, email: `${name.replace(/\W/g, '')}${Math.random()}@auto.test`, role, passwordHash: 'x', ...extra });

  adminA = await mk(schoolA._id, 'Admin A', 'admin', { email: `admina.${Date.now()}@auto.test` });
  teacherA = await mk(schoolA._id, 'Teacher A', 'teacher');
  parentA = await mk(schoolA._id, 'Tariq Malik', 'parent', { phone: '0300 1112223' });
  clsA = await M.Class.create({ schoolId: schoolA._id, name: 'Class 8-A', nameKey: 'class 8-a', teacherIds: [teacherA._id] });
  studentA = await M.Student.create({ schoolId: schoolA._id, classId: clsA._id, name: 'Zoya Malik', roll: 1, parentName: 'Tariq Malik', parentPhone: '0300 1112223' });
  await M.ParentLink.create({ schoolId: schoolA._id, parentId: parentA._id, studentId: studentA._id });

  const clsB = await M.Class.create({ schoolId: schoolB._id, name: 'Class 1-A', nameKey: 'class 1-a' });
  studentB = await M.Student.create({ schoolId: schoolB._id, classId: clsB._id, name: 'Ali Khan', roll: 1, parentName: 'Imran Khan', parentPhone: '0321 9998887' });

  overdueFee = await M.Fee.create({ schoolId: schoolA._id, studentId: studentA._id, invoiceNo: 'INV-9001', term: 'November 2026', amount: 20000, dueDate: '2020-01-10' });
  paidFee = await M.Fee.create({ schoolId: schoolA._id, studentId: studentA._id, invoiceNo: 'INV-9002', term: 'October 2026', amount: 20000, dueDate: '2020-01-10', paidAt: new Date() });
  await M.Fee.create({ schoolId: schoolB._id, studentId: studentB._id, invoiceNo: 'INV-9003', term: 'November 2026', amount: 15000, dueDate: '2020-01-10' });
});

after(async () => {
  for (const id of made) {
    for (const Mod of [M.Attendance, M.AttendanceSession, M.AuditLog, M.AutomationLog, M.Class, M.Fee, M.Notification, M.ParentLink, M.Reminder, M.Student, M.Usage, M.User]) {
      await Mod.deleteMany({ schoolId: id });
    }
  }
  await M.School.deleteMany({ _id: { $in: made } });
  await new Promise((r) => server.close(r));
  await new Promise((r) => mockServer.close(r));
  await mongoose.disconnect();
});

test('AUTOMATION SECURITY: /api/automation/* rejects missing or invalid secret', async () => {
  assert.equal((await api('GET', '/api/automation/health')).status, 401);
  assert.equal((await api('GET', '/api/automation/health', { secret: 'wrong' })).status, 401);
  const ok = await api('GET', '/api/automation/health', { secret: 'test-auto-secret-1234' });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.ok, true);
  assert.equal(ok.data.messaging.sms.configured, true);
  assert.equal(ok.data.messaging.whatsapp.configured, true);
  assert.equal(ok.data.messaging.email.configured, false);
});

test('WORKFLOW A (Fee Reminders): overdue query -> AI draft -> Admin edit/approve -> n8n send -> log & notify', async () => {
  // 1) Query overdue fees scoped to schoolA (excludes paidFee and schoolB)
  const q = await api('GET', `/api/automation/overdue-fees?schoolId=${schoolA._id}`, { secret: 'test-auto-secret-1234' });
  assert.equal(q.status, 200);
  assert.equal(q.data.count, 1);
  assert.equal(q.data.items[0].feeId, String(overdueFee._id));
  assert.equal(q.data.items[0].parentPhone, '0300 1112223');

  // 2) Draft personalized message using existing AI/LLM integration
  const draftRes = await api('POST', '/api/automation/fee-reminders/draft', {
    secret: 'test-auto-secret-1234',
    body: { schoolId: String(schoolA._id), feeId: String(overdueFee._id), channel: 'WhatsApp' },
  });
  assert.equal(draftRes.status, 201);
  assert.equal(draftRes.data.skipped, false);
  assert.match(draftRes.data.reminder.draft, /Zoya Malik/);
  assert.match(draftRes.data.reminder.draft, /20,000/);
  const reminderId = draftRes.data.reminder.id;

  // Duplicate draft for same pending fee is skipped
  const dup = await api('POST', '/api/automation/fee-reminders/draft', {
    secret: 'test-auto-secret-1234',
    body: { schoolId: String(schoolA._id), feeId: String(overdueFee._id) },
  });
  assert.equal(dup.status, 200);
  assert.equal(dup.data.skipped, true);

  // 3) Admin sees pending reminder in /api/bootstrap; teacher is blocked from /api/reminders
  const admTok = signToken(adminA);
  const tchTok = signToken(teacherA);
  assert.equal((await api('GET', '/api/reminders', { token: tchTok })).status, 403);
  const boot = await api('GET', '/api/bootstrap', { token: admTok });
  assert.equal(boot.data.reminders.length, 1);
  assert.equal(boot.data.reminders[0].status, 'pending');
  assert.ok(boot.data.automationLogs.length >= 1);

  // 4) Admin approves & sends -> triggers n8n webhook -> status updated to sent + parent notified + logged
  const appRes = await api('POST', `/api/reminders/${reminderId}/approve`, {
    token: admTok,
    body: { draft: 'Edited polite reminder for Zoya Malik.', channel: 'WhatsApp' },
  });
  assert.equal(appRes.status, 200);
  assert.equal(appRes.data.ok, true);
  assert.equal(appRes.data.reminder.status, 'sent');
  assert.equal(n8nCalls.feeSend.length, 1);
  assert.equal(n8nCalls.feeSend[0].reminderId, reminderId);

  // Parent receives in-app notification too
  const parBoot = await api('GET', '/api/bootstrap', { token: signToken(parentA) });
  assert.ok(parBoot.data.notifications.some((n) => n.type === 'fee' && n.body.includes('Edited polite reminder')));
});

test('DELIVERY ENDPOINT: sends Twilio SMS/WhatsApp via /api/automation/deliver and refuses unconfigured Email honestly', async () => {
  const smsRes = await api('POST', '/api/automation/deliver', {
    secret: 'test-auto-secret-1234',
    body: { schoolId: String(schoolA._id), channel: 'SMS', toPhone: '0300 1112223', text: 'Test SMS alert' },
  });
  assert.equal(smsRes.status, 200);
  assert.equal(smsRes.data.ok, true);
  assert.equal(twilioCalls[0].To, '+923001112223');

  const emailRes = await api('POST', '/api/automation/deliver', {
    secret: 'test-auto-secret-1234',
    body: { schoolId: String(schoolA._id), channel: 'Email', toEmail: 'parent@test.pk', subject: 'Test', text: 'Test email' },
  });
  assert.equal(emailRes.status, 503);
  assert.equal(emailRes.data.ok, false);
  assert.equal(emailRes.data.configured, false);
  assert.match(emailRes.data.error, /Nodemailer SMTP is not configured/);

  // Also verify WAHA provider formatting (session, chatId, X-Api-Key)
  const prevWa = { p: process.env.WHATSAPP_PROVIDER, u: process.env.WHATSAPP_WEBHOOK_URL, t: process.env.WHATSAPP_API_TOKEN };
  try {
    process.env.WHATSAPP_PROVIDER = 'waha';
    process.env.WHATSAPP_WEBHOOK_URL = `http://127.0.0.1:${mockServer.address().port}/waha/api/sendText`;
    process.env.WHATSAPP_API_TOKEN = 'waha-test-key';
    const waRes = await api('POST', '/api/automation/deliver', {
      secret: 'test-auto-secret-1234',
      body: { schoolId: String(schoolA._id), channel: 'WhatsApp', toPhone: '0300 1112223', text: 'Test WAHA alert' },
    });
    assert.equal(waRes.status, 200);
    assert.equal(waRes.data.externalMessageId, 'waha-msg-1');
    assert.equal(wahaCalls[0].key, 'waha-test-key');
    assert.equal(wahaCalls[0].body.session, 'default');
    assert.equal(wahaCalls[0].body.chatId, '923001112223@c.us');
  } finally {
    if (prevWa.p === undefined) delete process.env.WHATSAPP_PROVIDER; else process.env.WHATSAPP_PROVIDER = prevWa.p;
    if (prevWa.u === undefined) delete process.env.WHATSAPP_WEBHOOK_URL; else process.env.WHATSAPP_WEBHOOK_URL = prevWa.u;
    if (prevWa.t === undefined) delete process.env.WHATSAPP_API_TOKEN; else process.env.WHATSAPP_API_TOKEN = prevWa.t;
  }
});

test('WORKFLOW B (Absence Alerts): teacher submits absence -> webhook fires -> parent lookup -> 3+ absences flag admin', async () => {
  // Seed 2 previous absences so today's absence is #3
  await M.Attendance.create({ schoolId: schoolA._id, studentId: studentA._id, classId: clsA._id, date: '2026-11-01', status: 'Absent', markedBy: teacherA._id });
  await M.Attendance.create({ schoolId: schoolA._id, studentId: studentA._id, classId: clsA._id, date: '2026-11-02', status: 'Absent', markedBy: teacherA._id });

  const tchTok = signToken(teacherA);
  const sub = await api('POST', '/api/attendance/submit', {
    token: tchTok,
    body: { classId: String(clsA._id), records: [{ studentId: String(studentA._id), status: 'Absent' }] },
  });
  assert.equal(sub.status, 200);
  assert.equal(sub.data.newAlerts, 1);

  // Give the async fire-and-forget webhook time to finish its Atlas lookup and POST
  for (let i = 0; i < 40 && n8nCalls.absence.length === 0; i++) await new Promise((r) => setTimeout(r, 50));
  assert.equal(n8nCalls.absence.length, 1);
  const hook = n8nCalls.absence[0];
  assert.equal(hook.student.id, String(studentA._id));
  assert.equal(hook.parent.phone, '0300 1112223');
  assert.equal(hook.totalAbsences, 3);
  assert.equal(hook.thresholdReached, true);

  // n8n calls /parent-contact and /absence-alerts/flag-admin
  const contactRes = await api('GET', `/api/automation/students/${studentA._id}/parent-contact?schoolId=${schoolA._id}`, { secret: 'test-auto-secret-1234' });
  assert.equal(contactRes.status, 200);
  assert.equal(contactRes.data.totalAbsences, 3);
  assert.equal(contactRes.data.parent.name, 'Tariq Malik');

  const flagRes = await api('POST', '/api/automation/absence-alerts/flag-admin', {
    secret: 'test-auto-secret-1234',
    body: { schoolId: String(schoolA._id), studentId: String(studentA._id), totalAbsences: 3 },
  });
  assert.equal(flagRes.status, 200);
  assert.equal(flagRes.data.flagged, true);

  const boot = await api('GET', '/api/bootstrap', { token: signToken(adminA) });
  assert.ok(boot.data.automationLogs.some((l) => l.workflow === 'absence_alerts' && l.type === 'flag' && l.text.includes('Zoya Malik')));
});

test('STUDENT CONTACT SYNC: editing student phone updates linked parent account and pending reminders', async () => {
  const extraFee = await M.Fee.create({ schoolId: schoolA._id, studentId: studentA._id, invoiceNo: 'INV-9099', term: 'December 2026', amount: 18000, dueDate: '2020-01-10' });
  const draftRes = await api('POST', '/api/automation/fee-reminders/draft', {
    secret: 'test-auto-secret-1234',
    body: { schoolId: String(schoolA._id), feeId: String(extraFee._id), channel: 'WhatsApp' },
  });
  assert.equal(draftRes.status, 201);
  assert.equal(draftRes.data.reminder.parentPhone, '0300 1112223');

  const patchRes = await api('PATCH', `/api/students/${studentA._id}`, {
    token: signToken(adminA),
    body: { parentPhone: '0323 4680532' },
  });
  assert.equal(patchRes.status, 200);

  const [updatedStudent, updatedParent, updatedReminder, contactRes] = await Promise.all([
    M.Student.findById(studentA._id).lean(),
    M.User.findById(parentA._id).lean(),
    M.Reminder.findById(draftRes.data.reminder.id).lean(),
    api('GET', `/api/automation/students/${studentA._id}/parent-contact?schoolId=${schoolA._id}`, { secret: 'test-auto-secret-1234' }),
  ]);

  assert.equal(updatedStudent.parentPhone, '0323 4680532');
  assert.equal(updatedParent.phone, '0323 4680532');
  assert.equal(updatedReminder.parentPhone, '0323 4680532');
  assert.equal(contactRes.data.parent.phone, '0323 4680532');
});
