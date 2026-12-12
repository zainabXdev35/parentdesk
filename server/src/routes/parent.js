import { Router } from 'express';
import { Attendance, Class, Comment, Fee, Student } from '../models/index.js';
import { requireRole } from '../middleware/auth.js';
import { assertParentOfStudent, childIdsOfParent } from '../services/access.js';
import { loadCurriculum } from '../services/curriculum.js';
import { serializeFee } from '../services/serialize.js';
import { todayISO } from '../utils/dates.js';

const router = Router();
router.use(requireRole('parent'));

router.get('/children', async (req, res) => {
  const ids = await childIdsOfParent(req.user);
  const students = await Student.find({ schoolId: req.user.schoolId, _id: { $in: ids } }).lean();
  const classes = await Class.find({ schoolId: req.user.schoolId, _id: { $in: students.map((s) => s.classId) } }).lean();
  const nameOf = new Map(classes.map((c) => [String(c._id), c.name]));
  res.json(students.map((s) => ({ id: String(s._id), name: s.name, class: nameOf.get(String(s.classId)), roll: s.roll })));
});

// Every route below first checks "is this YOUR child?" (assertParentOfStudent).
router.get('/children/:studentId/attendance', async (req, res) => {
  const s = await assertParentOfStudent(req.user, req.params.studentId);
  const month = /^\d{4}-\d{2}$/.test(req.query.month || '') ? req.query.month : todayISO().slice(0, 7);
  const rows = await Attendance.find({ schoolId: req.user.schoolId, studentId: s._id, date: { $gte: `${month}-01`, $lte: `${month}-31` } }).sort({ date: 1 }).lean();
  res.json(rows.map((r) => ({ date: r.date, status: r.status })));
});

router.get('/children/:studentId/fees', async (req, res) => {
  const s = await assertParentOfStudent(req.user, req.params.studentId);
  const fees = await Fee.find({ schoolId: req.user.schoolId, studentId: s._id }).sort({ createdAt: -1 }).lean();
  res.json(fees.map((f) => serializeFee(f, todayISO())));
});

router.get('/children/:studentId/scores', async (req, res) => {
  const s = await assertParentOfStudent(req.user, req.params.studentId);
  const cls = await Class.findById(s.classId).lean();
  const [{ subjectsByClass, scoresByStudent }, c] = await Promise.all([
    loadCurriculum(req.user.schoolId, [cls], req.user),
    Comment.findOne({ schoolId: req.user.schoolId, studentId: s._id, status: 'approved' }).lean(), // ONLY approved comments
  ]);
  const mine = scoresByStudent.get(String(s._id)) || {};
  res.json({
    class: cls.name,
    subjects: (subjectsByClass.get(String(cls._id)) || []).map((sub) => ({ id: sub.id, name: sub.name, teacher: sub.teacher, assessments: sub.assessments.map((a) => ({ ...a, score: mine[a.id] ?? null })) })),
    comment: c?.text || null,
  });
});

export default router;
