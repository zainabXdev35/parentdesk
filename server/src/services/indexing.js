// Turns a document's passages into searchable numbers (embeddings). Runs in the background after upload.
import { DocChunk, Document } from '../models/index.js';
import { embedTexts, expectedModelKey, modelKey } from '../ai/index.js';
import { touchSchool } from './helpers.js';

const running = new Set();
const friendly = (msg) => String(msg).replace(/key=[^&\s]+/g, 'key=…').slice(0, 240);

export async function indexDocument(docId) {
  const id = String(docId);
  if (running.has(id)) return;
  running.add(id);
  try {
    const doc = await Document.findById(docId);
    if (!doc || doc.status !== 'ready') return;
    await Document.updateOne({ _id: doc._id }, { $set: { indexing: true, indexError: '' } });
    await touchSchool(doc.schoolId);
    try {
      const chunks = await DocChunk.find({ documentId: doc._id }).sort({ index: 1 }).select('text').lean();
      const vectors = await embedTexts(chunks.map((c) => c.text), 'document');
      const key = modelKey(vectors[0]?.length ?? 0);
      for (let i = 0; i < chunks.length; i += 20) {
        await Promise.all(chunks.slice(i, i + 20).map((c, j) => DocChunk.updateOne({ _id: c._id }, { $set: { embedding: vectors[i + j], model: key } })));
      }
      await Document.updateOne({ _id: doc._id }, { $set: { indexed: true, indexing: false, indexModel: key, indexError: '' } });
      await touchSchool(doc.schoolId);
    } catch (e) {
      await Document.updateOne({ _id: doc._id }, { $set: { indexed: false, indexing: false, indexError: friendly(e.message) } });
      await touchSchool(doc.schoolId);
    }
  } finally { running.delete(id); }
}

// Index everything that is missing or was made with a different model. Used at start-up, by `npm run index`,
// and by the admin's "Re-index" button.
export async function indexPending() {
  await Document.updateMany({ indexing: true }, { $set: { indexing: false } }); // a crash may have left this stuck
  const docs = await Document.find({ status: 'ready', $or: [{ indexed: false }, { indexModel: { $ne: expectedModelKey() } }] }).select('_id').lean();
  for (const d of docs) await indexDocument(d._id);
  return docs.length;
}
