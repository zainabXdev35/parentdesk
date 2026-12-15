import { Router } from 'express';
import { z } from 'zod';
import multer from 'multer';
import { parse } from 'csv-parse/sync';
import { Attendance, Class, Comment, Fee, ParentLink, Score, Student } from '../models/index.js';
import { requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { HttpError, notFound } from '../utils/errors.js';
import { createStudent, findOrCreateClass, syncStudentContact } from '../services/students.js';
import { logAudit } from '../services/helpers.js';

const router = Router();
// Files are kept in memory (never on disk: hosts like Railway wipe the disk on every deploy). Max 1 MB.
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 1024 * 1024 } });

router.get('/', requireRole('admin', 'teacher'), async (req, res) => {
  let classFilter = { schoolId: req.user.schoolId };
  if (req.user.role === 'teacher') classFilter = { ...classFilter, teacherIds: req.user.id };
  const classes = await Class.find(classFilter).lean();
  const students = await Student.find({ schoolId: req.user.schoolId, classId: { $in: classes.map((c) => c._id) } }).sort({ roll: 1 }).lean();
  const nameOf = new Map(classes.map((c) => [String(c._id), c.name]));
  res.json(students.map((s) => ({ id: String(s._id), name: s.name, roll: s.roll, class: nameOf.get(String(s.classId)), parent: s.parentName, phone: s.parentPhone })));
});

const one = z.object({
  name: z.string().trim().min(1).max(80),
  className: z.string().trim().min(1).max(40),
  parentName: z.string().trim().max(80).optional(),
  parentPhone: z.string().trim().max(30).optional(),
  parentEmail: z.string().trim().toLowerCase().email().optional().or(z.literal('')),
});

router.post('/', requireRole('admin'), validate(one), async (req, res) => {
  const { student, credentials, className } = await createStudent(req.user.schoolId, req.body);
  await logAudit(req.user, 'Added student', `${student.name} (${className})`);
  res.status(201).json({ id: String(student._id), credentials });
});

// Accepts EITHER a CSV file (field "file") OR JSON { rows: [...] }.
// CSV columns: name, class, parent, phone, email   (header names are case-insensitive)
const pick = (row, ...keys) => { for (const k of keys) if (row[k] != null && String(row[k]).trim() !== '') return String(row[k]).trim(); return ''; };

router.post('/import', requireRole('admin'), upload.single('file'), async (req, res) => {
  let rows;
  if (req.file) {
    try {
      rows = parse(req.file.buffer, { columns: (h) => h.map((x) => String(x).trim().toLowerCase()), skip_empty_lines: true, trim: true, bom: true });
    } catch { throw new HttpError(400, 'Could not read that CSV file. Check it has a header row.'); }
  } else rows = req.body?.rows;
  if (!Array.isArray(rows) || rows.length === 0) throw new HttpError(400, 'No rows to import.');
  if (rows.length > 1000) throw new HttpError(400, 'Please import at most 1000 students at a time.');

  const result = { created: 0, parentsCreated: 0, errors: [], credentials: [] };
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    try {
      const data = one.parse({
        name: pick(r, 'name', 'student', 'student name'),
        className: pick(r, 'class', 'classid', 'grade', 'classname'),
        parentName: pick(r, 'parent', 'guardian', 'parent name', 'parentname'),
        parentPhone: pick(r, 'phone', 'mobile', 'parent phone', 'parentphone'),
        parentEmail: pick(r, 'email', 'parent email', 'parentemail'),
      });
      const { credentials } = await createStudent(req.user.schoolId, data);
      result.created += 1;
      if (credentials) { result.parentsCreated += 1; result.credentials.push(credentials); }
    } catch (e) {
      result.errors.push({ row: i + 1, message: e.issues ? `${e.issues[0].path.join('.')}: ${e.issues[0].message}` : e.message });
    }
  }
  await logAudit(req.user, 'Imported students', `${result.created} rows`);
  res.json(result);
});

router.patch('/:id', requireRole('admin'), validate(z.object({
  name: z.string().trim().min(1).max(80).optional(),
  className: z.string().trim().min(1).max(40).optional(),
  parentName: z.string().trim().max(80).optional(),
  parentPhone: z.string().trim().max(30).optional(),
})), async (req, res) => {
  const student = await Student.findOne({ _id: req.params.id, schoolId: req.user.schoolId });
  if (!student) throw notFound('Student');
  if (req.body.name !== undefined) student.name = req.body.name;
  if (req.body.parentName !== undefined) student.parentName = req.body.parentName;
  if (req.body.parentPhone !== undefined) student.parentPhone = req.body.parentPhone;
  if (req.body.className) {
    const cls = await findOrCreateClass(req.user.schoolId, req.body.className);
    if (String(cls._id) !== String(student.classId)) {
      const last = await Student.findOne({ schoolId: req.user.schoolId, classId: cls._id }).sort({ roll: -1 }).lean();
      student.classId = cls._id;
      student.roll = (last?.roll || 0) + 1;
    }
  }
  await student.save();
  await syncStudentContact({
    schoolId: req.user.schoolId,
    studentId: student._id,
    name: req.body.name,
    parentName: req.body.parentName,
    parentPhone: req.body.parentPhone,
  });
  await logAudit(req.user, 'Updated student', student.name);
  res.json({ ok: true, id: String(student._id) });
});

router.delete('/:id', requireRole('admin'), async (req, res) => {
  const student = await Student.findOne({ _id: req.params.id, schoolId: req.user.schoolId });
  if (!student) throw notFound('Student');
  await Promise.all([
    ParentLink.deleteMany({ schoolId: req.user.schoolId, studentId: student._id }),
    Attendance.deleteMany({ schoolId: req.user.schoolId, studentId: student._id }),
    Score.deleteMany({ schoolId: req.user.schoolId, studentId: student._id }),
    Comment.deleteMany({ schoolId: req.user.schoolId, studentId: student._id }),
    Fee.deleteMany({ schoolId: req.user.schoolId, studentId: student._id }),
  ]);
  await student.deleteOne();
  await logAudit(req.user, 'Deleted student', student.name);
  res.json({ ok: true });
});

export default router;
