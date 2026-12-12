// The PLATFORM OWNER's console (you). Only users with role "superadmin" may call these.
import { Router } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { AuditLog, Invite, School, User } from '../models/index.js';
import { requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { HttpError, notFound } from '../utils/errors.js';
import { PLANS, limitsFor, planNames } from '../config/plans.js';
import { currentCounts } from '../services/limits.js';
import { getUsage } from '../services/usage.js';
import { lockReason } from '../middleware/auth.js';
import { encryptSecret } from '../utils/crypto.js';

const router = Router();
router.use(requireRole('superadmin'));

const schoolShape = async (s) => {
  const admin = await User.findOne({ schoolId: s._id, role: 'admin' }).sort({ createdAt: 1 }).select('name email').lean();
  return {
    id: String(s._id), name: s.name, plan: s.plan, status: s.status, locked: lockReason(s), trialEndsAt: s.trialEndsAt, limits: s.limits, createdAt: s.createdAt,
    admin: admin ? { name: admin.name, email: admin.email } : null, counts: await currentCounts(s._id), usage: await getUsage(s._id, s.timezone),
    chat: { configured: !!(s.chat?.accountId && s.chat?.websiteToken && s.chat?.hmacToken), accountId: s.chat?.accountId || '', hasBotToken: !!s.chat?.botToken, baseUrl: s.chat?.baseUrl || '', publicUrl: s.chat?.publicUrl || '' }, // secrets are never sent back
  };
};

router.get('/plans', (_req, res) => res.json(PLANS));

router.get('/schools', async (_req, res) => {
  const schools = await School.find({}).sort({ createdAt: -1 }).limit(500).lean();
  res.json(await Promise.all(schools.map(schoolShape)));
});

// Change a school's plan / status / limits, or extend its trial.
router.patch('/schools/:id', validate(z.object({
  status: z.enum(['trial', 'active', 'suspended']).optional(),
  plan: z.enum(planNames).optional(),
  limits: z.record(z.string(), z.number().int().min(0)).optional(),
  extendTrialDays: z.number().int().min(1).max(365).optional(),
})), async (req, res) => {
  const school = await School.findById(req.params.id);
  if (!school) throw notFound('School');
  const { status, plan, limits, extendTrialDays } = req.body;
  const notes = [];
  if (plan && plan !== school.plan) { school.plan = plan; school.limits = limitsFor(plan); notes.push(`plan → ${plan}`); }
  if (limits) { school.limits = { ...school.limits, ...limits }; school.markModified('limits'); notes.push('limits edited'); }
  if (extendTrialDays) {
    const base = school.trialEndsAt && school.trialEndsAt > new Date() ? school.trialEndsAt : new Date();
    school.trialEndsAt = new Date(base.getTime() + extendTrialDays * 86400000);
    if (school.status === 'suspended') school.status = 'trial'; else if (school.status !== 'active') school.status = 'trial';
    notes.push(`trial +${extendTrialDays} days`);
  }
  if (status && status !== school.status) { school.status = status; notes.push(`status → ${status}`); }
  school.dataVersion += 1; // make every open app of this school refresh (and see the lock) immediately
  await school.save();
  if (notes.length) await AuditLog.create({ schoolId: school._id, userId: req.user.id, userLabel: 'ParentDesk (Platform)', action: 'Account updated', target: notes.join(', ') });
  res.json(await schoolShape(school.toObject()));
});

// Connect a school to its Chatwoot workspace. Tokens are WRITE-ONLY: they are saved but never shown again.
router.patch('/schools/:id/chat', validate(z.object({
  accountId: z.string().trim().max(20).optional(), websiteToken: z.string().trim().max(200).optional(), hmacToken: z.string().trim().max(200).optional(),
  botToken: z.string().trim().max(200).optional(), baseUrl: z.string().trim().max(200).optional(), publicUrl: z.string().trim().max(200).optional(),
})), async (req, res) => {
  const school = await School.findById(req.params.id);
  if (!school) throw notFound('School');
  const next = { ...(school.chat || {}) };
  for (const [k, v] of Object.entries(req.body)) {
    if (v === '') delete next[k];
    else if (v !== undefined) next[k] = ['hmacToken', 'botToken'].includes(k) ? encryptSecret(v) : v;
  } // empty string clears a field
  school.chat = next; school.markModified('chat'); school.dataVersion += 1;
  await school.save();
  await AuditLog.create({ schoolId: school._id, userId: req.user.id, userLabel: 'ParentDesk (Platform)', action: 'Chat settings updated', target: Object.keys(req.body).join(', ') });
  res.json(await schoolShape(school.toObject()));
});

// ── Invite codes ──
const newCode = () => { const c = crypto.randomBytes(6).toString('hex').toUpperCase().replace(/[01OI]/g, 'X'); return `PD-${c.slice(0, 4)}-${c.slice(4, 8)}`; };

router.get('/invites', async (_req, res) => {
  const invites = await Invite.find({}).sort({ createdAt: -1 }).limit(200).lean();
  res.json(invites.map((i) => ({ code: i.code, plan: i.plan, trialDays: i.trialDays, note: i.note, expiresAt: i.expiresAt, used: !!i.usedBySchoolId, usedAt: i.usedAt, createdAt: i.createdAt })));
});

router.post('/invites', validate(z.object({
  plan: z.enum(planNames).default('trial'),
  trialDays: z.number().int().min(0).max(365).default(14),
  expiresInDays: z.number().int().min(1).max(365).optional(),
  note: z.string().trim().max(120).optional(),
})), async (req, res) => {
  const { plan, trialDays, expiresInDays, note } = req.body;
  const invite = await Invite.create({ code: newCode(), plan, trialDays, note: note || '', expiresAt: expiresInDays ? new Date(Date.now() + expiresInDays * 86400000) : null });
  res.status(201).json({ code: invite.code, plan, trialDays, note: invite.note, expiresAt: invite.expiresAt, used: false });
});

router.delete('/invites/:code', async (req, res) => {
  const invite = await Invite.findOne({ code: req.params.code.toUpperCase() });
  if (!invite) throw notFound('Invite');
  if (invite.usedBySchoolId) throw new HttpError(409, 'That invite was already used and cannot be deleted.');
  await invite.deleteOne();
  res.json({ ok: true });
});

export default router;
