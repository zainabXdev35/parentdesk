import { Router } from 'express';
import { z } from 'zod';
import crypto from 'node:crypto';
import { Invite, School, User } from '../models/index.js';
import { env } from '../config/env.js';
import { limitsFor } from '../config/plans.js';
import { requireAuth, signToken } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { HttpError } from '../utils/errors.js';
import { hashPassword, verifyPassword } from '../utils/passwords.js';

const router = Router();
const email = z.string().trim().toLowerCase().email('Enter a valid email address');
const DUMMY_HASH = '$2a$10$CwTycUXWue0Thq9StjUM0uJ8.QZ2Yl1m8lK0r3N5lq1n0o3h4eN6G'; // keeps login timing equal for unknown emails

const publicUser = (u, schoolName) => ({ id: String(u._id), name: u.name, email: u.email, role: u.role, school: schoolName, schoolId: u.schoolId ? String(u.schoolId) : null, mustChangePassword: !!u.mustChangePassword });

const slugify = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) + '-' + crypto.randomBytes(3).toString('hex');

// Public: tells the sign-up page whether an invite code is needed.
router.get('/config', (_req, res) => res.json({ registrationMode: env.registrationMode }));

// ── A NEW SCHOOL SIGNS UP: creates the school and its first admin ──
// In "invite" mode a valid, unused invite code from the platform owner is required.
router.post('/register-school', validate(z.object({
  schoolName: z.string().trim().min(2).max(80),
  adminName: z.string().trim().min(2).max(60),
  email,
  password: z.string().min(8, 'Password must be at least 8 characters').max(100),
  inviteCode: z.string().trim().max(40).optional(),
})), async (req, res) => {
  const { schoolName, adminName, email: address, password, inviteCode } = req.body;
  if (await User.exists({ email: address })) throw new HttpError(409, 'An account with this email already exists.');

  let plan = 'trial'; let trialDays = env.trialDays; let invite = null;
  if (env.registrationMode === 'invite') {
    if (!inviteCode) throw new HttpError(403, 'Registration is by invitation. Enter the invite code you received from ParentDesk.');
    invite = await Invite.findOne({ code: inviteCode.toUpperCase() });
    if (!invite || invite.usedBySchoolId || (invite.expiresAt && invite.expiresAt < new Date())) throw new HttpError(403, 'That invite code is not valid, has expired, or was already used.');
    plan = invite.plan; trialDays = invite.trialDays;
  }

  const school = await School.create({
    name: schoolName, slug: slugify(schoolName), plan, limits: limitsFor(plan),
    status: trialDays > 0 ? 'trial' : 'active',
    trialEndsAt: trialDays > 0 ? new Date(Date.now() + trialDays * 86400000) : null,
  });
  if (invite) {
    // claim the code atomically so two schools can never use the same one
    const claimed = await Invite.updateOne({ _id: invite._id, usedBySchoolId: null }, { $set: { usedBySchoolId: school._id, usedAt: new Date() } });
    if (claimed.modifiedCount !== 1) { await school.deleteOne(); throw new HttpError(403, 'That invite code was just used by someone else.'); }
  }
  const admin = await User.create({ schoolId: school._id, name: adminName, email: address, role: 'admin', passwordHash: await hashPassword(password) });
  res.status(201).json({ token: signToken(admin), user: publicUser(admin, school.name) });
});

// ── LOG IN (admin, teacher or parent: the server knows the role from the account) ──
router.post('/login', validate(z.object({ email, password: z.string().min(1) })), async (req, res) => {
  const user = await User.findOne({ email: req.body.email, active: true });
  const ok = await verifyPassword(req.body.password, user?.passwordHash || DUMMY_HASH);
  if (!user || !ok) throw new HttpError(401, 'Incorrect email or password.'); // same message for both: never reveal which part was wrong
  const school = user.schoolId ? await School.findById(user.schoolId).lean() : null;
  res.json({ token: signToken(user), user: publicUser(user, school?.name || 'ParentDesk Platform') });
});

router.get('/me', requireAuth, async (req, res) => {
  const [user, school] = await Promise.all([User.findById(req.user.id), req.user.schoolId ? School.findById(req.user.schoolId).lean() : null]);
  res.json({ user: publicUser(user, school?.name || 'ParentDesk Platform') });
});

// Everyone can change their own password (needed because admin-created accounts start with a temporary one).
router.post('/change-password', requireAuth, validate(z.object({ currentPassword: z.string().min(1), newPassword: z.string().min(8).max(100) })), async (req, res) => {
  const user = await User.findById(req.user.id);
  if (!(await verifyPassword(req.body.currentPassword, user.passwordHash))) throw new HttpError(400, 'Current password is incorrect.');
  user.passwordHash = await hashPassword(req.body.newPassword);
  user.mustChangePassword = false;
  await user.save();
  res.json({ ok: true });
});

export default router;
