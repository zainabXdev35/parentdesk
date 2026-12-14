// Admin endpoints for reviewing, editing, approving, and rejecting AI-drafted fee reminders.
import { Router } from 'express';
import { z } from 'zod';
import { Reminder } from '../models/index.js';
import { requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { HttpError, notFound } from '../utils/errors.js';
import { approveAndSendReminder, rejectFeeReminder, serializeReminder } from '../services/automation.js';

const router = Router();
router.use(requireRole('admin'));

router.get('/', async (req, res) => {
  const list = await Reminder.find({ schoolId: req.user.schoolId }).sort({ createdAt: -1 }).limit(300).lean();
  res.json(list.map(serializeReminder));
});

router.patch('/:id', validate(z.object({
  draft: z.string().trim().min(1).max(2000).optional(),
  channel: z.enum(['WhatsApp', 'SMS', 'Email']).optional(),
})), async (req, res) => {
  const reminder = await Reminder.findOne({ _id: req.params.id, schoolId: req.user.schoolId });
  if (!reminder) throw notFound('Reminder');
  if (reminder.status !== 'pending') throw new HttpError(400, 'Only pending reminders can be edited.');
  if (req.body.draft !== undefined) reminder.draft = req.body.draft;
  if (req.body.channel !== undefined) reminder.channel = req.body.channel;
  await reminder.save();
  res.json(serializeReminder(reminder.toObject()));
});

router.post('/:id/approve', validate(z.object({
  draft: z.string().trim().min(1).max(2000).optional(),
  channel: z.enum(['WhatsApp', 'SMS', 'Email']).optional(),
})), async (req, res) => {
  const result = await approveAndSendReminder({
    schoolId: req.user.schoolId,
    reminderId: req.params.id,
    user: req.user,
    draft: req.body.draft,
    channel: req.body.channel,
  });
  res.json(result);
});

router.post('/:id/reject', async (req, res) => {
  const reminder = await rejectFeeReminder({
    schoolId: req.user.schoolId,
    reminderId: req.params.id,
    user: req.user,
  });
  res.json({ ok: true, reminder });
});

export default router;
