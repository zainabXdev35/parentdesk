// Finds the school passages closest in meaning to a question.
// This version compares numbers in plain JavaScript, which is fast enough for a school's documents
// (hundreds to a few thousand passages). It is isolated here on purpose: for very large collections,
// replace searchChunks() with MongoDB Atlas Vector Search (filtering by schoolId and audience) and nothing else changes.
import { DocChunk, Document } from '../models/index.js';

export function cosine(a, b) {
  let dot = 0; let na = 0; let nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return na && nb ? dot / (Math.sqrt(na) * Math.sqrt(nb)) : 0;
}

// audiences: which document audiences this person may be shown (see services/audience in answer.js)
export async function searchChunks(schoolId, queryVec, audiences, { k = 4, minScore = 0.5 } = {}) {
  const chunks = await DocChunk.find({ schoolId, audience: { $in: audiences }, embedding: { $exists: true } }).select('text page documentId embedding').lean();
  let stale = 0; const scored = [];
  for (const c of chunks) {
    if (!c.embedding || c.embedding.length !== queryVec.length) { stale += 1; continue; } // made by a different model: needs re-indexing
    scored.push({ score: cosine(queryVec, c.embedding), text: c.text, page: c.page, documentId: String(c.documentId), chunkId: String(c._id) });
  }
  scored.sort((a, b) => b.score - a.score);
  const hits = scored.filter((h) => h.score >= minScore).slice(0, k);
  const docs = hits.length ? await Document.find({ _id: { $in: [...new Set(hits.map((h) => h.documentId))] } }).select('title').lean() : [];
  const title = new Map(docs.map((d) => [String(d._id), d.title]));
  return { hits: hits.map((h) => ({ ...h, title: title.get(h.documentId) || 'Document' })), stale, best: scored[0]?.score ?? 0 };
}
