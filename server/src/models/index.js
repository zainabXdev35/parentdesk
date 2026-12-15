// ─────────────────────────────────────────────────────────────────────────────
// DATA MODELS (what we store). Think of each model as a table in the database.
//
// THE MOST IMPORTANT RULE (multi-school / "multi-tenant"): every model except School, Invite and
// the platform owner's account has a `schoolId`. Every query filters by it, and the value always
// comes from the logged-in user's token, never from the request. That is what stops School A
// from seeing School B.
// ─────────────────────────────────────────────────────────────────────────────
import mongoose from 'mongoose';
const { Schema, model } = mongoose;
const ObjectId = Schema.Types.ObjectId;

const tenant = { schoolId: { type: ObjectId, ref: 'School', required: true, index: true } };
const opts = { timestamps: true };

// ── Schools (the customers) ──
export const School = model('School', (() => {
  const s = new Schema({
  name: { type: String, required: true, trim: true },
  slug: { type: String, required: true, unique: true },
  timezone: { type: String, default: 'Asia/Karachi' },
  plan: { type: String, enum: ['trial', 'standard', 'pro'], default: 'trial' },
  status: { type: String, enum: ['trial', 'active', 'suspended'], default: 'trial' },
  trialEndsAt: { type: Date, default: null },
  limits: { type: Schema.Types.Mixed, default: {} },   // copy of the plan's limits; the platform owner may override
  dataVersion: { type: Number, default: 0 },           // goes up on every change; lets apps ask "anything new?" cheaply
  chatwootAccountId: { type: String, default: '' },    // (older field, unused)
  // This school's Chatwoot workspace: { accountId, websiteToken, hmacToken, botToken?, baseUrl? }. SECRET: never sent to browsers.
  chat: { type: Schema.Types.Mixed, default: {} },
}, opts);
  s.index({ 'chat.accountId': 1 });
  return s;
})());

// A code the platform owner hands to a school so it may register (when REGISTRATION_MODE=invite)
export const Invite = model('Invite', new Schema({
  code: { type: String, required: true, unique: true },
  plan: { type: String, enum: ['trial', 'standard', 'pro'], default: 'trial' },
  trialDays: { type: Number, default: 14 },            // 0 = the school starts as fully active (e.g. already paid)
  expiresAt: { type: Date, default: null },
  note: { type: String, default: '' },
  usedBySchoolId: { type: ObjectId, default: null },
  usedAt: { type: Date, default: null },
}, opts));

// Counts what a school uses each month (AI replies, WhatsApp messages) so we can cap and bill.
export const Usage = model('Usage', (() => {
  const s = new Schema({ ...tenant, month: { type: String, required: true }, aiReplies: { type: Number, default: 0 }, whatsapp: { type: Number, default: 0 } }, opts);
  s.index({ schoolId: 1, month: 1 }, { unique: true });
  return s;
})());

export const User = model('User', new Schema({
  // The platform owner ("superadmin") belongs to no school, so schoolId is optional only for them.
  schoolId: { type: ObjectId, ref: 'School', index: true, required() { return this.role !== 'superadmin'; } },
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true },
  role: { type: String, enum: ['superadmin', 'admin', 'teacher', 'parent'], required: true },
  phone: { type: String, default: '' },
  active: { type: Boolean, default: true },
  emailVerified: { type: Boolean, default: false },    // enforced once Brevo emails are connected
  mustChangePassword: { type: Boolean, default: false },
}, opts));

export const Class = model('Class', (() => {
  const s = new Schema({
    ...tenant,
    name: { type: String, required: true, trim: true },       // e.g. "Class 8-A"
    nameKey: { type: String, required: true },                // lowercase copy used for matching
    room: { type: String, default: '' },
    teacherIds: [{ type: ObjectId, ref: 'User' }],            // teachers who may mark this class's attendance
  }, opts);
  s.index({ schoolId: 1, nameKey: 1 }, { unique: true });
  return s;
})());

export const Student = model('Student', (() => {
  const s = new Schema({
    ...tenant,
    classId: { type: ObjectId, ref: 'Class', required: true, index: true },
    name: { type: String, required: true, trim: true },
    roll: { type: Number, default: 1 },
    parentName: { type: String, default: '' },
    parentPhone: { type: String, default: '' },
  }, opts);
  s.index({ schoolId: 1, classId: 1 });
  return s;
})());

// Which parent accounts may see which student (a parent can have several children).
export const ParentLink = model('ParentLink', (() => {
  const s = new Schema({ ...tenant, parentId: { type: ObjectId, ref: 'User', required: true }, studentId: { type: ObjectId, ref: 'Student', required: true } }, opts);
  s.index({ parentId: 1, studentId: 1 }, { unique: true });
  s.index({ schoolId: 1, studentId: 1 });
  return s;
})());

export const Attendance = model('Attendance', (() => {
  const s = new Schema({
    ...tenant,
    studentId: { type: ObjectId, ref: 'Student', required: true },
    classId: { type: ObjectId, ref: 'Class', required: true },
    date: { type: String, required: true },                  // "YYYY-MM-DD"
    status: { type: String, enum: ['Present', 'Absent', 'Late'], required: true },
    markedBy: { type: ObjectId, ref: 'User' },
  }, opts);
  s.index({ studentId: 1, date: 1 }, { unique: true });      // one record per student per day
  s.index({ schoolId: 1, classId: 1, date: 1 });
  return s;
})());

// Records that a class's attendance has been submitted for a day.
export const AttendanceSession = model('AttendanceSession', (() => {
  const s = new Schema({ ...tenant, classId: { type: ObjectId, required: true }, date: { type: String, required: true }, submittedBy: ObjectId, submittedAt: Date }, opts);
  s.index({ classId: 1, date: 1 }, { unique: true });
  return s;
})());

export const Fee = model('Fee', (() => {
  const s = new Schema({
    ...tenant,
    studentId: { type: ObjectId, ref: 'Student', required: true, index: true },
    invoiceNo: { type: String, required: true },
    term: { type: String, required: true },                  // e.g. "November 2026"
    amount: { type: Number, required: true, min: 0 },
    dueDate: { type: String, required: true },               // "YYYY-MM-DD"
    paidAt: { type: Date, default: null },                   // null = unpaid. Status is DERIVED, never stored.
  }, opts);
  s.index({ schoolId: 1, invoiceNo: 1 }, { unique: true });
  return s;
})());

// ── Subjects, assessments and scores (replaces the old single-subject "Mark") ──
export const Subject = model('Subject', (() => {
  const s = new Schema({ ...tenant, name: { type: String, required: true, trim: true }, nameKey: { type: String, required: true } }, opts);
  s.index({ schoolId: 1, nameKey: 1 }, { unique: true });
  return s;
})());

// "Subject X is taught in Class Y by Teacher Z". This is what decides who may enter marks.
export const ClassSubject = model('ClassSubject', (() => {
  const s = new Schema({ ...tenant, classId: { type: ObjectId, required: true }, subjectId: { type: ObjectId, required: true }, teacherId: { type: ObjectId, default: null } }, opts);
  s.index({ classId: 1, subjectId: 1 }, { unique: true });
  return s;
})());

// A named test for one subject in one class, e.g. "Quiz 1" out of 20.
export const Assessment = model('Assessment', (() => {
  const s = new Schema({
    ...tenant,
    classId: { type: ObjectId, required: true }, subjectId: { type: ObjectId, required: true },
    name: { type: String, required: true, trim: true, maxlength: 40 },
    max: { type: Number, default: 100, min: 1 }, weight: { type: Number, default: 1, min: 0 }, order: { type: Number, default: 0 },
  }, opts);
  s.index({ schoolId: 1, classId: 1, subjectId: 1 });
  return s;
})());

// One student's mark for one assessment. No record = not entered yet (different from a real 0).
export const Score = model('Score', (() => {
  const s = new Schema({ ...tenant, studentId: { type: ObjectId, required: true }, assessmentId: { type: ObjectId, required: true }, score: { type: Number, required: true, min: 0 } }, opts);
  s.index({ studentId: 1, assessmentId: 1 }, { unique: true });
  s.index({ assessmentId: 1 });
  return s;
})());

// OLD single-subject marks from version 1. Kept only so scripts/migrate-v2.js can convert them.
export const LegacyMark = model('Mark', (() => {
  const s = new Schema({ ...tenant, studentId: ObjectId, subject: String, quiz1: Number, midterm: Number }, opts);
  return s;
})());

export const Comment = model('Comment', (() => {
  const s = new Schema({
    ...tenant,
    studentId: { type: ObjectId, ref: 'Student', required: true },
    status: { type: String, enum: ['none', 'review', 'approved', 'rejected'], default: 'none' },
    text: { type: String, default: '', maxlength: 2000 },
    approvedBy: ObjectId,
    approvedAt: Date,
  }, opts);
  s.index({ studentId: 1 }, { unique: true });
  return s;
})());

export const Ticket = model('Ticket', (() => {
  const s = new Schema({
    ...tenant,
    number: { type: Number, required: true },
    studentId: { type: ObjectId, ref: 'Student' },
    parentId: { type: ObjectId, ref: 'User' },
    parentName: String,
    childName: String,
    question: { type: String, required: true, maxlength: 2000 },
    note: { type: String, default: '' },
    channel: { type: String, default: 'Chatbot' },
    status: { type: String, enum: ['open', 'resolved'], default: 'open' },
    reply: { type: String, default: '' },
  }, opts);
  s.index({ schoolId: 1, number: 1 }, { unique: true });
  return s;
})());

export const Notification = model('Notification', (() => {
  const s = new Schema({
    ...tenant,
    studentId: { type: ObjectId, ref: 'Student', default: null },   // null = school-wide notice
    type: { type: String, enum: ['absence', 'fee', 'result', 'notice'], required: true },
    channel: { type: String, default: 'In-app' },
    title: { type: String, required: true },
    body: { type: String, required: true },
    readBy: [{ type: ObjectId }],
  }, opts);
  s.index({ schoolId: 1, createdAt: -1 });
  return s;
})());

export const AuditLog = model('AuditLog', (() => {
  const s = new Schema({ ...tenant, userId: ObjectId, userLabel: String, action: { type: String, required: true }, target: { type: String, default: '' } }, opts);
  s.index({ schoolId: 1, createdAt: -1 });
  return s;
})());

// ── Knowledge Base: documents a school uploads for the chatbot to learn from ──
export const Document = model('Document', new Schema({
  ...tenant,
  title: { type: String, required: true, trim: true, maxlength: 120 },
  filename: { type: String, default: '' },
  mime: { type: String, default: '' },
  size: { type: Number, default: 0 },
  // WHO the chatbot may quote this to: parents (everyone), teachers (staff + teachers), staff (admins only)
  audience: { type: String, enum: ['parents', 'teachers', 'staff'], default: 'parents' },
  status: { type: String, enum: ['processing', 'ready', 'failed'], default: 'processing' },
  error: { type: String, default: '' },
  pages: { type: Number, default: 0 },
  chunkCount: { type: Number, default: 0 },
  indexed: { type: Boolean, default: false },          // true once every passage has an embedding (the AI can search it)
  indexing: { type: Boolean, default: false },         // an indexing job is running right now
  indexModel: { type: String, default: '' },           // which embedding model/size made the vectors (re-index when it changes)
  indexError: { type: String, default: '' },
  cloudinaryPublicId: { type: String, default: '' },   // optional persistent file in Cloudinary
  cloudinaryResourceType: { type: String, default: 'raw' },
  uploadedBy: ObjectId,
}, opts));

export const DocChunk = model('DocChunk', (() => {
  const s = new Schema({
    ...tenant,
    documentId: { type: ObjectId, required: true },
    audience: { type: String, default: 'parents' },    // copied from the document so search can filter without a join
    index: Number, page: Number,
    text: { type: String, required: true },
    embedding: { type: [Number], default: undefined }, // the passage as numbers (filled by services/indexing.js)
    model: { type: String, default: '' },
  }, opts);
  s.index({ schoolId: 1, documentId: 1 });
  return s;
})());

// One record per Chatwoot conversation the assistant takes part in (so the admin can see handoffs and counts).
export const Conversation = model('Conversation', (() => {
  const s = new Schema({
    ...tenant,
    accountId: { type: String, required: true },
    chatwootConversationId: { type: Number, required: true },
    contactName: { type: String, default: '' },
    userId: { type: ObjectId, default: null },              // set only when the person was VERIFIED as one of our users
    role: { type: String, default: 'visitor' },             // parent | teacher | admin | visitor
    status: { type: String, enum: ['bot', 'human', 'resolved'], default: 'bot' },
    lastQuestion: { type: String, default: '' },
    lastStaffReply: { type: String, default: '' },
    learnedAt: { type: Date, default: null },
    learnedDocId: { type: ObjectId, default: null },
    qaItems: {
      type: [{
        question: { type: String, default: '' },
        answer: { type: String, default: '' },
        createdAt: { type: Date, default: Date.now },
        learnedAt: { type: Date, default: null },
      }],
      default: [],
    },
    handoffReason: { type: String, default: '' },
    botReplies: { type: Number, default: 0 },
    history: { type: [{ role: String, text: String, at: Date }], default: [] },   // last few turns, for follow-up questions
    processedIds: { type: [Number], default: [] },          // webhook de-duplication
  }, opts);
  s.index({ accountId: 1, chatwootConversationId: 1 }, { unique: true });
  s.index({ schoolId: 1, updatedAt: -1 });
  return s;
})());

// Gives out 1, 2, 3… per school (used for invoice and ticket numbers).
export const Counter = model('Counter', (() => {
  const s = new Schema({ schoolId: { type: ObjectId, required: true }, key: { type: String, required: true }, seq: { type: Number, default: 0 } });
  s.index({ schoolId: 1, key: 1 }, { unique: true });
  return s;
})());

export async function nextSeq(schoolId, key) {
  const c = await Counter.findOneAndUpdate({ schoolId, key }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after' });
  return c.seq;
}

// ── Automation Layer: Fee reminder approval queue & n8n workflow logs ──
export const Reminder = model('Reminder', (() => {
  const s = new Schema({
    ...tenant,
    feeId: { type: ObjectId, ref: 'Fee', required: true },
    studentId: { type: ObjectId, ref: 'Student', required: true },
    parentId: { type: ObjectId, ref: 'User', default: null },
    studentName: { type: String, required: true },
    className: { type: String, default: '' },
    parentName: { type: String, default: '' },
    parentPhone: { type: String, default: '' },
    parentEmail: { type: String, default: '' },
    invoiceNo: { type: String, required: true },
    term: { type: String, required: true },
    amount: { type: Number, required: true, min: 0 },
    dueDate: { type: String, required: true },
    daysOverdue: { type: Number, default: 0 },
    draft: { type: String, required: true, maxlength: 2000 },
    channel: { type: String, enum: ['WhatsApp', 'SMS', 'Email'], default: 'WhatsApp' },
    status: { type: String, enum: ['pending', 'sent', 'rejected'], default: 'pending' },
    approvedBy: { type: ObjectId, default: null },
    approvedAt: { type: Date, default: null },
    sentAt: { type: Date, default: null },
    deliveryError: { type: String, default: '' },
    externalMessageId: { type: String, default: '' },
  }, opts);
  s.index({ schoolId: 1, status: 1, createdAt: -1 });
  s.index({ schoolId: 1, feeId: 1 });
  return s;
})());

export const AutomationLog = model('AutomationLog', (() => {
  const s = new Schema({
    ...tenant,
    workflow: { type: String, enum: ['fee_reminders', 'absence_alerts'], required: true },
    type: { type: String, enum: ['alert', 'flag', 'reminder', 'error'], required: true },
    channel: { type: String, default: '' },
    studentId: { type: ObjectId, ref: 'Student', default: null },
    text: { type: String, required: true },
    status: { type: String, enum: ['success', 'skipped', 'failed'], default: 'success' },
    meta: { type: Schema.Types.Mixed, default: {} },
  }, opts);
  s.index({ schoolId: 1, createdAt: -1 });
  return s;
})());
