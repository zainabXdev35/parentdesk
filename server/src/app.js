import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { env } from './config/env.js';
import { requireActiveSchool, requireAuth } from './middleware/auth.js';
import { trackChanges } from './middleware/changes.js';
import { errorHandler, notFoundHandler } from './middleware/error.js';
import authRoutes from './routes/auth.js';
import userRoutes from './routes/users.js';
import classRoutes from './routes/classes.js';
import studentRoutes from './routes/students.js';
import attendanceRoutes from './routes/attendance.js';
import feeRoutes from './routes/fees.js';
import curriculumRoutes from './routes/curriculum.js';
import documentRoutes from './routes/documents.js';
import platformRoutes from './routes/platform.js';
import commentRoutes from './routes/comments.js';
import ticketRoutes from './routes/tickets.js';
import notificationRoutes from './routes/notifications.js';
import parentRoutes from './routes/parent.js';
import { auditRouter, bootstrapRouter } from './routes/misc.js';
import chatRoutes from './routes/chat.js';
import webhookRoutes from './routes/webhooks.js';
import automationRoutes from './routes/automation.js';
import reminderRoutes from './routes/reminders.js';

export function createApp() {
  const app = express();
  if (env.isProd) app.set('trust proxy', 1); // behind Railway's proxy, so rate limits see real visitor IPs

  app.use(helmet());                                              // safe default security headers
  app.use(cors({ origin: env.clientUrls }));                      // only YOUR frontend may call this API
  // read JSON bodies (max 1 MB). We keep the exact raw bytes too: webhook signatures are computed over them.
  app.use(express.json({ limit: '1mb', verify: (req, _res, buf) => { req.rawBody = buf; } }));
  app.use(rateLimit({ windowMs: 60_000, limit: 300, standardHeaders: 'draft-7', legacyHeaders: false }));

  app.get('/api/health', (_req, res) => res.json({ status: 'ok', time: new Date().toISOString() }));

  // Brute-force protection: few login/register attempts per IP
  const authLimiter = rateLimit({ windowMs: 15 * 60_000, limit: env.authRateMax, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Too many attempts. Please wait a few minutes and try again.' } });
  app.use('/api/auth/login', authLimiter);
  app.use('/api/auth/register-school', authLimiter);
  app.use('/api/auth', authRoutes);

  // Chatwoot & n8n call these without a browser JWT; each verifies its own webhook token/secret.
  app.use('/api/webhooks', webhookRoutes);
  app.use('/api/automation', automationRoutes);

  // Everything below needs a valid login token
  app.use('/api', requireAuth);

  // Cheap "has anything changed?" check. The React app polls this instead of reloading everything.
  app.get('/api/version', (req, res) => res.json({ version: req.school?.dataVersion ?? 0, locked: req.lock || null }));
  app.use('/api/bootstrap', bootstrapRouter);                     // handles locked schools itself (shows the lock screen)
  app.use('/api/platform', platformRoutes);                       // platform owner only

  // Everything below also needs the school's account to be in good standing, and counts as a "change"
  app.use('/api', requireActiveSchool, trackChanges);
  app.use('/api/users', userRoutes);
  app.use('/api/classes', classRoutes);
  app.use('/api/students', studentRoutes);
  app.use('/api/attendance', attendanceRoutes);
  app.use('/api/fees', feeRoutes);
  app.use('/api/reminders', reminderRoutes);
  app.use('/api', curriculumRoutes);                              // /subjects /class-subjects /assessments /scores /curriculum
  app.use('/api/documents', documentRoutes);
  app.use('/api/chat', chatRoutes);
  app.use('/api/comments', commentRoutes);
  app.use('/api/tickets', ticketRoutes);
  app.use('/api/notifications', notificationRoutes);
  app.use('/api/parent', parentRoutes);
  app.use('/api/audit', auditRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
