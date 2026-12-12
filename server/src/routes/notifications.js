import { Router } from 'express';
import { Notification } from '../models/index.js';
import { requireRole } from '../middleware/auth.js';
import { childIdsOfParent } from '../services/access.js';

const router = Router();

// "Mark all as read" for the logged-in parent.
router.patch('/read', requireRole('parent'), async (req, res) => {
  const ids = await childIdsOfParent(req.user);
  await Notification.updateMany(
    { schoolId: req.user.schoolId, $or: [{ studentId: { $in: ids } }, { studentId: null }] },
    { $addToSet: { readBy: req.user.id } },
  );
  res.json({ ok: true });
});

export default router;
