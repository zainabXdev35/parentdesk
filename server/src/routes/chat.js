import { Router } from 'express';
import { z } from 'zod';
import { Document, School, User } from '../models/index.js';
import { env } from '../config/env.js';
import { requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { HttpError } from '../utils/errors.js';
import { providerInfo } from '../ai/index.js';
import { answerQuestion } from '../ai/answer.js';
import { makeIdentifier, widgetHash } from '../services/chatIdentity.js';
import { learnFromConversation } from '../services/chatLearning.js';
import { isChatConfigured } from '../services/chatwoot.js';
import { getUsage } from '../services/usage.js';
import { decryptSecret } from '../utils/crypto.js';

const router = Router();
const publicBase = (c) => (c?.publicUrl || env.chatwootPublicUrl || '').replace(/\/$/, '');

// What the browser needs to open the Chatwoot widget for THIS logged-in person (signed so the bot knows who it is).
router.get('/config', requireRole('parent', 'teacher', 'admin'), async (req, res) => {
  const school = await School.findById(req.user.schoolId).select('chat').lean();
  const c = school?.chat || {}; const baseUrl = publicBase(c);
  if (!(c.websiteToken && c.hmacToken && baseUrl)) return res.json({ enabled: false });
  const identifier = makeIdentifier(req.user.id);
  res.json({ enabled: true, baseUrl, websiteToken: c.websiteToken, identifier, identifierHash: widgetHash(identifier, decryptSecret(c.hmacToken)), user: { name: req.user.name, email: req.user.email } });
});

// ── Admin tools: see what is connected, and test the assistant WITHOUT Chatwoot ──
router.get('/status', requireRole('admin'), async (req, res) => {
  const schoolId = req.user.schoolId;
  const [school, docs, parents, usage] = await Promise.all([
    School.findById(schoolId).select('chat limits timezone').lean(),
    Document.find({ schoolId, status: 'ready' }).select('indexed indexing indexError').lean(),
    User.find({ schoolId, role: 'parent', active: true }).sort({ name: 1 }).limit(50).select('name').lean(),
    getUsage(schoolId, req.school?.timezone),
  ]);
  const c = school?.chat || {};
  let ai; try { ai = await providerInfo(); } catch (e) { ai = { provider: env.llmProvider, error: e.message }; }
  res.json({
    ai,
    chat: { baseUrl: publicBase(c), accountId: c.accountId || '', widgetReady: !!(c.websiteToken && c.hmacToken && publicBase(c)), botReady: isChatConfigured(school || {}), webhookTokenSet: !!env.chatwootWebhookToken },
    documents: { ready: docs.length, searchable: docs.filter((d) => d.indexed).length, indexing: docs.filter((d) => d.indexing).length, errors: docs.filter((d) => d.indexError).length },
    usage: { aiReplies: usage.aiReplies, limit: school?.limits?.aiReplies ?? null },
    parents: parents.map((p) => ({ id: String(p._id), name: p.name })),
  });
});

router.post('/test', requireRole('admin'), validate(z.object({
  question: z.string().trim().min(1).max(1000), as: z.enum(['visitor', 'parent', 'teacher', 'admin']).default('visitor'), parentId: z.string().optional(),
})), async (req, res) => {
  const school = await School.findById(req.user.schoolId).lean();
  let identity = { verified: false, role: 'visitor', userId: null, name: '' };
  if (req.body.as === 'parent') {
    const p = await User.findOne({ ...(req.body.parentId ? { _id: req.body.parentId } : {}), schoolId: school._id, role: 'parent', active: true }).lean();
    if (!p) throw new HttpError(400, 'Choose a parent from your school to test as.');
    identity = { verified: true, role: 'parent', userId: String(p._id), name: p.name };
  } else if (req.body.as !== 'visitor') identity = { verified: true, role: req.body.as, userId: req.user.id, name: req.user.name };
  const result = await answerQuestion({ school, identity, question: req.body.question });
  res.json({ ...result, asRole: identity.role });
});

router.post('/conversations/:id/learn', requireRole('admin'), validate(z.object({
  itemId: z.string().optional(),
  question: z.string().trim().min(1).max(600).optional(),
  answer: z.string().trim().min(1).max(1500).optional(),
})), async (req, res) => {
  res.json(await learnFromConversation({
    schoolId: req.user.schoolId,
    conversationId: req.params.id,
    itemId: req.body.itemId || null,
    question: req.body.question,
    answer: req.body.answer,
    user: req.user,
  }));
});

export default router;
