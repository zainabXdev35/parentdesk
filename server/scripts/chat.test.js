// End-to-end test of the chat assistant: a (fake) Chatwoot sends real-shaped webhooks to the real app,
// and we check exactly what the bot did in return. Run:  npm test   (no internet, no Docker, no API key)
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { startMockChatwoot, sendWebhook, incoming } from './mock-chatwoot.js';

const cw = await startMockChatwoot({ botToken: 'bot-tok' });
Object.assign(process.env, { LLM_PROVIDER: 'mock', CHATWOOT_BASE_URL: cw.url, CHATWOOT_PUBLIC_URL: cw.url, CHATWOOT_BOT_TOKEN: 'bot-tok', CHATWOOT_WEBHOOK_TOKEN: 'wh-token', CHATWOOT_WEBHOOK_SECRET: 'wh-secret' });
delete process.env.CHATWOOT_ALLOW_UNSIGNED;
const { connectDB } = await import('../src/config/db.js');
const M = await import('../src/models/index.js');
const { createApp } = await import('../src/app.js');
const { signToken } = await import('../src/middleware/auth.js');
const { ingestDocument } = await import('../src/services/documents.js');
const { indexDocument } = await import('../src/services/indexing.js');
const { makeIdentifier, widgetHash } = await import('../src/services/chatIdentity.js');
const { limitsFor } = await import('../src/config/plans.js');
const { HANDOFF_TEXT } = await import('../src/ai/answer.js');

let server; let base; let S; let admin; let teacher; let parent; let kid; let cls; let other;
const made = [];
const tok = (u) => signToken(u);
const api = async (method, path, { token, body } = {}) => { const r = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, data: await r.json().catch(() => ({})) }; };
const say = (conv) => cw.state.messages.filter((m) => m.conversation === conv && !m.private).map((m) => m.content);
const notes = (conv) => cw.state.messages.filter((m) => m.conversation === conv && m.private).map((m) => m.content);
const stat = (conv) => cw.state.statuses.filter((s) => s.conversation === conv).map((s) => s.status);
let nextId = 1000;
const hook = (conv, text, opts = {}) => sendWebhook(base, incoming({ conv, id: ++nextId, text, ...opts }));
const txt = (name, body) => ({ originalname: name, buffer: Buffer.from(body), size: body.length, mimetype: 'text/plain' });

before(async () => {
  await connectDB();
  server = await new Promise((r) => { const s = createApp().listen(0, '127.0.0.1', () => r(s)); }); base = `http://127.0.0.1:${server.address().port}`;
  S = await M.School.create({ name: 'Chat Test School', slug: 'chat-' + Math.random().toString(36).slice(2), plan: 'standard', status: 'active', limits: limitsFor('standard'), chat: { accountId: '7', websiteToken: 'web-tok', hmacToken: 'hmac-secret' } }); made.push(S._id);
  const mk = (name, role, extra = {}) => M.User.create({ schoolId: S._id, name, email: `${name.replace(/\W/g, '')}${Math.random()}@t.test`, role, passwordHash: 'x', ...extra });
  [admin, teacher, parent] = [await mk('Admin A', 'admin'), await mk('Teacher T', 'teacher'), await mk('Tariq Malik', 'parent', { phone: '0300 1112223' })];
  cls = await M.Class.create({ schoolId: S._id, name: 'Class 8-A', nameKey: 'class 8-a', teacherIds: [teacher._id] });
  kid = await M.Student.create({ schoolId: S._id, classId: cls._id, name: 'Zoya Malik', roll: 1 });
  const kid2 = await M.Student.create({ schoolId: S._id, classId: cls._id, name: 'Hamza Butt', roll: 2 });
  await M.ParentLink.create({ schoolId: S._id, parentId: parent._id, studentId: kid._id });
  await M.Fee.create({ schoolId: S._id, studentId: kid._id, invoiceNo: 'INV-11', term: 'November 2026', amount: 20000, dueDate: '2020-01-01' });
  await M.Fee.create({ schoolId: S._id, studentId: kid2._id, invoiceNo: 'INV-12', term: 'November 2026', amount: 33333, dueDate: '2020-01-01' });
  for (const [n, b, a] of [['Fee Policy.txt', 'Tuition fee is due on or before the 10th of every month. If the fee is not paid by the 15th, a late charge of PKR 500 is added.', 'parents'], ['Staff Policy.txt', 'Staff salaries are paid on the 28th of each month. Advance salary needs principal approval.', 'staff'], ['Timetable.txt', 'Winter timings are 8:30 AM to 2:00 PM, Monday to Friday.', 'parents']]) {
    const d = await ingestDocument({ schoolId: S._id, userId: admin._id, file: txt(n, b), audience: a }); await indexDocument(d._id);
  }
  const bare = await M.School.create({ name: 'Unconnected School', slug: 'chat-' + Math.random().toString(36).slice(2), plan: 'standard', status: 'active', limits: limitsFor('standard') }); made.push(bare._id);
  other = await M.User.create({ schoolId: bare._id, name: 'Other Parent', email: `op${Math.random()}@t.test`, role: 'parent', passwordHash: 'x' });
});
after(async () => {
  for (const id of made) for (const Mod of [M.Class, M.ClassSubject, M.Comment, M.Conversation, M.DocChunk, M.Document, M.Fee, M.ParentLink, M.Score, M.Student, M.Subject, M.Usage, M.User, M.AuditLog]) await Mod.deleteMany({ schoolId: id });
  await M.School.deleteMany({ _id: { $in: made } }); await M.User.deleteMany({ role: 'superadmin', email: /^plat-test/ });
  await new Promise((r) => server.close(r)); await cw.close(); await mongoose.disconnect();
});

test('WEBHOOK SECURITY: wrong token, missing/forged/stale signature are all refused; a correct one is accepted', async () => {
  const p = incoming({ conv: 1, id: ++nextId, text: 'timings' });
  assert.equal((await sendWebhook(base, p, { token: 'nope' })).status, 401);
  assert.equal((await sendWebhook(base, p, { sign: false })).status, 401);                      // secret configured → signature required
  assert.equal((await sendWebhook(base, p, { secret: 'wrong-secret' })).status, 401);          // forged signature
  assert.equal((await sendWebhook(base, p, { ts: Math.floor(Date.now() / 1000) - 3600 })).status, 401); // replay of an old request
  assert.equal((await sendWebhook(base, { ...p, id: ++nextId })).status, 200);
  assert.deepEqual(cw.state.messages.filter((m) => m.conversation === 1).length > 0, true);
});

test('a visitor asking a general question gets a sourced answer, and the bot stays in charge (no handoff)', async () => {
  const r = await hook(11, 'Fee kab due hai? Is there a late charge?');
  assert.equal(r.data.result.replied, true, JSON.stringify(r.data));
  const reply = say(11).join('\n'); assert.match(reply, /late charge|10th/i); assert.match(reply, /Source: Fee Policy/);
  assert.deepEqual(stat(11), []);
});

test('a VERIFIED parent gets their own child’s record, with a note that it came from it', async () => {
  const r = await hook(12, 'Has my fee been paid? Is it overdue?', { identifier: makeIdentifier(String(parent._id)) });
  assert.equal(r.data.result.usedRecord, true, JSON.stringify(r.data));
  const reply = say(12).join('\n'); assert.match(reply, /Zoya Malik/); assert.match(reply, /OVERDUE/); assert.match(reply, /20,000/); assert.match(reply, /school record/);
  assert.doesNotMatch(reply, /Hamza|33,333/, 'another family’s data leaked');
});

test('a FORGED identifier is treated as an anonymous visitor: no private data, handed to a human', async () => {
  const forged = `pd:${parent._id}:${'0'.repeat(32)}`;
  const r = await hook(13, 'Has my fee been paid? Is it overdue?', { identifier: forged });
  assert.ok(!r.data.result.usedRecord);
  assert.doesNotMatch(say(13).join('\n'), /Zoya|20,000|OVERDUE/);
});

test('a website visitor typing a parent’s PHONE NUMBER is not trusted; a WhatsApp sender with that number is', async () => {
  await hook(14, 'Has my fee been paid? Is it overdue?', { phone: '+923001112223', channel: 'Channel::WebWidget' });
  assert.doesNotMatch(say(14).join('\n'), /Zoya|20,000/);
  const r = await hook(15, 'Has my fee been paid? Is it overdue?', { phone: '+923001112223', channel: 'Channel::Whatsapp' });
  assert.equal(r.data.result.usedRecord, true); assert.match(say(15).join('\n'), /Zoya Malik/);
});

test('AUDIENCE: staff-only documents are not shown to parents or visitors, but are to a verified admin', async () => {
  await hook(16, 'When are staff salaries paid? Salary date?', { identifier: makeIdentifier(String(parent._id)) });
  assert.doesNotMatch(say(16).join('\n'), /28th/);
  const r = await hook(17, 'When are staff salaries paid? Salary date?', { identifier: makeIdentifier(String(admin._id)) });
  assert.equal(r.data.result.replied, true, JSON.stringify(r.data)); assert.match(say(17).join('\n'), /28th/);
});

test('HANDOFF: user is told, agents get a private note, status becomes OPEN, and the bot then stays silent', async () => {
  const r = await hook(18, 'I want to speak to a real person about my son');
  assert.equal(r.data.result.handoff, 'asked_for_person');
  assert.equal(say(18)[0], HANDOFF_TEXT);
  assert.match(notes(18)[0], /asked for a person/i); assert.match(notes(18)[0], /not verified/);
  assert.deepEqual(stat(18), ['open']);
  const before = cw.state.messages.length;
  const again = await hook(18, 'hello?? anyone?', { status: 'open' });                          // Chatwoot now reports the conversation as open
  assert.equal(again.data.result.ignored, 'human_in_control'); assert.equal(cw.state.messages.length, before);
  const rec = await M.Conversation.findOne({ chatwootConversationId: 18, accountId: '7' }).lean(); assert.equal(rec.status, 'human');
});

test('a question the documents cannot answer is handed to a human', async () => {
  const r = await hook(19, 'Can my daughter get a bus pass for the new campus?');
  assert.equal(r.data.result.handoff, 'no_knowledge'); assert.deepEqual(stat(19), ['open']);
});

test('the same message delivered twice is answered only once', async () => {
  const p = incoming({ conv: 20, id: ++nextId, text: 'What are the school timings?' });
  await sendWebhook(base, p); const r2 = await sendWebhook(base, p);
  assert.equal(r2.data.result.ignored, 'duplicate'); assert.equal(say(20).length, 1);
});

test('only customer messages are handled (bot’s own and private notes are ignored); unknown accounts are ignored', async () => {
  const p = incoming({ conv: 21, id: ++nextId, text: 'hi' });
  assert.equal((await sendWebhook(base, { ...p, message_type: 'outgoing' })).data.result.ignored, 'not_a_customer_message');
  assert.equal((await sendWebhook(base, { ...p, id: ++nextId, private: true })).data.result.ignored, 'not_a_customer_message');
  assert.equal((await sendWebhook(base, { ...p, id: ++nextId, account: { id: 99999 } })).data.result.ignored, 'unknown_account');
  assert.equal(say(21).length, 0);
});

test('conversation resolved in Chatwoot → our record follows', async () => {
  await hook(22, 'timings please');
  const r = await sendWebhook(base, { event: 'conversation_status_changed', conversation: { id: 22, status: 'resolved' }, account: { id: 7 } });
  assert.equal(r.data.result.status, 'resolved');
  assert.equal((await M.Conversation.findOne({ chatwootConversationId: 22, accountId: '7' }).lean()).status, 'resolved');
});

test('QUOTA: when the school’s monthly AI allowance is used up, the user is handed to a person', async () => {
  const used = (await M.Usage.findOne({ schoolId: S._id }))?.aiReplies || 0;
  await M.School.updateOne({ _id: S._id }, { $set: { 'limits.aiReplies': used + 1 } });
  assert.equal((await hook(23, 'When is the fee due?')).data.result.replied, true);
  const r = await hook(24, 'What are the school timings?');
  assert.equal(r.data.result.handoff, 'quota_reached');
  await M.School.updateOne({ _id: S._id }, { $set: { 'limits.aiReplies': limitsFor('standard').aiReplies } });
});

test('a suspended school’s chat tells people it is paused, and uses no AI', async () => {
  await M.School.updateOne({ _id: S._id }, { $set: { status: 'suspended' } });
  const usedBefore = (await M.Usage.findOne({ schoolId: S._id })).aiReplies;
  await hook(25, 'When is the fee due?');
  assert.match(say(25)[0], /not available right now/); assert.equal((await M.Usage.findOne({ schoolId: S._id })).aiReplies, usedBefore);
  await M.School.updateOne({ _id: S._id }, { $set: { status: 'active' } });
});

test('widget config: a logged-in person gets a signed identity; Chatwoot’s own HMAC is correct; unconfigured schools get "disabled"', async () => {
  const r = await api('GET', '/api/chat/config', { token: tok(parent) });
  assert.equal(r.data.enabled, true); assert.equal(r.data.websiteToken, 'web-tok'); assert.equal(r.data.baseUrl, cw.url);
  assert.equal(r.data.identifier, makeIdentifier(String(parent._id)));
  assert.equal(r.data.identifierHash, crypto.createHmac('sha256', 'hmac-secret').update(r.data.identifier).digest('hex'));
  assert.ok(!JSON.stringify(r.data).includes('hmac-secret'), 'the inbox secret must never reach a browser');
  assert.equal((await api('GET', '/api/chat/config', { token: tok(other) })).data.enabled, false);
  assert.equal((await api('GET', '/api/chat/config')).status, 401);
});

test('admin: status screen and the test console work without Chatwoot, and respect who is asking', async () => {
  const st = (await api('GET', '/api/chat/status', { token: tok(admin) })).data;
  assert.equal(st.ai.provider, 'mock'); assert.equal(st.documents.ready, 3); assert.equal(st.documents.searchable, 3); assert.equal(st.chat.botReady, true); assert.ok(st.parents.length >= 1);
  const t1 = (await api('POST', '/api/chat/test', { token: tok(admin), body: { question: 'Has my fee been paid? overdue?', as: 'parent', parentId: String(parent._id) } })).data;
  assert.equal(t1.needsHuman, false); assert.match(t1.answer, /Zoya Malik/);
  const t2 = (await api('POST', '/api/chat/test', { token: tok(admin), body: { question: 'Has my fee been paid? overdue?', as: 'visitor' } })).data;
  assert.doesNotMatch(t2.answer, /Zoya/);
  assert.equal((await api('POST', '/api/chat/test', { token: tok(parent), body: { question: 'x' } })).status, 403);
  assert.equal((await api('GET', '/api/chat/status', { token: tok(teacher) })).status, 403);
});

test('admin sees the conversations, handoffs flagged, with a link into Chatwoot; parents get none', async () => {
  const b = (await api('GET', '/api/bootstrap', { token: tok(admin) })).data;
  const handed = b.conversations.find((c) => c.chatId === 18);
  assert.equal(handed.status, 'human'); assert.equal(handed.reason, 'asked_for_person'); assert.match(handed.link, /\/app\/accounts\/7\/conversations\/18$/);
  assert.ok(b.conversations.length >= 8); assert.equal(b.school.chatEnabled, true);
  assert.deepEqual((await api('GET', '/api/bootstrap', { token: tok(parent) })).data.conversations, []);
  assert.ok((await api('GET', '/api/audit', { token: tok(admin) })).data.some((a) => a.action === 'Chat handed to staff'));
});

test('AI comment drafts: saved for REVIEW (parents cannot see them), and an approved comment is never overwritten', async () => {
  const sub = await M.Subject.create({ schoolId: S._id, name: 'Maths', nameKey: 'maths' });
  await M.ClassSubject.create({ schoolId: S._id, classId: cls._id, subjectId: sub._id, teacherId: teacher._id });
  const as = await M.Assessment.create({ schoolId: S._id, classId: cls._id, subjectId: sub._id, name: 'Quiz 1', max: 20 });
  await M.Score.create({ schoolId: S._id, studentId: kid._id, assessmentId: as._id, score: 19 });
  const kid2 = await M.Student.findOne({ schoolId: S._id, name: 'Hamza Butt' });
  await M.Comment.create({ schoolId: S._id, studentId: kid2._id, status: 'approved', text: 'KEEP ME' });
  const r = (await api('POST', '/api/comments/draft', { token: tok(teacher), body: { classId: String(cls._id) } })).data;
  assert.equal(r.drafted, 1); assert.equal(r.skipped, 1); assert.equal(r.error, null);
  const c = await M.Comment.findOne({ studentId: kid._id }).lean(); assert.equal(c.status, 'review'); assert.match(c.text, /Zoya/);
  assert.equal((await M.Comment.findOne({ studentId: kid2._id }).lean()).text, 'KEEP ME');
  const pb = (await api('GET', '/api/bootstrap', { token: tok(parent) })).data; assert.equal(pb.classes[0].students[0].commentText, '');
  assert.equal((await api('POST', '/api/comments/draft', { token: tok(parent), body: { classId: String(cls._id) } })).status, 403);
  assert.equal((await api('POST', '/api/comments/draft', { token: tok(other), body: { classId: String(cls._id) } })).status, 403);
});

test('platform owner connects a school to Chatwoot; the secrets are write-only', async () => {
  const owner = await M.User.create({ name: 'Plat', email: `plat-test${Math.random()}@t.test`, role: 'superadmin', passwordHash: 'x' });
  const bare = await M.School.findOne({ _id: other.schoolId });
  const r = await api('PATCH', `/api/platform/schools/${bare._id}/chat`, { token: tok(owner), body: { accountId: '55', websiteToken: 'ww', hmacToken: 'SUPER-SECRET-HMAC', botToken: 'SUPER-SECRET-BOT' } });
  assert.equal(r.status, 200); assert.equal(r.data.chat.configured, true); assert.equal(r.data.chat.accountId, '55'); assert.equal(r.data.chat.hasBotToken, true);
  assert.ok(!JSON.stringify(r.data).includes('SUPER-SECRET'), 'a secret came back from the API');
  const list = JSON.stringify((await api('GET', '/api/platform/schools', { token: tok(owner) })).data); assert.ok(!list.includes('SUPER-SECRET'));
  assert.equal((await api('GET', '/api/chat/config', { token: tok(other) })).data.enabled, true);
  assert.equal((await api('PATCH', `/api/platform/schools/${bare._id}/chat`, { token: tok(admin), body: { accountId: '1' } })).status, 403);
  await api('PATCH', `/api/platform/schools/${bare._id}/chat`, { token: tok(owner), body: { hmacToken: '' } });   // empty string clears one field
  assert.equal((await api('GET', '/api/chat/config', { token: tok(other) })).data.enabled, false);
});

test('CHAT LEARNING: Option A captures staff reply for admin approval, Option B auto-learns into Knowledge Base', async () => {
  const { env } = await import('../src/config/env.js');
  // 1) Visitor asks something not in docs -> handed off
  const h = await hook(26, 'What is the summer uniform color?');
  assert.equal(h.data.result.handoff, 'no_knowledge');

  // 2) Staff replies in Chatwoot (Option A: captured on conversation, NOT yet in KB)
  const staffPayload = { ...incoming({ conv: 26, id: ++nextId, text: 'Summer uniform is white shirt and grey trousers.' }), message_type: 'outgoing', sender: { type: 'user', name: 'Admin A' } };
  const cap = await sendWebhook(base, staffPayload);
  assert.equal(cap.data.result.capturedStaffReply, true);
  assert.equal(cap.data.result.autoLearned, false);

  const convRec = await M.Conversation.findOne({ chatwootConversationId: 26, accountId: '7' }).lean();
  assert.match(convRec.lastStaffReply, /white shirt/);
  assert.equal(convRec.learnedAt, null);
  assert.equal((await hook(27, 'What is the summer uniform color?')).data.result.handoff, 'no_knowledge');

  // 3) Later question on the SAME conversation must NOT erase the pending staff reply
  await hook(26, 'What are the school timings?');
  const convAfter = await M.Conversation.findOne({ chatwootConversationId: 26, accountId: '7' }).lean();
  assert.equal(convAfter.qaItems.length, 1);
  assert.equal(convAfter.qaItems[0].question, 'What is the summer uniform color?');

  // 4) Only admin of that school may approve into KB (Option A)
  assert.equal((await api('POST', `/api/chat/conversations/${convRec._id}/learn`, { token: tok(parent), body: {} })).status, 403);
  const learned = await api('POST', `/api/chat/conversations/${convRec._id}/learn`, { token: tok(admin), body: { itemId: String(convAfter.qaItems[0]._id) } });
  assert.equal(learned.status, 200);
  assert.equal(learned.data.ok, true);
  assert.equal(learned.data.indexed, true);

  // 4) Next visitor asking the same question now gets an AI reply from Staff Answered FAQs
  const r2 = await hook(28, 'What is the summer uniform color?');
  assert.equal(r2.data.result.replied, true);
  assert.match(say(28).join('\n'), /white shirt/i);
  assert.match(say(28).join('\n'), /Staff Answered FAQs/);

  // 5) Option B: auto-learn immediately when CHAT_AUTO_LEARN is enabled
  const prevAuto = env.chatAutoLearn;
  env.chatAutoLearn = true;
  try {
    await hook(29, 'What time does the school library open?');
    const autoStaff = { ...incoming({ conv: 29, id: ++nextId, text: 'The school library opens at 9:00 AM daily.' }), message_type: 'outgoing', sender: { type: 'user', name: 'Admin A' } };
    const autoRes = await sendWebhook(base, autoStaff);
    assert.equal(autoRes.data.result.capturedStaffReply, true);
    assert.equal(autoRes.data.result.autoLearned, true);
    const r3 = await hook(30, 'What time does the school library open?');
    assert.equal(r3.data.result.replied, true);
    assert.match(say(30).join('\n'), /9:00 AM/);
  } finally {
    env.chatAutoLearn = prevAuto;
  }
});
