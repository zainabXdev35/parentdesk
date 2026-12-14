// The VERIFIED parent's own children, written as short fact lines the assistant may use.
// Uses exactly the same rules as the app: a parent only ever gets children linked to their own account,
// and only a teacher comment that was APPROVED. (Consistency rule: one set of permission rules.)
import { Attendance, Class, Comment, Fee, ParentLink, Student } from '../models/index.js';
import { isoToLabel, todayISO } from '../utils/dates.js';
import { feeStatus } from './serialize.js';
import { loadCurriculum } from './curriculum.js';
import { studentAverage } from './scoring.js';

const pkr = (n) => 'PKR ' + Number(n).toLocaleString('en-US');

// Pure: builds the lines from already-loaded data (easy to unit-test)
export function renderChildLines({ student, className, teachers, today, todayStatus, month, totalAbsences, fees, subjects, scores, comment }) {
  const f = student.name;
  const lines = [`CHILD (${f}): ${f}, ${className}, roll ${student.roll}.${teachers?.length ? ` Class teacher(s): ${teachers.join(', ')}.` : ''}`];
  const present = month.present; const absent = month.absent; const late = month.late;
  lines.push(`ATTENDANCE (${f}): today (${isoToLabel(today)}): ${todayStatus || 'not marked yet'}. This month: ${absent} absent, ${late} late, ${present} present. Total absences recorded: ${totalAbsences}.`);
  lines.push(fees.length
    ? `FEES (${f}): ${fees.slice(0, 6).map((x) => `${x.invoiceNo} ${x.term} ${pkr(x.amount)} due ${isoToLabel(x.dueDate)} ${feeStatus(x, today).toUpperCase()}`).join('; ')}.`
    : `FEES (${f}): no invoices have been issued yet.`);
  const parts = []; const allAssessments = [];
  for (const s of subjects) {
    allAssessments.push(...s.assessments);
    const avg = studentAverage(scores, s.assessments);
    if (avg == null) continue;
    const detail = s.assessments.filter((a) => scores[a.id] != null).map((a) => `${a.name} ${scores[a.id]}/${a.max}`).join(', ');
    parts.push(`${s.name} ${avg}% (${detail})`);
  }
  const overall = studentAverage(scores, allAssessments);
  lines.push(parts.length ? `MARKS (${f}): ${parts.join('; ')}. Overall average ${overall}%.` : `MARKS (${f}): no marks have been entered yet.`);
  if (comment) lines.push(`TEACHER COMMENT (${f}): "${comment}"`);
  return lines;
}

export async function childFactsForParent(user) {
  const schoolId = user.schoolId; const today = todayISO(new Date(), user.timezone); const month = today.slice(0, 7);
  const links = await ParentLink.find({ schoolId, parentId: user.id }).lean();
  if (!links.length) return [];
  const students = await Student.find({ schoolId, _id: { $in: links.map((l) => l.studentId) } }).lean();
  const classes = await Class.find({ schoolId, _id: { $in: students.map((s) => s.classId) } }).lean();
  const cur = await loadCurriculum(schoolId, classes, { role: 'parent', id: user.id });
  const out = [];
  for (const s of students) {
    const cls = classes.find((c) => String(c._id) === String(s.classId));
    const [att, absentAll, fees, c] = await Promise.all([
      Attendance.find({ schoolId, studentId: s._id, date: { $gte: `${month}-01`, $lte: `${month}-31` } }).lean(),
      Attendance.countDocuments({ schoolId, studentId: s._id, status: 'Absent' }),
      Fee.find({ schoolId, studentId: s._id }).sort({ createdAt: -1 }).limit(6).lean(),
      Comment.findOne({ schoolId, studentId: s._id, status: 'approved' }).lean(), // ONLY approved comments
    ]);
    const count = (st) => att.filter((a) => a.status === st).length;
    out.push({
      studentId: String(s._id), name: s.name,
      lines: renderChildLines({
        student: s, className: cls?.name || '', teachers: [], today, todayStatus: att.find((a) => a.date === today)?.status,
        month: { present: count('Present'), absent: count('Absent'), late: count('Late') }, totalAbsences: absentAll, fees,
        subjects: cur.subjectsByClass.get(String(s.classId)) || [], scores: cur.scoresByStudent.get(String(s._id)) || {}, comment: c?.text || null,
      }),
    });
  }
  return out;
}
