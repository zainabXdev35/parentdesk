import { Router } from 'express';
import { z } from 'zod';
import { Comment } from '../models/index.js';
import { requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { assertTeacherOfStudent } from '../services/access.js';
import { logAudit, notifyAbout } from '../services/helpers.js';
import { draftComments } from '../services/commentDraft.js';

const router = Router();
router.use(requireRole('admin', 'teacher'));

// Ask the AI to DRAFT comments (for a whole class, or chosen students). Drafts are saved as "review":
// nothing reaches a parent until a teacher approves it. An approved comment is never overwritten.
router.post('/draft', validate(z.object({ classId: z.string().optional(), studentIds: z.array(z.string()).max(200).optional(), force: z.boolean().optional() }).refine((b) => b.classId || b.studentIds?.length, 'Give a classId or studentIds')), async (req, res) => {
  res.json(await draftComments({ user: req.user, ...req.body }));
});

// Save a teacher comment's text and status. Parents only ever see comments with status "approved".
// AI PHASE: the AI will WRITE the draft here (status "review"); the teacher still approves it.
router.put('/:studentId', validate(z.object({
  status: z.enum(['none', 'review', 'approved', 'rejected']),
  text: z.string().max(2000).optional(),
})), async (req, res) => {
  const student = await assertTeacherOfStudent(req.user, req.params.studentId);
  const schoolId = req.user.schoolId;
  const prev = await Comment.findOne({ schoolId, studentId: student._id }).lean();

  const set = { schoolId, status: req.body.status };
  if (req.body.text !== undefined) set.text = req.body.text;
  if (req.body.status === 'approved') { set.approvedBy = req.user.id; set.approvedAt = new Date(); }
  await Comment.updateOne({ studentId: student._id }, { $set: set }, { upsert: true });

  if (req.body.status === 'approved' && prev?.status !== 'approved') {
    await notifyAbout(schoolId, student._id, { type: 'result', title: 'Teacher comment', body: `A new comment from ${req.user.name} about ${student.name.split(' ')[0]} is available.` });
    await logAudit(req.user, 'Approved AI comment', student.name);
  }
  res.json({ ok: true });
});

export default router;
