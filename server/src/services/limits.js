// Plan limits that are checked at the moment someone tries to ADD something.
import { Document, School, Student, User } from '../models/index.js';
import { LIMIT_LABELS } from '../config/plans.js';
import { HttpError } from '../utils/errors.js';

const COUNTERS = {
  students: (schoolId) => Student.countDocuments({ schoolId }),
  teachers: (schoolId) => User.countDocuments({ schoolId, role: 'teacher', active: true }),
  documents: (schoolId) => Document.countDocuments({ schoolId }),
};

export const currentCounts = async (schoolId) => ({
  students: await COUNTERS.students(schoolId), teachers: await COUNTERS.teachers(schoolId), documents: await COUNTERS.documents(schoolId),
});

// Throws a clear 403 if adding `adding` more would go over the school's plan.
export async function assertWithinLimit(schoolId, key, adding = 1) {
  const school = await School.findById(schoolId).select('plan limits').lean();
  const max = school?.limits?.[key];
  if (max == null) return;
  const current = await COUNTERS[key](schoolId);
  if (current + adding > max) {
    throw new HttpError(403, `Your ${school.plan} plan allows up to ${max} ${LIMIT_LABELS[key]}. Ask ParentDesk to upgrade your plan.`, { code: 'LIMIT_REACHED', limit: key, max, current });
  }
}
