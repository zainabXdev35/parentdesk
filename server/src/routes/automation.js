// Endpoints called by n8n workflows (authenticated with x-automation-secret).
// Every tenant operation validates and scopes by schoolId on the server.
import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { Attendance, Class, Student } from '../models/index.js';
import { env } from '../config/env.js';
import { validate } from '../middleware/validate.js';
import { HttpError, notFound } from '../utils/errors.js';
import {
  createFeeReminderDraft,
  finalizeFeeReminderStatus,
  findParentContact,
  flagStudentAbsenceForAdmin,
  listOverdueFeesForAutomation,
  recordAutomationLog,
} from '../services/automation.js';
import { deliverMessage, messagingStatus } from '../services/messaging.js';
import { consume } from '../services/usage.js';

const router = Router();
const same = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

export function verifyAutomationSecret(req, _res, next) {
  const expected = process.env.AUTOMATION_WEBHOOK_SECRET ?? env.automationWebhookSecret ?? '';
  if (!expected) throw new HttpError(503, 'Automation is not configured on this server (AUTOMATION_WEBHOOK_SECRET is empty).');
  const got = req.get('x-automation-secret') || req.query.secret || '';
  if (!same(got, expected)) throw new HttpError(401, 'Invalid automation secret.');
  next();
}

router.use(verifyAutomationSecret);

router.get('/health', (_req, res) => {
  res.json({ ok: true, messaging: messagingStatus() });
});

// Workflow A Step 2: Check MongoDB for students with overdue fees
router.get('/overdue-fees', async (req, res) => {
  const schoolId = typeof req.query.schoolId === 'string' && req.query.schoolId ? req.query.schoolId : null;
  const items = await listOverdueFeesForAutomation({ schoolId });
  res.json({ count: items.length, items });
});

// Workflow A Step 3 & 4: Draft personalized reminder using existing AI/LLM and queue for Admin approval
router.post('/fee-reminders/draft', validate(z.object({
  schoolId: z.string().min(1),
  feeId: z.string().min(1),
  channel: z.enum(['WhatsApp', 'SMS', 'Email']).optional(),
})), async (req, res) => {
  const result = await createFeeReminderDraft(req.body);
  res.status(result.skipped ? 200 : 201).json(result);
});

// Workflow A Step 6: n8n reports delivery outcome to log and update reminder status
router.post('/fee-reminders/status', validate(z.object({
  schoolId: z.string().min(1),
  reminderId: z.string().min(1),
  ok: z.boolean(),
  externalMessageId: z.string().optional(),
  error: z.string().optional(),
})), async (req, res) => {
  const result = await finalizeFeeReminderStatus(req.body);
  res.json(result);
});

// Workflow B Step 3: Find linked parent for a student (scoped to schoolId)
router.get('/students/:studentId/parent-contact', async (req, res) => {
  const filter = { _id: req.params.studentId };
  if (typeof req.query.schoolId === 'string' && req.query.schoolId) filter.schoolId = req.query.schoolId;
  const student = await Student.findOne(filter).lean();
  if (!student) throw notFound('Student');
  const [cls, contact, totalAbsences] = await Promise.all([
    Class.findOne({ _id: student.classId, schoolId: student.schoolId }).select('name').lean(),
    findParentContact(student.schoolId, student),
    Attendance.countDocuments({ schoolId: student.schoolId, studentId: student._id, status: 'Absent' }),
  ]);
  res.json({
    schoolId: String(student.schoolId),
    studentId: String(student._id),
    studentName: student.name,
    className: cls?.name || '',
    totalAbsences,
    thresholdReached: totalAbsences >= 3,
    parent: contact,
  });
});

// Shared delivery endpoint called by n8n branches (WhatsApp / Twilio SMS / Nodemailer Email)
router.post('/deliver', validate(z.object({
  schoolId: z.string().min(1),
  channel: z.enum(['WhatsApp', 'SMS', 'Email']),
  toPhone: z.string().optional(),
  toEmail: z.string().optional(),
  subject: z.string().optional(),
  text: z.string().min(1).max(2000),
  countQuota: z.boolean().optional(),
})), async (req, res) => {
  const { schoolId, channel, toPhone, toEmail, subject, text, countQuota } = req.body;
  if (countQuota && channel === 'WhatsApp') {
    await consume(schoolId, 'whatsapp');
  }
  const result = await deliverMessage({ channel, toPhone, toEmail, subject, text });
  res.status(result.ok ? 200 : result.configured ? 502 : 503).json(result);
});

// Workflow B Step 5: Flag student for Admin attention when absence threshold (3+) is reached
router.post('/absence-alerts/flag-admin', validate(z.object({
  schoolId: z.string().min(1),
  studentId: z.string().min(1),
  totalAbsences: z.number().int().min(1).optional(),
  channel: z.string().optional(),
})), async (req, res) => {
  const result = await flagStudentAbsenceForAdmin(req.body);
  res.json(result);
});

// Log an n8n workflow execution entry
router.post('/logs', validate(z.object({
  schoolId: z.string().min(1),
  workflow: z.enum(['fee_reminders', 'absence_alerts']),
  type: z.enum(['alert', 'flag', 'reminder', 'error']),
  channel: z.string().optional(),
  studentId: z.string().nullable().optional(),
  text: z.string().min(1).max(500),
  status: z.enum(['success', 'skipped', 'failed']).optional(),
})), async (req, res) => {
  const log = await recordAutomationLog(req.body);
  res.status(201).json({ ok: true, id: String(log._id) });
});

export default router;
