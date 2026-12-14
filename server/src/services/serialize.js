// Turns database records into the exact shapes the React app already understands.
import { isoToLabel, shortDate, stampLabel, todayISO } from '../utils/dates.js';

const BG = ['bg-teal-500', 'bg-sky-500', 'bg-indigo-500', 'bg-emerald-500', 'bg-cyan-600', 'bg-indigo-400'];
export const initialsOf = (name) => name.split(' ').filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
export const avatarFor = (name) => BG[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % BG.length];

// Fee status is DERIVED: paid → "paid"; unpaid and past due → "overdue"; otherwise "pending".
export const feeStatus = (fee, today = todayISO()) => (fee.paidAt ? 'paid' : fee.dueDate < today ? 'overdue' : 'pending');

export const serializeFee = (f, today) => ({
  id: f.invoiceNo, dbId: String(f._id), studentId: String(f.studentId), term: f.term, amount: f.amount,
  due: isoToLabel(f.dueDate), status: feeStatus(f, today),
  ...(f.paidAt ? { paidOn: shortDate(f.paidAt) } : {}),
});

export const serializeTicket = (t) => ({
  id: `T-${t.number}`, dbId: String(t._id), studentId: t.studentId ? String(t.studentId) : null,
  parent: t.parentName || '', child: t.childName || '', channel: t.channel, date: stampLabel(t.createdAt),
  status: t.status, question: t.question, note: t.note, ...(t.reply ? { reply: t.reply } : {}),
});

export const serializeNotification = (n, userId) => ({
  id: String(n._id), type: n.type, channel: n.channel, date: shortDate(n.createdAt), title: n.title, body: n.body,
  studentId: n.studentId ? String(n.studentId) : null, unread: !(n.readBy || []).some((r) => String(r) === userId),
});

export const serializeAudit = (a) => ({ id: String(a._id), time: stampLabel(a.createdAt), user: a.userLabel || 'System', action: a.action, target: a.target || '' });

export const shapeDoc = (d) => ({
  id: String(d._id), title: d.title, filename: d.filename, size: d.size, audience: d.audience, status: d.status, error: d.error,
  pages: d.pages, chunks: d.chunkCount, indexed: !!d.indexed, indexing: !!d.indexing, indexError: d.indexError || '',
  hasFile: !!d.cloudinaryPublicId, createdAt: d.createdAt,
});
