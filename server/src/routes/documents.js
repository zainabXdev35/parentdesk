// KNOWLEDGE BASE: documents a school uploads so the chatbot can learn from them.
// This phase: upload → read the text → split into chunks → save. (AI phase adds embeddings + search.)
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { PDFParse } from 'pdf-parse';
import { DocChunk, Document } from '../models/index.js';
import { env } from '../config/env.js';
import { requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { HttpError, notFound } from '../utils/errors.js';
import { chunkText } from '../utils/chunk.js';
import { assertWithinLimit } from '../services/limits.js';
import { logAudit } from '../services/helpers.js';
import { shapeDoc } from '../services/serialize.js';

const router = Router();
router.use(requireRole('admin'));
// Kept in memory, never on disk (hosts like Railway wipe the disk on every deploy).
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: env.maxUploadMb * 1024 * 1024, files: 1 } });
const AUDIENCES = ['parents', 'teachers', 'staff'];

// Only these file types are accepted. We check the EXTENSION and, for PDFs, the file's real content
// signature ("%PDF-"), never just the type the browser claims, so a renamed program can't slip in.
async function extractPages(file) {
  const ext = (file.originalname.match(/\.([a-z0-9]+)$/i)?.[1] || '').toLowerCase();
  if (ext === 'pdf') {
    if (file.buffer.subarray(0, 5).toString('latin1') !== '%PDF-') throw new HttpError(400, 'That file is not a real PDF.');
    const parser = new PDFParse({ data: new Uint8Array(file.buffer) });
    try {
      const r = await parser.getText();
      return r.pages?.length ? r.pages.map((p) => ({ page: p.num, text: p.text })) : [{ page: 1, text: r.text }];
    } finally { await parser.destroy().catch(() => {}); }
  }
  if (ext === 'txt' || ext === 'md') return [{ page: 1, text: file.buffer.toString('utf8') }];
  throw new HttpError(400, 'Only PDF, TXT or MD files are supported.');
}

router.get('/', async (req, res) => {
  const docs = await Document.find({ schoolId: req.user.schoolId }).sort({ createdAt: -1 }).lean();
  res.json(docs.map(shapeDoc));
});

router.post('/', upload.single('file'), async (req, res) => {
  const schoolId = req.user.schoolId;
  if (!req.file) throw new HttpError(400, 'Choose a file to upload.');
  const audience = AUDIENCES.includes(req.body?.audience) ? req.body.audience : 'parents';
  await assertWithinLimit(schoolId, 'documents');

  // "01_Student_Handbook_2026.pdf" → "Student Handbook 2026"
  const tidy = (name) => name.replace(/\.[^.]+$/, '').replace(/^\d+[\s_.-]+/, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
  const title = (req.body?.title || tidy(req.file.originalname)).trim().slice(0, 120) || 'Untitled';
  const doc = await Document.create({ schoolId, title, filename: req.file.originalname, mime: req.file.mimetype, size: req.file.size, audience, uploadedBy: req.user.id });

  try {
    const pages = await extractPages(req.file);
    const chunks = [];
    for (const p of pages) for (const text of chunkText(p.text)) chunks.push({ schoolId, documentId: doc._id, audience, index: chunks.length, page: p.page, text });
    if (chunks.reduce((n, c) => n + c.text.length, 0) < 20) throw new Error('No readable text found. Scanned images are not supported yet; upload a text-based PDF.');
    await DocChunk.insertMany(chunks);
    Object.assign(doc, { status: 'ready', pages: pages.length, chunkCount: chunks.length });
  } catch (e) {
    Object.assign(doc, { status: 'failed', error: e instanceof HttpError ? e.message : e.message || 'Could not read this file.' });
    if (e instanceof HttpError && e.status === 400) { await doc.deleteOne(); throw e; } // wrong file type: don't keep a record
  }
  await doc.save();
  await logAudit(req.user, doc.status === 'ready' ? 'Uploaded document' : 'Document failed to process', doc.title);
  res.status(201).json(shapeDoc(doc));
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

router.delete('/:id', async (req, res) => {
  const doc = await Document.findOne({ _id: req.params.id, schoolId: req.user.schoolId });
  if (!doc) throw notFound('Document');
  await DocChunk.deleteMany({ documentId: doc._id, schoolId: req.user.schoolId }); // forget what it said
  await doc.deleteOne();
  await logAudit(req.user, 'Deleted document', doc.title);
  res.json({ ok: true });
});

export default router;
