// Loads subjects, assessments and scores for a set of classes, in the shape the apps use.
// Class averages are computed here from EVERY student in the class (so a parent sees a real class
// average, not just their own child), but only as an aggregate and only when 3+ students have a
// score, so one child's mark can never be worked out from it.
import { Assessment, ClassSubject, Score, Subject, User } from '../models/index.js';
import { percent } from './scoring.js';

const MIN_FOR_AVERAGE = 3;

export async function loadCurriculum(schoolId, classes, viewer) {
  const classIds = classes.map((c) => c._id);
  const [classSubjects, assessments, subjects] = await Promise.all([
    ClassSubject.find({ schoolId, classId: { $in: classIds } }).lean(),
    Assessment.find({ schoolId, classId: { $in: classIds } }).sort({ order: 1 }).lean(),
    Subject.find({ schoolId }).lean(),
  ]);
  const scores = assessments.length ? await Score.find({ schoolId, assessmentId: { $in: assessments.map((a) => a._id) } }).lean() : [];

  const teacherIds = [...new Set(classSubjects.map((c) => c.teacherId).filter(Boolean).map(String))];
  const teachers = teacherIds.length ? await User.find({ schoolId, _id: { $in: teacherIds } }).select('name').lean() : [];
  const teacherName = new Map(teachers.map((t) => [String(t._id), t.name]));
  const subjectName = new Map(subjects.map((s) => [String(s._id), s.name]));

  // class average per assessment (percent), and each student's own scores
  const pct = new Map(); const scoresByStudent = new Map();
  const maxOf = new Map(assessments.map((a) => [String(a._id), a.max]));
  for (const s of scores) {
    const aid = String(s.assessmentId); const sid = String(s.studentId);
    (pct.get(aid) || pct.set(aid, []).get(aid)).push(percent(s.score, maxOf.get(aid)));
    (scoresByStudent.get(sid) || scoresByStudent.set(sid, {}).get(sid))[aid] = s.score;
  }
  const classAvg = (aid) => { const v = pct.get(aid) || []; return v.length >= MIN_FOR_AVERAGE ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null; };

  const subjectsByClass = new Map();
  for (const cs of classSubjects) {
    const cid = String(cs.classId);
    const canEdit = viewer.role === 'admin' || (viewer.role === 'teacher' && !!cs.teacherId && String(cs.teacherId) === viewer.id);
    const item = {
      id: String(cs.subjectId), name: subjectName.get(String(cs.subjectId)) || 'Subject', classSubjectId: String(cs._id),
      teacher: cs.teacherId ? teacherName.get(String(cs.teacherId)) || null : null, canEdit,
      assessments: assessments.filter((a) => String(a.classId) === cid && String(a.subjectId) === String(cs.subjectId))
        .map((a) => ({ id: String(a._id), name: a.name, max: a.max, weight: a.weight, classAvg: classAvg(String(a._id)) })),
    };
    (subjectsByClass.get(cid) || subjectsByClass.set(cid, []).get(cid)).push(item);
  }
  for (const list of subjectsByClass.values()) list.sort((a, b) => a.name.localeCompare(b.name));
  return { subjectsByClass, scoresByStudent };
}
