import { Router } from 'express';
import { z } from 'zod';
import { Ticket, nextSeq } from '../models/index.js';
import { requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { notFound } from '../utils/errors.js';
import { assertParentOfStudent } from '../services/access.js';
import { logAudit, notifyAbout } from '../services/helpers.js';
import { serializeTicket } from '../services/serialize.js';

const router = Router();

router.get('/', requireRole('admin', 'parent'), async (req, res) => {
  const filter = { schoolId: req.user.schoolId };
  if (req.user.role === 'parent') filter.parentId = req.user.id;
  res.json((await Ticket.find(filter).sort({ number: -1 }).limit(200).lean()).map(serializeTicket));
});

// A parent's question the chatbot couldn't answer. AI PHASE: replaced by Chatwoot conversations (kept until then).
router.post('/', requireRole('parent'), validate(z.object({
  studentId: z.string(), question: z.string().trim().min(3).max(2000), note: z.string().trim().max(300).optional(),
})), async (req, res) => {
  const student = await assertParentOfStudent(req.user, req.body.studentId);
  const number = 200 + (await nextSeq(req.user.schoolId, 'ticket'));
  const ticket = await Ticket.create({
    schoolId: req.user.schoolId, number, studentId: student._id, parentId: req.user.id,
    parentName: student.parentName || req.user.name, childName: student.name, question: req.body.question, note: req.body.note || '',
  });
  res.status(201).json(serializeTicket(ticket.toObject()));
});

router.post('/:id/reply', requireRole('admin'), validate(z.object({ text: z.string().trim().min(1).max(2000) })), async (req, res) => {
  const ticket = await Ticket.findOne({ _id: req.params.id, schoolId: req.user.schoolId });
  if (!ticket) throw notFound('Ticket');
  ticket.reply = req.body.text; ticket.status = 'resolved'; await ticket.save();
  if (ticket.studentId) await notifyAbout(req.user.schoolId, ticket.studentId, { type: 'notice', title: `Reply to your question (T-${ticket.number})`, body: req.body.text });
  await logAudit(req.user, 'Resolved ticket', `T-${ticket.number}`);
  res.json(serializeTicket(ticket.toObject()));
});

export default router;
