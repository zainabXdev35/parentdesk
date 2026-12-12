import { Router } from 'express';
import { AuditLog } from '../models/index.js';
import { requireRole } from '../middleware/auth.js';
import { buildBootstrap } from '../services/bootstrap.js';
import { LOCK_MESSAGES } from '../middleware/auth.js';
import { serializeAudit } from '../services/serialize.js';

// GET /api/bootstrap → everything the logged-in user's screens need (the React app calls this after login).
export const bootstrapRouter = Router();
bootstrapRouter.get('/', async (req, res) => res.json(await buildBootstrap(req.user, req.school, req.lock, LOCK_MESSAGES[req.lock])));

export const auditRouter = Router();
auditRouter.get('/', requireRole('admin'), async (req, res) => {
  const rows = await AuditLog.find({ schoolId: req.user.schoolId }).sort({ createdAt: -1 }).limit(200).lean();
  res.json(rows.map(serializeAudit));
});
