import { School } from '../models/index.js';

// After ANY successful change (POST/PUT/PATCH/DELETE) in a school, bump that school's dataVersion.
// The React app polls the tiny GET /api/version and only reloads everything when the number changed.
// (This replaces "reload everything every 20 seconds" and keeps the server calm with many schools.)
export function trackChanges(req, res, next) {
  if (req.method !== 'GET' && req.user?.schoolId) {
    res.on('finish', () => {
      if (res.statusCode < 400) School.updateOne({ _id: req.user.schoolId }, { $inc: { dataVersion: 1 } }).catch((e) => console.error('version bump failed', e.message));
    });
  }
  next();
}
