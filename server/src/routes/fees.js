import { Router } from 'express';
import { z } from 'zod';
import { Class, Fee, Student } from '../models/index.js';
import { requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { HttpError, notFound } from '../utils/errors.js';
import { isISODate, todayISO } from '../utils/dates.js';
import { nextSeq } from '../models/index.js';
import { serializeFee } from '../services/serialize.js';
import { logAudit } from '../services/helpers.js';

const router = Router();
router.use(requireRole('admin'));

router.get('/', async (req, res) => {
  const fees = await Fee.find({ schoolId: req.user.schoolId }).sort({ createdAt: -1 }).limit(1000).lean();
  const today = todayISO(new Date(), req.school?.timezone);
  res.json(fees.map((f) => serializeFee(f, today)));
});

// Generate one invoice per student for a term (whole school, or one class). Safe to run twice: skips duplicates.
router.post('/bulk', validate(z.object({
  term: z.string().trim().min(3).max(40),                       // e.g. "November 2026"
  amount: z.coerce.number().positive().max(10_000_000),
  dueDate: z.string().refine(isISODate, 'Use the format YYYY-MM-DD'),
  className: z.string().trim().optional(),                      // leave out = whole school
})), async (req, res) => {
  const { term, amount, dueDate, className } = req.body;
  const schoolId = req.user.schoolId;
  const filter = { schoolId };
  if (className) {
    const cls = await Class.findOne({ schoolId, nameKey: className.trim().toLowerCase() }).lean();
    if (!cls) throw notFound('Class');
    filter.classId = cls._id;
  }
  const students = await Student.find(filter).lean();
  if (!students.length) throw new HttpError(400, 'There are no students to invoice yet.');

  const already = new Set((await Fee.find({ schoolId, term }).select('studentId').lean()).map((f) => String(f.studentId)));
  let created = 0;
  for (const s of students) {
    if (already.has(String(s._id))) continue;
    const seq = await nextSeq(schoolId, 'invoice');
    await Fee.create({ schoolId, studentId: s._id, invoiceNo: `INV-${1000 + seq}`, term, amount, dueDate });
    created += 1;
  }
  await logAudit(req.user, 'Generated invoices', `${term} · ${created} invoices`);
  res.status(201).json({ created, skipped: students.length - created });
});

router.patch('/:id/pay', async (req, res) => {
  const fee = await Fee.findOne({ _id: req.params.id, schoolId: req.user.schoolId });
  if (!fee) throw notFound('Invoice');
  if (!fee.paidAt) { fee.paidAt = new Date(); await fee.save(); await logAudit(req.user, 'Marked invoice paid', fee.invoiceNo); }
  res.json(serializeFee(fee.toObject(), todayISO(new Date(), req.school?.timezone)));
});

router.delete('/:id', async (req, res) => {
  const fee = await Fee.findOne({ _id: req.params.id, schoolId: req.user.schoolId });
  if (!fee) throw notFound('Invoice');
  if (fee.paidAt) throw new HttpError(409, 'Paid invoices cannot be deleted.');
  await fee.deleteOne();
  await logAudit(req.user, 'Voided invoice', fee.invoiceNo);
  res.json({ ok: true });
});

export default router;
