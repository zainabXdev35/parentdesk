// Saves human staff Q&A replies from Chatwoot into the school's Knowledge Base so the AI learns for future queries.
import { AuditLog, Conversation, DocChunk, Document } from '../models/index.js';
import { embedTexts, modelKey } from '../ai/index.js';
import { HttpError, notFound } from '../utils/errors.js';
import { logAudit, touchSchool } from './helpers.js';

const FAQ_TITLE = 'Staff Answered FAQs';
const FAQ_FILENAME = 'staff-answered-faqs.md';

/** Find or create the school's shared Staff Answered FAQs Knowledge Base document. */
async function ensureFaqDocument(schoolId, userId = null) {
  const existing = await Document.findOne({ schoolId, filename: FAQ_FILENAME });
  if (existing) return existing;
  return Document.create({
    schoolId, title: FAQ_TITLE, filename: FAQ_FILENAME, mime: 'text/markdown',
    size: 0, audience: 'parents', status: 'ready', pages: 1, chunkCount: 0, uploadedBy: userId || null,
  });
}

/**
 * Append a question + staff answer pair to the school's Knowledge Base and embed it for RAG search.
 * Reused by both Option A (Admin 1-click approval) and Option B (automatic learning on staff reply).
 */
export async function learnFromConversation({ schoolId, conversationId, itemId = null, question, answer, user = null }) {
  const conv = await Conversation.findOne({ _id: conversationId, schoolId });
  if (!conv) throw notFound('Conversation');

  const item = itemId ? conv.qaItems?.id(itemId) : null;
  if (itemId && !item) throw notFound('Staff answer');

  const q = String(question ?? item?.question ?? conv.lastQuestion ?? '').trim().slice(0, 600);
  const a = String(answer ?? item?.answer ?? conv.lastStaffReply ?? '').trim().slice(0, 1500);
  if (!q || !a) throw new HttpError(400, 'Both a question and a staff answer are needed before saving to the AI Knowledge Base.');

  const text = `FAQ — ${q.replace(/[?.!]+$/g, '')}: ${a}`;
  const doc = await ensureFaqDocument(schoolId, user?.id);

  let chunk = await DocChunk.findOne({ documentId: doc._id, schoolId, text });
  if (!chunk) {
    const index = await DocChunk.countDocuments({ documentId: doc._id, schoolId });
    chunk = await DocChunk.create({ schoolId, documentId: doc._id, audience: doc.audience, index, page: 1, text });
  }

  let indexed = doc.indexed;
  let indexModel = doc.indexModel;
  let indexError = '';
  try {
    const [vector] = await embedTexts([chunk.text], 'document');
    const key = modelKey(vector?.length ?? 0);
    await DocChunk.updateOne({ _id: chunk._id }, { $set: { embedding: vector, model: key } });
    indexed = true;
    indexModel = key;
  } catch (e) {
    indexed = false;
    indexError = String(e.message || 'Embedding failed').replace(/key=[^&\s]+/g, 'key=…').slice(0, 240);
  }

  const chunkCount = await DocChunk.countDocuments({ documentId: doc._id, schoolId });
  await Document.updateOne(
    { _id: doc._id },
    { $set: { status: 'ready', pages: 1, chunkCount, indexed, indexModel, indexError }, $inc: { size: Buffer.byteLength(text, 'utf8') } },
  );

  const now = new Date();
  if (item) {
    item.question = q;
    item.answer = a;
    item.learnedAt = now;
  } else {
    conv.lastQuestion = q.slice(0, 300);
    conv.lastStaffReply = a;
    const match = (conv.qaItems || []).find((x) => !x.learnedAt && x.question === q);
    if (match) { match.answer = a; match.learnedAt = now; }
  }
  conv.learnedAt = now;
  conv.learnedDocId = doc._id;
  await conv.save();

  if (user) await logAudit(user, 'Saved chat answer to Knowledge Base', q.slice(0, 80));
  else await AuditLog.create({ schoolId, userLabel: 'Assistant', action: 'Auto-learned chat answer', target: q.slice(0, 80) });
  await touchSchool(schoolId);

  return { ok: true, documentId: String(doc._id), indexed, indexError };
}
