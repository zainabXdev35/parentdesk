import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { School, User } from '../models/index.js';
import { HttpError } from '../utils/errors.js';

export const signToken = (user) =>
  jwt.sign({ sub: String(user._id), role: user.role, ...(user.schoolId ? { schoolId: String(user.schoolId) } : {}) }, env.jwtSecret, { expiresIn: env.jwtExpiresIn });

// Why a school is blocked (or null if it is fine)
export const lockReason = (school) => {
  if (school.status === 'suspended') return 'suspended';
  if (school.status === 'trial' && school.trialEndsAt && new Date(school.trialEndsAt) < new Date()) return 'trial_expired';
  return null;
};
export const LOCK_MESSAGES = {
  suspended: 'This school’s account is suspended. Please contact ParentDesk.',
  trial_expired: 'Your free trial has ended. Please contact ParentDesk to continue.',
};

// Checkpoint #1: "Are you logged in?" Reads the token from the "Authorization: Bearer <token>" header.
export async function requireAuth(req, _res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) throw new HttpError(401, 'Please log in first.');

  let payload;
  try { payload = jwt.verify(token, env.jwtSecret); }
  catch { throw new HttpError(401, 'Your session has expired. Please log in again.'); }

  // Re-check the user still exists and is active (so a disabled account is locked out at once).
  const user = await User.findOne({ _id: payload.sub, active: true }).lean();
  if (!user || String(user.schoolId || '') !== String(payload.schoolId || '')) throw new HttpError(401, 'This account is no longer active.');

  // From here on, req.user.schoolId is the ONLY school any query may use (null for the platform owner).
  req.user = { id: String(user._id), role: user.role, schoolId: user.schoolId ? String(user.schoolId) : null, name: user.name, email: user.email };

  if (user.role !== 'superadmin') {
    const school = await School.findById(user.schoolId).select('name plan status timezone limits trialEndsAt dataVersion chat').lean();
    if (!school) throw new HttpError(401, 'This school no longer exists.');
    req.school = school;
    req.lock = lockReason(school);
  }
  next();
}

// Checkpoint #2: "Is the school's account in good standing?" (suspended / trial over → blocked)
export function requireActiveSchool(req, _res, next) {
  if (req.lock) throw new HttpError(403, LOCK_MESSAGES[req.lock], { code: 'SCHOOL_LOCKED', reason: req.lock });
  next();
}

// Checkpoint #3: "Is your role allowed here?"  e.g. router.post('/', requireRole('admin'), ...)
export const requireRole = (...roles) => (req, _res, next) =>
  roles.includes(req.user.role) ? next() : next(new HttpError(403, 'You do not have permission to do that.'));
