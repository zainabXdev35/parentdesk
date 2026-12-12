import { AuditLog, Notification } from '../models/index.js';

const cap = (s) => s[0].toUpperCase() + s.slice(1);

// Writes one line to the audit log: who did what, to what.
export const logAudit = (user, action, target = '') =>
  AuditLog.create({ schoolId: user.schoolId, userId: user.id, userLabel: `${user.name} (${cap(user.role)})`, action, target });

// Creates an in-app notification about a student. Every parent linked to that student sees it.
// AUTOMATION PHASE: this is where we will ALSO call n8n to send WhatsApp / email.
export const notifyAbout = (schoolId, studentId, { type, title, body, channel = 'In-app' }) =>
  Notification.create({ schoolId, studentId, type, title, body, channel });
