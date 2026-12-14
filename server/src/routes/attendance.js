import { Router } from 'express';
import { z } from 'zod';
import { Attendance, AttendanceSession, Student } from '../models/index.js';
import { requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { HttpError } from '../utils/errors.js';
import { todayISO } from '../utils/dates.js';
import { assertTeacherOfClass } from '../services/access.js';
import { logAudit, notifyAbout } from '../services/helpers.js';
import { triggerAbsenceAutomation } from '../services/automation.js';

const router = Router();
router.use(requireRole('admin', 'teacher'));

router.get('/class/:classId', async (req, res) => {
  const cls = await assertTeacherOfClass(req.user, req.params.classId);
  const date = todayISO(new Date(), req.school?.timezone);
  const [records, session] = await Promise.all([
    Attendance.find({ schoolId: req.user.schoolId, classId: cls._id, date }).lean(),
    AttendanceSession.findOne({ schoolId: req.user.schoolId, classId: cls._id, date }).lean(),
  ]);
  res.json({ date, submitted: !!session, records: records.map((r) => ({ studentId: String(r.studentId), status: r.status })) });
});

// A teacher submits the whole class for TODAY (and may re-submit to correct mistakes).
router.post('/submit', validate(z.object({
  classId: z.string(),
  records: z.array(z.object({ studentId: z.string(), status: z.enum(['Present', 'Absent', 'Late']) })).min(1).max(200),
})), async (req, res) => {
  const { classId, records } = req.body;
  const cls = await assertTeacherOfClass(req.user, classId);
  const schoolId = req.user.schoolId;
  const date = todayISO(new Date(), req.school?.timezone);

  const students = await Student.find({ schoolId, classId: cls._id }).lean();
  const byId = new Map(students.map((s) => [String(s._id), s]));
  if (records.some((r) => !byId.has(r.studentId))) throw new HttpError(400, 'One or more students are not in this class.');

  const before = new Map((await Attendance.find({ schoolId, classId: cls._id, date }).lean()).map((a) => [String(a.studentId), a.status]));
  let newAlerts = 0;
  let absent = 0;

  for (const r of records) {
    await Attendance.updateOne(
      { studentId: r.studentId, date },
      { $set: { schoolId, classId: cls._id, status: r.status, markedBy: req.user.id } },
      { upsert: true },
    );
    if (r.status !== 'Absent') continue;
    absent += 1;
    if (before.get(r.studentId) === 'Absent') continue; // already alerted earlier today

    // Newly absent → alert the parent(s) and count total absences
    newAlerts += 1;
    const student = byId.get(r.studentId);
    const total = await Attendance.countDocuments({ schoolId, studentId: r.studentId, status: 'Absent' });
    await notifyAbout(schoolId, r.studentId, {
      type: 'absence', title: 'Absence alert',
      body: `${student.name.split(' ')[0]} was marked absent today.${total >= 3 ? ` This is absence #${total}; the school administration has been notified.` : ''}`,
    });
    // Trigger the n8n Absence Alerts workflow without blocking attendance submission if n8n is offline.
    triggerAbsenceAutomation({ schoolId, classId: cls._id, className: cls.name, student, date, totalAbsences: total, markedBy: req.user }).catch(() => {});
  }

  await AttendanceSession.updateOne({ classId: cls._id, date }, { $set: { schoolId, submittedBy: req.user.id, submittedAt: new Date() } }, { upsert: true });
  await logAudit(req.user, 'Submitted attendance', `${cls.name} · ${absent} absent`);
  res.json({ ok: true, date, absent, newAlerts });
});

export default router;
