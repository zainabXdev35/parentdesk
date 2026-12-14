// Fills the database with a ready-to-demo school.   Run:  npm run seed
// Safe to run again: it deletes the old demo school first, then recreates it.
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import {
  Assessment, Attendance, AttendanceSession, AuditLog, Class, ClassSubject, Comment, Conversation, Counter, DocChunk, Document, Fee, Invite, LegacyMark,
  Notification, ParentLink, School, Score, Student, Subject, Ticket, Usage, User,
} from '../src/models/index.js';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { hashPassword } from '../src/utils/passwords.js';
import { ingestDocument } from '../src/services/documents.js';
import { indexDocument } from '../src/services/indexing.js';
import { todayISO } from '../src/utils/dates.js';
import { limitsFor } from '../src/config/plans.js';

const PASSWORD = 'Demo@12345';
const SLUG = 'bright-future-demo';
await connectDB();

// 1) wipe the previous demo school
const old = await School.findOne({ slug: SLUG });
if (old) {
  for (const M of [Assessment, Attendance, AttendanceSession, AuditLog, Class, ClassSubject, Comment, Conversation, Counter, DocChunk, Document, Fee, LegacyMark, Notification, ParentLink, Score, Student, Subject, Ticket, Usage, User]) await M.deleteMany({ schoolId: old._id });
  await old.deleteOne();
}
await User.deleteMany({ email: { $in: [
  'admin@brightfuture.pk', 'teacher@brightfuture.pk', 'teacher2@brightfuture.pk', 'parent@brightfuture.pk', 'owner@parentdesk.test',
  'tariq.raza@brightfuture.pk', 'waqas.chaudhry@brightfuture.pk', 'khalid.mehmood@brightfuture.pk',
] } });
await Invite.deleteMany({ note: 'seed' });

// 2) school + people
const chat = process.env.CHATWOOT_DEMO_ACCOUNT_ID && process.env.CHATWOOT_DEMO_WEBSITE_TOKEN && process.env.CHATWOOT_DEMO_HMAC_TOKEN
  ? { accountId: process.env.CHATWOOT_DEMO_ACCOUNT_ID, websiteToken: process.env.CHATWOOT_DEMO_WEBSITE_TOKEN, hmacToken: process.env.CHATWOOT_DEMO_HMAC_TOKEN } : {};
const school = await School.create({ name: 'Bright Future School, Lahore', slug: SLUG, plan: 'standard', status: 'active', limits: limitsFor('standard'), chat });
const schoolId = school._id;
const passwordHash = await hashPassword(PASSWORD);
const mk = (name, email, role) => User.create({ schoolId, name, email, role, passwordHash, emailVerified: true });
const admin = await mk('Sana Rehman', 'admin@brightfuture.pk', 'admin');
const ayesha = await mk('Ayesha Khan', 'teacher@brightfuture.pk', 'teacher');
const hassan = await mk('Hassan Raza', 'teacher2@brightfuture.pk', 'teacher');
const tariq = await mk('Tariq Malik', 'parent@brightfuture.pk', 'parent');
await User.create({ name: 'ParentDesk Owner', email: 'owner@parentdesk.test', role: 'superadmin', passwordHash, emailVerified: true }); // platform owner (demo)

// 3) classes + students
const c8 = await Class.create({ schoolId, name: 'Class 8-A', nameKey: 'class 8-a', room: 'Room 204', teacherIds: [ayesha._id, hassan._id] });
const c9 = await Class.create({ schoolId, name: 'Class 9-B', nameKey: 'class 9-b', room: 'Room 112', teacherIds: [ayesha._id, hassan._id] });
const roster = {
  [c8._id]: [['Sara Ahmed', 'Imran Ahmed'], ['Zoya Malik', 'Tariq Malik'], ['Hamza Butt', 'Nadeem Butt'], ['Minahil Ali', 'Rabia Ali'], ['Daniyal Sheikh', 'Imran Sheikh'], ['Usman Raza', 'Tariq Raza'], ['Areeba Noor', 'Saima Noor'], ['Bilal Aslam', 'Aslam Javed']],
  [c9._id]: [['Ibrahim Chaudhry', 'Waqas Chaudhry'], ['Hira Baig', 'Shahid Baig'], ['Fahad Butt', 'Javed Butt'], ['Maryam Qureshi', 'Kamran Qureshi'], ['Talha Mehmood', 'Khalid Mehmood'], ['Anaya Siddiqui', 'Omar Siddiqui'], ['Eman Malik', 'Tariq Malik'], ['Rayyan Hashmi', 'Adeel Hashmi']],
};
const students = [];
for (const [classId, list] of Object.entries(roster)) {
  let roll = 1;
  for (const [name, parentName] of list) students.push(await Student.create({ schoolId, classId, name, roll: roll++, parentName, parentPhone: '0300 ' + String(1000000 + students.length * 7919).slice(0, 7) }));
}
const byName = (n) => students.find((s) => s.name === n);
for (const n of ['Zoya Malik', 'Eman Malik']) await ParentLink.create({ schoolId, parentId: tariq._id, studentId: byName(n)._id });
for (const [studentName, parentName, email] of [
  ['Usman Raza', 'Tariq Raza', 'tariq.raza@brightfuture.pk'],
  ['Ibrahim Chaudhry', 'Waqas Chaudhry', 'waqas.chaudhry@brightfuture.pk'],
  ['Talha Mehmood', 'Khalid Mehmood', 'khalid.mehmood@brightfuture.pk'],
]) {
  const st = byName(studentName);
  const p = await mk(parentName, email, 'parent');
  await ParentLink.create({ schoolId, parentId: p._id, studentId: st._id });
}

// 4) subjects, who teaches them, their assessments, and scores
const subj = {};
for (const name of ['Mathematics', 'English', 'Science', 'Urdu']) subj[name] = await Subject.create({ schoolId, name, nameKey: name.toLowerCase() });
const plan = {   // subject → [teacher, assessments [name, max]]
  Mathematics: [ayesha, [['Quiz 1', 20], ['Midterm', 50]]],
  English: [hassan, [['Quiz 1', 10], ['Midterm', 50]]],
  Science: [hassan, [['Lab report', 25], ['Midterm', 50]]],
};
let k = 0;
for (const cls of [c8, c9]) {
  for (const [name, [teacher, tests]] of Object.entries(plan)) {
    await ClassSubject.create({ schoolId, classId: cls._id, subjectId: subj[name]._id, teacherId: teacher._id });
    for (const [i, [tname, max]] of tests.entries()) {
      const a = await Assessment.create({ schoolId, classId: cls._id, subjectId: subj[name]._id, name: tname, max, order: i + 1 });
      for (const s of students.filter((x) => String(x.classId) === String(cls._id))) {
        k += 1; const pct = 48 + ((k * 37 + s.roll * 11) % 50);         // deterministic 48–97 %
        await Score.create({ schoolId, studentId: s._id, assessmentId: a._id, score: Math.round((pct / 100) * max) });
      }
    }
  }
  await ClassSubject.create({ schoolId, classId: cls._id, subjectId: subj.Urdu._id, teacherId: null }); // a subject with no teacher/assessments yet
}
await Comment.create({ schoolId, studentId: byName('Zoya Malik')._id, status: 'approved', approvedBy: ayesha._id, approvedAt: new Date(), text: 'Zoya participates well in class and is strongest in Science. A little more practice with English comprehension will lift her overall result.' });

// 5) fees + a few past school days of attendance
const today = todayISO(); const [y, m] = today.split('-').map(Number); const pad = (n) => String(n).padStart(2, '0');
const monthLabel = new Date(Date.UTC(y, m - 1, 1)).toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
let seq = 0;
for (const [i, s] of students.entries()) {
  const overdue = ['Zoya Malik', 'Usman Raza', 'Ibrahim Chaudhry', 'Talha Mehmood'].includes(s.name);
  await Fee.create({ schoolId, studentId: s._id, invoiceNo: `INV-${1001 + seq++}`, term: monthLabel, amount: String(s.classId) === String(c8._id) ? 20000 : 21500,
    dueDate: overdue ? `${y}-${pad(m)}-01` : `${y}-${pad(m)}-28`, paidAt: overdue || i % 5 === 0 ? null : new Date() });
}
await Counter.create({ schoolId, key: 'invoice', seq });
const absentPlan = { 'Zoya Malik': 2, 'Usman Raza': 3, 'Ibrahim Chaudhry': 2, 'Bilal Aslam': 1 };
let day = new Date(`${today}T00:00:00Z`); const past = [];
while (past.length < 8) { day = new Date(day.getTime() - 86400000); if (![0, 6].includes(day.getUTCDay())) past.push(day.toISOString().slice(0, 10)); }
for (const date of past) for (const s of students) {
  const n = absentPlan[s.name] || 0;
  await Attendance.create({ schoolId, studentId: s._id, classId: s.classId, date, status: n > 0 && past.indexOf(date) < n ? 'Absent' : 'Present', markedBy: ayesha._id });
}
await AuditLog.create({ schoolId, userId: admin._id, userLabel: 'Sana Rehman (Admin)', action: 'Seeded demo data', target: school.name });

// 6) the school's documents: the six sample PDFs in /samples. Staff-only policy gets audience "staff".
const samples = new URL('../../samples/', import.meta.url);
let docCount = 0;
if (existsSync(samples)) {
  for (const f of readdirSync(samples).filter((n) => n.endsWith('.pdf')).sort()) {
    const buffer = readFileSync(new URL(f, samples));
    const doc = await ingestDocument({ schoolId, userId: admin._id, file: { originalname: f, buffer, size: buffer.length, mimetype: 'application/pdf' }, audience: /Staff_Only/i.test(f) ? 'staff' : 'parents' });
    if (doc.status === 'ready') { await indexDocument(doc._id); docCount += 1; }
  }
}

// 7) invite codes for registering NEW schools (try them at /register)
const codes = [];
for (let i = 0; i < 2; i++) codes.push((await Invite.create({ code: `PD-DEMO-${i + 1}${i + 1}${i + 1}${i + 1}`, plan: 'trial', trialDays: 14, note: 'seed' })).code);

console.log(`\n✅ Demo school ready: ${school.name}\n   ${students.length} students · 2 classes · 4 subjects (3 with teachers + marks) · ${docCount} documents (searchable by the assistant) · fees for ${monthLabel}\n`);
console.log('   Log in with password  ' + PASSWORD);
console.log('   Admin    admin@brightfuture.pk');
console.log('   Teacher  teacher@brightfuture.pk   (Ayesha: teaches Mathematics)');
console.log('   Teacher  teacher2@brightfuture.pk  (Hassan: teaches English and Science)');
console.log('   Parent   parent@brightfuture.pk    (children: Zoya Malik 8-A, Eman Malik 9-B)');
console.log('   Platform owner  owner@parentdesk.test   (the company console at /platform)');
console.log('   Invite codes for new schools:  ' + codes.join('   '));
console.log(`   Chat: ${chat.accountId ? 'connected to Chatwoot account ' + chat.accountId : 'not connected yet (see docs/CHATWOOT_SETUP.md)'}   AI: ${process.env.LLM_PROVIDER || 'mock'}\n`);
await mongoose.disconnect();
