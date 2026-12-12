import { Router } from 'express';
import { z } from 'zod';
import { User } from '../models/index.js';
import { requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { HttpError } from '../utils/errors.js';
import { hashPassword, tempPassword } from '../utils/passwords.js';
import { logAudit } from '../services/helpers.js';
import { assertWithinLimit } from '../services/limits.js';

const router = Router();
router.use(requireRole('admin'));

const shape = (u) => ({ id: String(u._id), name: u.name, email: u.email, role: u.role, phone: u.phone, active: u.active });

// List staff (admin only). Optional ?role=teacher
router.get('/', async (req, res) => {
  const filter = { schoolId: req.user.schoolId, role: { $in: ['admin', 'teacher'] } };
  if (['admin', 'teacher'].includes(req.query.role)) filter.role = req.query.role;
  res.json((await User.find(filter).sort({ name: 1 }).lean()).map(shape));
});

// Create a teacher (or another admin). Parents are created automatically when you add/import students.
router.post('/', validate(z.object({
  name: z.string().trim().min(2).max(60),
  email: z.string().trim().toLowerCase().email(),
  phone: z.string().trim().max(30).optional(),
  role: z.enum(['teacher', 'admin']).default('teacher'),
})), async (req, res) => {
  if (await User.exists({ email: req.body.email })) throw new HttpError(409, 'An account with this email already exists.');
  if (req.body.role === 'teacher') await assertWithinLimit(req.user.schoolId, 'teachers');
  const plain = tempPassword();
  const user = await User.create({ ...req.body, schoolId: req.user.schoolId, passwordHash: await hashPassword(plain), mustChangePassword: true });
  await logAudit(req.user, `Created ${user.role} account`, user.name);
  // The one-time password is shown ONCE here. (Day 3: we also email it with Brevo.)
  res.status(201).json({ user: shape(user), tempPassword: plain });
});

export default router;
