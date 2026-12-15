import { Class, ParentLink, Reminder, Student, User } from '../models/index.js';
import { HttpError } from '../utils/errors.js';
import { hashPassword, tempPassword } from '../utils/passwords.js';
import { assertWithinLimit } from './limits.js';

// "8-A", "class 8-a", "Class  8-A" → "Class 8-A"
export function normalizeClassName(raw) {
  const t = String(raw).trim().replace(/\s+/g, ' ');
  if (/^class\s/i.test(t)) return 'Class ' + t.slice(6);
  return /^\d/.test(t) ? `Class ${t}` : t;
}

// Finds the class by name, or creates it (so importing a CSV works on a brand-new school).
export async function findOrCreateClass(schoolId, rawName) {
  const name = normalizeClassName(rawName);
  const nameKey = name.toLowerCase();
  const existing = await Class.findOne({ schoolId, nameKey });
  if (existing) return existing;
  return Class.create({ schoolId, name, nameKey });
}

// Finds the parent account by email, or creates one with a one-time password.
export async function findOrCreateParent(schoolId, { name, email, phone }) {
  const address = email.toLowerCase();
  const existing = await User.findOne({ email: address });
  if (existing) {
    if (String(existing.schoolId) !== String(schoolId) || existing.role !== 'parent') {
      throw new HttpError(409, `${address} is already used by another account.`);
    }
    return { user: existing, tempPassword: null };
  }
  const plain = tempPassword();
  const user = await User.create({
    schoolId, name: name || address, email: address, phone: phone || '', role: 'parent',
    passwordHash: await hashPassword(plain), mustChangePassword: true,
  });
  return { user, tempPassword: plain };
}

// Creates one student (+ links/creates the parent account when an email is given).
// Returns { student, credentials } where credentials is set only if a NEW parent account was made.
export async function createStudent(schoolId, { name, className, parentName = '', parentPhone = '', parentEmail = '' }) {
  await assertWithinLimit(schoolId, 'students'); // plan limit: refused with a clear message when the school is full
  const cls = await findOrCreateClass(schoolId, className);
  const last = await Student.findOne({ schoolId, classId: cls._id }).sort({ roll: -1 }).lean();
  const student = await Student.create({ schoolId, classId: cls._id, name, roll: (last?.roll || 0) + 1, parentName, parentPhone });

  let credentials = null;
  if (parentEmail) {
    const { user, tempPassword: plain } = await findOrCreateParent(schoolId, { name: parentName, email: parentEmail, phone: parentPhone });
    await ParentLink.updateOne({ parentId: user._id, studentId: student._id }, { $set: { schoolId } }, { upsert: true });
    if (plain) credentials = { name: user.name, email: user.email, tempPassword: plain };
  }
  return { student, credentials, className: cls.name };
}

/** Keeps linked parent login accounts and unsent pending reminders in sync when a student is edited. */
export async function syncStudentContact({ schoolId, studentId, name, parentName, parentPhone }) {
  const userPatch = {};
  if (parentPhone !== undefined) userPatch.phone = parentPhone;
  if (parentName !== undefined && parentName.trim()) userPatch.name = parentName;

  const reminderPatch = {};
  if (name !== undefined) reminderPatch.studentName = name;
  if (parentName !== undefined) reminderPatch.parentName = parentName;
  if (parentPhone !== undefined) reminderPatch.parentPhone = parentPhone;

  const tasks = [];
  if (Object.keys(userPatch).length) {
    const links = await ParentLink.find({ schoolId, studentId }).select('parentId').lean();
    const parentIds = links.map((l) => l.parentId);
    if (parentIds.length) {
      tasks.push(User.updateMany({ _id: { $in: parentIds }, schoolId, role: 'parent' }, { $set: userPatch }));
    }
  }
  if (Object.keys(reminderPatch).length) {
    tasks.push(Reminder.updateMany({ schoolId, studentId, status: 'pending' }, { $set: reminderPatch }));
  }
  if (tasks.length) await Promise.all(tasks);
}
