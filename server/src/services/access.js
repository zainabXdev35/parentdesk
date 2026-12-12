// "Who is allowed to touch what?" lives here, in one place.
import { Class, ParentLink, Student } from '../models/index.js';
import { HttpError, notFound } from '../utils/errors.js';

// Admins may use any class in their school; teachers only the classes assigned to them.
export async function assertTeacherOfClass(user, classId) {
  const cls = await Class.findOne({ _id: classId, schoolId: user.schoolId }).lean();
  if (!cls) throw notFound('Class');
  if (user.role === 'admin') return cls;
  if (user.role === 'teacher' && cls.teacherIds.some((t) => String(t) === user.id)) return cls;
  throw new HttpError(403, 'This class is not assigned to you.');
}

// Same idea for one student (looks up their class first).
export async function assertTeacherOfStudent(user, studentId) {
  const student = await Student.findOne({ _id: studentId, schoolId: user.schoolId }).lean();
  if (!student) throw notFound('Student');
  await assertTeacherOfClass(user, student.classId);
  return student;
}

// A parent may only see children linked to their own account.
export async function assertParentOfStudent(user, studentId) {
  const link = await ParentLink.findOne({ schoolId: user.schoolId, parentId: user.id, studentId }).lean();
  if (!link) throw new HttpError(403, 'This child is not linked to your account.');
  const student = await Student.findOne({ _id: studentId, schoolId: user.schoolId }).lean();
  if (!student) throw notFound('Student');
  return student;
}

export const childIdsOfParent = async (user) =>
  (await ParentLink.find({ schoolId: user.schoolId, parentId: user.id }).lean()).map((l) => l.studentId);
