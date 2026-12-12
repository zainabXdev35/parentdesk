// Monthly usage counters for things that cost us money per use (AI replies, WhatsApp messages).
// The AI and messaging phases call consume() before every reply / message; if the school is over its
// cap, consume() refuses and the caller falls back (e.g. "a human will reply").
import { School, Usage } from '../models/index.js';
import { LIMIT_LABELS } from '../config/plans.js';
import { HttpError } from '../utils/errors.js';
import { todayISO } from '../utils/dates.js';

const monthKey = () => todayISO().slice(0, 7);

export async function getUsage(schoolId) {
  const u = await Usage.findOne({ schoolId, month: monthKey() }).lean();
  return { month: monthKey(), aiReplies: u?.aiReplies || 0, whatsapp: u?.whatsapp || 0 };
}

export async function consume(schoolId, key, n = 1) {
  const school = await School.findById(schoolId).select('limits plan').lean();
  const max = school?.limits?.[key];
  const used = (await getUsage(schoolId))[key];
  if (max != null && used + n > max) {
    throw new HttpError(429, `This school has used all ${max} ${LIMIT_LABELS[key]} included in the ${school.plan} plan.`, { code: 'QUOTA_REACHED', limit: key, max, used });
  }
  await Usage.updateOne({ schoolId, month: monthKey() }, { $inc: { [key]: n } }, { upsert: true });
  return { used: used + n, max: max ?? null };
}
