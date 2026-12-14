// Reading an uploaded file into searchable passages. Used by the upload route AND the seed script.
import { PDFParse } from 'pdf-parse';
import { DocChunk, Document } from '../models/index.js';
import { HttpError } from '../utils/errors.js';
import { chunkText } from '../utils/chunk.js';
import { isStorageConfigured, uploadRawBuffer } from './storage.js';

// "01_Student_Handbook_2026.pdf" → "Student Handbook 2026"
export const tidyTitle = (name) => name.replace(/\.[^.]+$/, '').replace(/^\d+[\s_.-]+/, '').replace(/_+/g, ' ').replace(/\s+/g, ' ').trim();

// Only these types are accepted. We check the EXTENSION and, for PDFs, the file's real content
// signature ("%PDF-"), never just the type the browser claims, so a renamed program can't slip in.
export async function extractPages(file) {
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

// Creates the Document record, reads the text, saves the passages. Returns the document (status ready | failed).
export async function ingestDocument({ schoolId, userId, file, audience = 'parents', title }) {
  const doc = await Document.create({
    schoolId, title: (title || tidyTitle(file.originalname)).slice(0, 120) || 'Untitled', filename: file.originalname,
    mime: file.mimetype || '', size: file.size ?? file.buffer.length, audience, uploadedBy: userId,
  });
  try {
    const pages = await extractPages(file);
    const chunks = [];
    for (const p of pages) for (const text of chunkText(p.text)) chunks.push({ schoolId, documentId: doc._id, audience, index: chunks.length, page: p.page, text });
    if (chunks.reduce((n, c) => n + c.text.length, 0) < 20) throw new Error('No readable text found. Scanned images are not supported yet; upload a text-based PDF.');
    await DocChunk.insertMany(chunks);
    let cloudinaryPublicId = '';
    if (isStorageConfigured()) {
      try {
        const stored = await uploadRawBuffer({ buffer: file.buffer, schoolId, filename: file.originalname });
        if (stored?.publicId) cloudinaryPublicId = stored.publicId;
      } catch (storageErr) {
        console.warn('Cloudinary document upload skipped:', storageErr.message);
      }
    }
    Object.assign(doc, { status: 'ready', pages: pages.length, chunkCount: chunks.length, cloudinaryPublicId });
  } catch (e) {
    if (e instanceof HttpError && e.status === 400) { await doc.deleteOne(); throw e; } // wrong file type: keep no record
    Object.assign(doc, { status: 'failed', error: e.message || 'Could not read this file.' });
  }
  await doc.save();
  return doc;
}
