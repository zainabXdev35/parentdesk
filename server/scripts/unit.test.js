// Unit tests for the logic that must never silently break.   Run:  npm test   (needs the database from .env)
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import { Assessment, AuditLog, Class, ClassSubject, Comment, Fee, LegacyMark, ParentLink, School, Score, Student, Subject, Usage, User } from '../src/models/index.js';
import { chunkText } from '../src/utils/chunk.js';
import { studentAverage } from '../src/services/scoring.js';
import { consume, getUsage } from '../src/services/usage.js';
import { limitsFor } from '../src/config/plans.js';
import { migrateV2 } from './migrate-v2.js';
import { encryptSecret, decryptSecret } from '../src/utils/crypto.js';
import { createApp } from '../src/app.js';
import { signToken } from '../src/middleware/auth.js';

const made = [];
before(async () => { await connectDB(); });
after(async () => {
  for (const id of made) for (const M of [Assessment, AuditLog, Class, ClassSubject, Comment, Fee, LegacyMark, ParentLink, Score, Student, Subject, Usage, User]) await M.deleteMany({ schoolId: id });
  await School.deleteMany({ _id: { $in: made } });
  await mongoose.disconnect();
});
const newSchool = async (plan = 'trial', limits) => { const s = await School.create({ name: 'T', slug: 'ut-' + Math.random().toString(36).slice(2), plan, limits: limits || limitsFor(plan) }); made.push(s._id); return s; };

test('chunkText: empty input gives no chunks', () => assert.deepEqual(chunkText('   \n  '), []));
test('chunkText: nothing is lost and chunks stay near the target size', () => {
  const sentences = Array.from({ length: 60 }, (_, i) => `Sentence number ${i} explains rule ${i} of the handbook.`);
  const chunks = chunkText(sentences.join(' '));
  assert.ok(chunks.length > 1);
  assert.ok(chunks.every((c) => c.length <= 1000), 'a chunk is far too long');
  const all = chunks.join(' ');
  for (const s of sentences) assert.ok(all.includes(s), `lost: ${s}`);
});
test('chunkText: neighbouring chunks overlap', () => {
  const chunks = chunkText('Alpha beta gamma delta. '.repeat(120));
  assert.ok(chunks.length > 2);
  const tailWords = chunks[0].split(' ').slice(-3).join(' ');
  assert.ok(chunks[1].includes(tailWords), 'no overlap between chunk 1 and 2');
});

test('studentAverage: percent of maximum, weighted, ignores missing scores', () => {
  const A = [{ id: 'q', max: 20, weight: 1 }, { id: 'm', max: 50, weight: 1 }, { id: 'f', max: 100, weight: 2 }];
  assert.equal(studentAverage({ q: 18, m: 25 }, A), 70);                 // (90% + 50%) / 2
  assert.equal(studentAverage({ q: 20, f: 50 }, A), 67);                 // (100*1 + 50*2) / 3
  assert.equal(studentAverage({}, A), null);                             // nothing entered yet
  assert.equal(studentAverage({ q: 0 }, A), 0);                          // a real zero is a score
});

test('quotas: a school cannot exceed its monthly AI reply cap, and schools are independent', async () => {
  const a = await newSchool('trial', { aiReplies: 2 }); const b = await newSchool('trial', { aiReplies: 2 });
  await consume(a._id, 'aiReplies'); await consume(a._id, 'aiReplies');
  await assert.rejects(() => consume(a._id, 'aiReplies'), (e) => e.status === 429 && e.details.code === 'QUOTA_REACHED');
  assert.equal((await getUsage(a._id)).aiReplies, 2);
  await consume(b._id, 'aiReplies');                                     // school B is unaffected by A's usage
  assert.equal((await getUsage(b._id)).aiReplies, 1);
});
test('quotas: WhatsApp is blocked entirely on the trial plan (limit 0)', async () => {
  const s = await newSchool('trial');
  await assert.rejects(() => consume(s._id, 'whatsapp'), (e) => e.details.code === 'QUOTA_REACHED');
});

test('migration: version-1 marks become subjects, assessments and scores (and re-running is harmless)', async () => {
  const s = await newSchool('standard');
  const teacher = await User.create({ schoolId: s._id, name: 'T', email: `t${Date.now()}@ut.test`, role: 'teacher', passwordHash: 'x' });
  const cls = await Class.create({ schoolId: s._id, name: 'Class 1', nameKey: 'class 1', teacherIds: [teacher._id] });
  const st = await Student.create({ schoolId: s._id, classId: cls._id, name: 'Kid' });
  await LegacyMark.create({ schoolId: s._id, studentId: st._id, subject: 'Mathematics', quiz1: 80, midterm: 0 }); // midterm 0 = "not entered"
  const r1 = await migrateV2();
  assert.ok(r1.schools >= 1);
  const subject = await Subject.findOne({ schoolId: s._id, nameKey: 'mathematics' });
  assert.ok(subject);
  const cs = await ClassSubject.findOne({ schoolId: s._id, classId: cls._id });
  assert.equal(String(cs.teacherId), String(teacher._id));
  assert.equal(await Assessment.countDocuments({ schoolId: s._id }), 2);
  const scores = await Score.find({ schoolId: s._id });
  assert.equal(scores.length, 1);                                         // only quiz1, not the empty midterm
  assert.equal(scores[0].score, 80);
  assert.equal(await LegacyMark.countDocuments({ schoolId: s._id }), 0);  // old marks removed
  await migrateV2();                                                       // run again: nothing doubles
  assert.equal(await Assessment.countDocuments({ schoolId: s._id }), 2);
  assert.equal(await Score.countDocuments({ schoolId: s._id }), 1);
});

test('migration: a version-1 school (plan "free", no status) is upgraded so it is not locked out', async () => {
  const slug = 'ut-old-' + Math.random().toString(36).slice(2);
  const { insertedId } = await School.collection.insertOne({ name: 'Old Pilot School', slug, plan: 'free', createdAt: new Date(), updatedAt: new Date() });
  made.push(insertedId);
  const r = await migrateV2();
  assert.ok(r.upgraded >= 1);
  const s = await School.findById(insertedId).lean();
  assert.equal(s.plan, 'standard'); assert.equal(s.status, 'active'); assert.equal(s.limits.students, 500);
  const again = await migrateV2();                                          // idempotent
  assert.equal((await School.findById(insertedId).lean()).plan, 'standard');
  assert.ok(again.upgraded >= 0);
});

test('crypto: Chatwoot secrets encrypt/decrypt cleanly and keep legacy plaintext readable', () => {
  const secret = 'hmac-super-secret-token-123';
  const enc = encryptSecret(secret);
  assert.ok(enc.startsWith('enc:v1:'));
  assert.notEqual(enc, secret);
  assert.equal(decryptSecret(enc), secret);
  assert.equal(encryptSecret(enc), enc); // idempotent
  assert.equal(decryptSecret('legacy-plaintext'), 'legacy-plaintext');
});

test('quotas: concurrent consume calls cannot overshoot the monthly cap', async () => {
  const s = await newSchool('trial', { aiReplies: 2 });
  const results = await Promise.allSettled(Array.from({ length: 5 }, () => consume(s._id, 'aiReplies')));
  const ok = results.filter((r) => r.status === 'fulfilled');
  const rejected = results.filter((r) => r.status === 'rejected');
  assert.equal(ok.length, 2);
  assert.equal(rejected.length, 3);
  assert.equal((await getUsage(s._id)).aiReplies, 2);
});

test('CRUD: edit/delete student, delete empty class only, void unpaid invoice only, deactivate & reset user', async () => {
  const s = await newSchool('standard');
  const admin = await User.create({ schoolId: s._id, name: 'Admin', email: `ad${Date.now()}@ut.test`, role: 'admin', passwordHash: 'x' });
  const teacher = await User.create({ schoolId: s._id, name: 'Teacher', email: `tc${Date.now()}@ut.test`, role: 'teacher', passwordHash: 'x' });
  const cls = await Class.create({ schoolId: s._id, name: 'Class 1-A', nameKey: 'class 1-a' });
  const st = await Student.create({ schoolId: s._id, classId: cls._id, name: 'Ali', roll: 1 });
  const unpaid = await Fee.create({ schoolId: s._id, studentId: st._id, invoiceNo: 'INV-U1', term: 'Nov', amount: 1000, dueDate: '2026-11-10' });
  const paid = await Fee.create({ schoolId: s._id, studentId: st._id, invoiceNo: 'INV-P1', term: 'Nov', amount: 1000, dueDate: '2026-11-10', paidAt: new Date() });

  const srv = await new Promise((r) => { const x = createApp().listen(0, '127.0.0.1', () => r(x)); });
  const base = `http://127.0.0.1:${srv.address().port}`;
  const req = async (method, path, body) => {
    const r = await fetch(base + path, { method, headers: { Authorization: `Bearer ${signToken(admin)}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, data: await r.json().catch(() => ({})) };
  };
  try {
    assert.equal((await req('PATCH', `/api/students/${st._id}`, { name: 'Ali Khan', className: '2-B' })).status, 200);
    assert.equal((await Student.findById(st._id).lean()).name, 'Ali Khan');
    assert.equal((await req('DELETE', `/api/classes/${cls._id}`)).status, 200); // Class 1-A is now empty
    assert.equal((await req('DELETE', `/api/fees/${paid._id}`)).status, 409);  // paid cannot be voided
    assert.equal((await req('DELETE', `/api/fees/${unpaid._id}`)).status, 200);
    const rst = await req('POST', `/api/users/${teacher._id}/reset-password`);
    assert.equal(rst.status, 200);
    assert.ok(rst.data.tempPassword);
    assert.equal((await req('PATCH', `/api/users/${teacher._id}`, { active: false })).status, 200);
    assert.equal((await User.findById(teacher._id).lean()).active, false);
    assert.equal((await req('DELETE', `/api/students/${st._id}`)).status, 200);
  } finally {
    await new Promise((r) => srv.close(r));
  }
});
