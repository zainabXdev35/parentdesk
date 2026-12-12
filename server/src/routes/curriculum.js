// Subjects, who teaches them, the tests (assessments) in them, and the scores students get.
//   Subject          – "Mathematics" (defined once per school by the admin)
//   ClassSubject     – "Mathematics is taught in Class 8-A by Ms. Ayesha"   ← decides who may enter marks
//   Assessment       – "Quiz 1, out of 20" in that class and subject
//   Score            – one student's mark for one assessment
import { Router } from 'express';
import { z } from 'zod';
import { Assessment, Class, ClassSubject, Score, Student, Subject, User } from '../models/index.js';
import { requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { HttpError, notFound } from '../utils/errors.js';
import { logAudit } from '../services/helpers.js';

const router = Router();
const normalize = (s) => s.trim().replace(/\s+/g, ' ');

// Admin + the teacher of that class-subject may manage its assessments and scores.
async function assertCanTeach(user, classId, subjectId) {
  const cs = await ClassSubject.findOne({ schoolId: user.schoolId, classId, subjectId }).lean();
  if (!cs) throw new HttpError(404, 'That subject is not set up for this class yet. Ask your administrator.');
  if (user.role === 'admin') return cs;
  if (user.role === 'teacher' && cs.teacherId && String(cs.teacherId) === user.id) return cs;
  throw new HttpError(403, 'You are not the teacher of this subject in this class.');
}

// ── Whole curriculum in one call (used by the admin Setup page) ──
router.get('/curriculum', requireRole('admin'), async (req, res) => {
  const schoolId = req.user.schoolId;
  const [subjects, classSubjects, assessments] = await Promise.all([
    Subject.find({ schoolId }).sort({ name: 1 }).lean(), ClassSubject.find({ schoolId }).lean(), Assessment.find({ schoolId }).sort({ order: 1 }).lean(),
  ]);
  res.json({
    subjects: subjects.map((s) => ({ id: String(s._id), name: s.name })),
    classSubjects: classSubjects.map((c) => ({ id: String(c._id), classId: String(c.classId), subjectId: String(c.subjectId), teacherId: c.teacherId ? String(c.teacherId) : null })),
    assessments: assessments.map((a) => ({ id: String(a._id), classId: String(a.classId), subjectId: String(a.subjectId), name: a.name, max: a.max, weight: a.weight })),
  });
});

// ── Subjects ──
router.post('/subjects', requireRole('admin'), validate(z.object({ name: z.string().trim().min(2).max(40) })), async (req, res) => {
  const name = normalize(req.body.name);
  const subject = await Subject.create({ schoolId: req.user.schoolId, name, nameKey: name.toLowerCase() });
  await logAudit(req.user, 'Created subject', name);
  res.status(201).json({ id: String(subject._id), name });
});

router.delete('/subjects/:id', requireRole('admin'), async (req, res) => {
  const subject = await Subject.findOne({ _id: req.params.id, schoolId: req.user.schoolId });
  if (!subject) throw notFound('Subject');
  if (await ClassSubject.exists({ schoolId: req.user.schoolId, subjectId: subject._id })) throw new HttpError(409, 'This subject is still taught in some classes. Remove it from those classes first.');
  await subject.deleteOne();
  await logAudit(req.user, 'Deleted subject', subject.name);
  res.json({ ok: true });
});

// ── "Subject X is taught in Class Y by Teacher Z" (teacherId may be null = nobody yet) ──
router.put('/class-subjects', requireRole('admin'), validate(z.object({ classId: z.string(), subjectId: z.string(), teacherId: z.string().nullable().optional() })), async (req, res) => {
  const schoolId = req.user.schoolId;
  const { classId, subjectId, teacherId } = req.body;
  const [cls, subject] = await Promise.all([Class.findOne({ _id: classId, schoolId }), Subject.findOne({ _id: subjectId, schoolId })]);
  if (!cls) throw notFound('Class');
  if (!subject) throw notFound('Subject');
  if (teacherId) {
    const teacher = await User.findOne({ _id: teacherId, schoolId, role: 'teacher', active: true }).lean();
    if (!teacher) throw new HttpError(400, 'That teacher was not found in your school.');
    // a subject teacher can also open the class (attendance, comments)
    await Class.updateOne({ _id: cls._id }, { $addToSet: { teacherIds: teacher._id } });
  }
  const cs = await ClassSubject.findOneAndUpdate({ classId, subjectId }, { $set: { schoolId, teacherId: teacherId || null } }, { upsert: true, returnDocument: 'after' });
  await logAudit(req.user, 'Assigned subject', `${subject.name} · ${cls.name}`);
  res.json({ id: String(cs._id), classId, subjectId, teacherId: cs.teacherId ? String(cs.teacherId) : null });
});

router.delete('/class-subjects/:id', requireRole('admin'), async (req, res) => {
  const cs = await ClassSubject.findOne({ _id: req.params.id, schoolId: req.user.schoolId });
  if (!cs) throw notFound('Class subject');
  const ids = (await Assessment.find({ schoolId: req.user.schoolId, classId: cs.classId, subjectId: cs.subjectId }).select('_id').lean()).map((a) => a._id);
  await Score.deleteMany({ schoolId: req.user.schoolId, assessmentId: { $in: ids } });
  await Assessment.deleteMany({ _id: { $in: ids } });
  await cs.deleteOne();
  await logAudit(req.user, 'Removed subject from class', String(cs.subjectId));
  res.json({ ok: true });
});

// ── Assessments ──
const assessmentBody = z.object({ name: z.string().trim().min(1).max(40), max: z.coerce.number().positive().max(1000).default(100), weight: z.coerce.number().min(0).max(100).default(1) });

router.post('/assessments', requireRole('admin', 'teacher'), validate(assessmentBody.extend({ classId: z.string(), subjectId: z.string() })), async (req, res) => {
  const { classId, subjectId, name, max, weight } = req.body;
  await assertCanTeach(req.user, classId, subjectId);
  const count = await Assessment.countDocuments({ schoolId: req.user.schoolId, classId, subjectId });
  if (count >= 15) throw new HttpError(400, 'A subject can have at most 15 assessments.');
  const a = await Assessment.create({ schoolId: req.user.schoolId, classId, subjectId, name, max, weight, order: count + 1 });
  res.status(201).json({ id: String(a._id), classId, subjectId, name, max, weight });
});

router.patch('/assessments/:id', requireRole('admin', 'teacher'), validate(assessmentBody.partial()), async (req, res) => {
  const a = await Assessment.findOne({ _id: req.params.id, schoolId: req.user.schoolId });
  if (!a) throw notFound('Assessment');
  await assertCanTeach(req.user, a.classId, a.subjectId);
  if (req.body.max && req.body.max !== a.max) {
    const over = await Score.exists({ schoolId: req.user.schoolId, assessmentId: a._id, score: { $gt: req.body.max } });
    if (over) throw new HttpError(400, 'Some students already have a score higher than that maximum. Fix those scores first.');
  }
  Object.assign(a, req.body); await a.save();
  res.json({ id: String(a._id), name: a.name, max: a.max, weight: a.weight });
});

router.delete('/assessments/:id', requireRole('admin', 'teacher'), async (req, res) => {
  const a = await Assessment.findOne({ _id: req.params.id, schoolId: req.user.schoolId });
  if (!a) throw notFound('Assessment');
  await assertCanTeach(req.user, a.classId, a.subjectId);
  await Score.deleteMany({ schoolId: req.user.schoolId, assessmentId: a._id });
  await a.deleteOne();
  res.json({ ok: true });
});

// ── Save scores for one class + subject. score null = clear it. ──
router.put('/scores/class/:classId/subject/:subjectId', requireRole('admin', 'teacher'), validate(z.object({
  scores: z.array(z.object({ studentId: z.string(), assessmentId: z.string(), score: z.number().min(0).nullable() })).min(1).max(5000),
})), async (req, res) => {
  const schoolId = req.user.schoolId;
  const { classId, subjectId } = req.params;
  await assertCanTeach(req.user, classId, subjectId);

  const [students, assessments] = await Promise.all([
    Student.find({ schoolId, classId }).select('_id').lean(), Assessment.find({ schoolId, classId, subjectId }).lean(),
  ]);
  const okStudent = new Set(students.map((s) => String(s._id)));
  const maxOf = new Map(assessments.map((a) => [String(a._id), a]));

  for (const s of req.body.scores) {
    if (!okStudent.has(s.studentId)) throw new HttpError(400, 'One or more students are not in this class.');
    const a = maxOf.get(s.assessmentId);
    if (!a) throw new HttpError(400, 'One or more assessments do not belong to this class and subject.');
    if (s.score != null && s.score > a.max) throw new HttpError(400, `A score for “${a.name}” is higher than its maximum (${a.max}).`);
  }
  for (const s of req.body.scores) {
    if (s.score == null) await Score.deleteOne({ studentId: s.studentId, assessmentId: s.assessmentId });
    else await Score.updateOne({ studentId: s.studentId, assessmentId: s.assessmentId }, { $set: { schoolId, score: s.score } }, { upsert: true });
  }
  const [cls, subject] = await Promise.all([Class.findById(classId).lean(), Subject.findById(subjectId).lean()]);
  await logAudit(req.user, 'Saved marks', `${cls?.name} · ${subject?.name}`);
  res.json({ ok: true, saved: req.body.scores.length });
});

export default router;
