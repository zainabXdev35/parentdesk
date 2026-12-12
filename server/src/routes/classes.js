import { Router } from 'express';
import { z } from 'zod';
import { Assessment, Class, ClassSubject, Score, Student, User } from '../models/index.js';
import { requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { HttpError, notFound } from '../utils/errors.js';
import { findOrCreateClass, normalizeClassName } from '../services/students.js';
import { logAudit } from '../services/helpers.js';

const router = Router();

const shape = (c, count = 0) => ({ id: String(c._id), name: c.name, room: c.room, teacherIds: c.teacherIds.map(String), studentCount: count });

router.get('/', requireRole('admin', 'teacher'), async (req, res) => {
  const filter = { schoolId: req.user.schoolId };
  if (req.user.role === 'teacher') filter.teacherIds = req.user.id;
  const classes = await Class.find(filter).sort({ name: 1 }).lean();
  const out = [];
  for (const c of classes) out.push(shape(c, await Student.countDocuments({ schoolId: req.user.schoolId, classId: c._id })));
  res.json(out);
});

router.post('/', requireRole('admin'), validate(z.object({ name: z.string().trim().min(1).max(40), room: z.string().trim().max(20).optional() })), async (req, res) => {
  const before = await Class.countDocuments({ schoolId: req.user.schoolId });
  const cls = await findOrCreateClass(req.user.schoolId, req.body.name);
  if (req.body.room) { cls.room = req.body.room; await cls.save(); }
  if ((await Class.countDocuments({ schoolId: req.user.schoolId })) === before) throw new HttpError(409, 'That class already exists.');
  await logAudit(req.user, 'Created class', cls.name);
  res.status(201).json(shape(cls));
});

// Assign teachers to a class (this is what lets a teacher mark attendance for it).
router.patch('/:id', requireRole('admin'), validate(z.object({
  name: z.string().trim().min(1).max(40).optional(),
  room: z.string().trim().max(20).optional(),
  teacherIds: z.array(z.string()).max(10).optional(),
})), async (req, res) => {
  const cls = await Class.findOne({ _id: req.params.id, schoolId: req.user.schoolId });
  if (!cls) throw notFound('Class');
  if (req.body.teacherIds) {
    const teachers = await User.find({ _id: { $in: req.body.teacherIds }, schoolId: req.user.schoolId, role: 'teacher', active: true }).lean();
    if (teachers.length !== new Set(req.body.teacherIds).size) throw new HttpError(400, 'One or more teachers were not found in your school.');
    cls.teacherIds = teachers.map((t) => t._id);
  }
  if (req.body.room !== undefined) cls.room = req.body.room;
  if (req.body.name) { cls.name = normalizeClassName(req.body.name); cls.nameKey = cls.name.toLowerCase(); }
  await cls.save();
  await logAudit(req.user, 'Updated class', cls.name);
  res.json(shape(cls));
});

router.delete('/:id', requireRole('admin'), async (req, res) => {
  const cls = await Class.findOne({ _id: req.params.id, schoolId: req.user.schoolId });
  if (!cls) throw notFound('Class');
  if (await Student.exists({ schoolId: req.user.schoolId, classId: cls._id })) {
    throw new HttpError(409, 'Move or remove all students from this class before deleting it.');
  }
  const assessmentIds = (await Assessment.find({ schoolId: req.user.schoolId, classId: cls._id }).select('_id').lean()).map((a) => a._id);
  await Promise.all([
    Score.deleteMany({ schoolId: req.user.schoolId, assessmentId: { $in: assessmentIds } }),
    Assessment.deleteMany({ schoolId: req.user.schoolId, classId: cls._id }),
    ClassSubject.deleteMany({ schoolId: req.user.schoolId, classId: cls._id }),
  ]);
  await cls.deleteOne();
  await logAudit(req.user, 'Deleted class', cls.name);
  res.json({ ok: true });
});

export default router;
