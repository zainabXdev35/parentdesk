// AI-drafted teacher comments. The draft is saved with status "review": a teacher must approve it before any parent can see it.
import { Attendance, Class, Comment, Student } from '../models/index.js';
import { generateText } from '../ai/index.js';
import { buildCommentPrompt } from '../ai/prompt.js';
import { loadCurriculum } from './curriculum.js';
import { studentAverage } from './scoring.js';
import { consume } from './usage.js';
import { logAudit } from './helpers.js';
import { assertTeacherOfClass, assertTeacherOfStudent } from './access.js';

export async function draftComments({ user, classId, studentIds, force = false }) {
  const schoolId = user.schoolId;
  let students;
  if (classId) { const cls = await assertTeacherOfClass(user, classId); students = await Student.find({ schoolId, classId: cls._id }).sort({ roll: 1 }).lean(); }
  else { students = []; for (const id of studentIds || []) students.push(await assertTeacherOfStudent(user, id)); }

  const classes = await Class.find({ schoolId, _id: { $in: [...new Set(students.map((s) => String(s.classId)))] } }).lean();
  const cur = await loadCurriculum(schoolId, classes, user);
  const existing = new Map((await Comment.find({ schoolId, studentId: { $in: students.map((s) => s._id) } }).lean()).map((c) => [String(c.studentId), c]));

  const out = { drafted: 0, skipped: 0, error: null };
  for (const s of students) {
    const prev = existing.get(String(s._id));
    if (prev?.status === 'approved' || (prev && prev.status !== 'none' && !force)) { out.skipped += 1; continue; } // never overwrite an approved comment
    const subjects = cur.subjectsByClass.get(String(s.classId)) || [];
    const scores = cur.scoresByStudent.get(String(s._id)) || {};
    const subjectLines = subjects.map((sub) => ({ sub, avg: studentAverage(scores, sub.assessments) })).filter((x) => x.avg != null).map((x) => `${x.sub.name}: ${x.avg}%`);
    const avg = studentAverage(scores, subjects.flatMap((x) => x.assessments));
    const absences = await Attendance.countDocuments({ schoolId, studentId: s._id, status: 'Absent' });
    try {
      await consume(schoolId, 'aiReplies');
      const { system, prompt } = buildCommentPrompt({ firstName: s.name.split(' ')[0], avg, absences, subjectLines });
      const text = (await generateText({ system, prompt })).replace(/\s+/g, ' ').trim().slice(0, 600);
      await Comment.updateOne({ studentId: s._id }, { $set: { schoolId, status: 'review', text } }, { upsert: true });
      out.drafted += 1;
    } catch (e) { out.error = e.details?.code === 'QUOTA_REACHED' ? 'This school has used all of its AI allowance for the month.' : `The AI service had a problem: ${e.message}`; break; }
  }
  if (out.drafted) await logAudit(user, 'Drafted AI comments', `${out.drafted} student(s)`);
  return out;
}
