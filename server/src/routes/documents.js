// KNOWLEDGE BASE: documents a school uploads so the chatbot can learn from them.
// This phase: upload → read the text → split into chunks → save. (AI phase adds embeddings + search.)
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { DocChunk, Document } from '../models/index.js';
import { ingestDocument } from '../services/documents.js';
import { indexDocument } from '../services/indexing.js';
import { env } from '../config/env.js';
import { requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { HttpError, notFound } from '../utils/errors.js';
import { assertWithinLimit } from '../services/limits.js';
import { logAudit } from '../services/helpers.js';
import { shapeDoc } from '../services/serialize.js';
import { deleteStoredFile, getSignedDownloadUrl } from '../services/storage.js';

const router = Router();
router.use(requireRole('admin'));
// Kept in memory, never on disk (hosts like Railway wipe the disk on every deploy).
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: env.maxUploadMb * 1024 * 1024, files: 1 } });
const AUDIENCES = ['parents', 'teachers', 'staff'];

router.get('/', async (req, res) => {
  const docs = await Document.find({ schoolId: req.user.schoolId }).sort({ createdAt: -1 }).lean();
  res.json(docs.map(shapeDoc));
});

router.post('/', upload.single('file'), async (req, res) => {
  const schoolId = req.user.schoolId;
  if (!req.file) throw new HttpError(400, 'Choose a file to upload.');
  const audience = AUDIENCES.includes(req.body?.audience) ? req.body.audience : 'parents';
  await assertWithinLimit(schoolId, 'documents');
  const doc = await ingestDocument({ schoolId, userId: req.user.id, file: req.file, audience, title: req.body?.title?.trim() });
  await logAudit(req.user, doc.status === 'ready' ? 'Uploaded document' : 'Document failed to process', doc.title);
  if (doc.status === 'ready') indexDocument(doc._id).catch((e) => console.error('Indexing failed:', e.message)); // in the background: the page does not wait for the AI
  res.status(201).json(shapeDoc(doc));
});

// Rebuild the searchable numbers for one document (e.g. after fixing the AI key).
router.post('/:id/reindex', async (req, res) => {
  const doc = await Document.findOne({ _id: req.params.id, schoolId: req.user.schoolId });
  if (!doc) throw notFound('Document');
  await Document.updateOne({ _id: doc._id }, { $set: { indexed: false, indexError: '' } });
  indexDocument(doc._id).catch((e) => console.error('Indexing failed:', e.message));
  res.json({ ok: true });
});

router.patch('/:id', validate(z.object({ title: z.string().trim().min(1).max(120).optional(), audience: z.enum(AUDIENCES).optional() })), async (req, res) => {
  const doc = await Document.findOne({ _id: req.params.id, schoolId: req.user.schoolId });
  if (!doc) throw notFound('Document');
  if (req.body.title) doc.title = req.body.title;
  if (req.body.audience && req.body.audience !== doc.audience) {
    doc.audience = req.body.audience;
    await DocChunk.updateMany({ documentId: doc._id, schoolId: req.user.schoolId }, { $set: { audience: doc.audience } }); // keep search filters in step
  }
  await doc.save();
  await logAudit(req.user, 'Updated document', doc.title);
  res.json(shapeDoc(doc));
});

router.get('/:id/download', async (req, res) => {
  const doc = await Document.findOne({ _id: req.params.id, schoolId: req.user.schoolId }).lean();
  if (!doc) throw notFound('Document');
  if (!doc.cloudinaryPublicId) throw new HttpError(404, 'Original file is not stored in cloud storage.');
  const url = getSignedDownloadUrl(doc.cloudinaryPublicId, { resourceType: doc.cloudinaryResourceType || 'raw' });
  if (!url) throw new HttpError(503, 'Cloud file storage is not configured on this server.');
  res.json({ url });
});

router.delete('/:id', async (req, res) => {
  const doc = await Document.findOne({ _id: req.params.id, schoolId: req.user.schoolId });
  if (!doc) throw notFound('Document');
  await DocChunk.deleteMany({ documentId: doc._id, schoolId: req.user.schoolId }); // forget what it said
  if (doc.cloudinaryPublicId) await deleteStoredFile(doc.cloudinaryPublicId, { resourceType: doc.cloudinaryResourceType || 'raw' }).catch(() => {});
  await doc.deleteOne();
  await logAudit(req.user, 'Deleted document', doc.title);
  res.json({ ok: true });
});

export default router;
