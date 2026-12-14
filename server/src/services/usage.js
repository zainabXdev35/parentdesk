// Monthly usage counters for things that cost us money per use (AI replies, WhatsApp messages).
// The AI and messaging phases call consume() before every reply / message; if the school is over its
// cap, consume() refuses and the caller falls back (e.g. "a human will reply").
import { School, Usage } from '../models/index.js';
import { LIMIT_LABELS } from '../config/plans.js';
import { HttpError } from '../utils/errors.js';
import { todayISO } from '../utils/dates.js';

const monthKey = (tz) => todayISO(new Date(), tz).slice(0, 7);

export async function getUsage(schoolId, tz) {
  const month = monthKey(tz);
  const u = await Usage.findOne({ schoolId, month }).lean();
  return { month, aiReplies: u?.aiReplies || 0, whatsapp: u?.whatsapp || 0 };
}

export async function consume(schoolId, key, n = 1) {
  const school = await School.findById(schoolId).select('limits plan timezone').lean();
  const month = monthKey(school?.timezone);
  const max = school?.limits?.[key];
  await Usage.updateOne({ schoolId, month }, { $setOnInsert: { aiReplies: 0, whatsapp: 0 } }, { upsert: true });

  const filter = max != null ? { schoolId, month, [key]: { $lte: max - n } } : { schoolId, month };
  const updated = await Usage.findOneAndUpdate(filter, { $inc: { [key]: n } }, { returnDocument: 'after' }).lean();
  if (!updated) {
    const used = (await getUsage(schoolId, school?.timezone))[key];
    throw new HttpError(429, `This school has used all ${max} ${LIMIT_LABELS[key]} included in the ${school.plan} plan.`, { code: 'QUOTA_REACHED', limit: key, max, used });
  }
  return { used: updated[key], max: max ?? null };
}
