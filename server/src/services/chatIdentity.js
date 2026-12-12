// WHO is chatting? The bot may only show private information to a verified person.
//   1) Portal: the logged-in user's id is signed by OUR server. The signature travels inside the identifier,
//      so we can check it ourselves, no matter how Chatwoot is configured (a second lock on top of Chatwoot's own).
//   2) WhatsApp-type channels: the phone number is authenticated by WhatsApp itself, so a matching parent number counts.
//      (Website visitors can type any phone number into a form, so we never trust a phone number from the website chat.)
import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { User } from '../models/index.js';

const sig = (userId) => crypto.createHmac('sha256', env.chatSecret).update(`chat:${userId}`).digest('hex').slice(0, 32);
export const makeIdentifier = (userId) => `pd:${userId}:${sig(userId)}`;

export function parseIdentifier(identifier) {
  const m = /^pd:([a-f0-9]{24}):([a-f0-9]{32})$/.exec(String(identifier || ''));
  if (!m) return null;
  const a = Buffer.from(sig(m[1])); const b = Buffer.from(m[2]);
  return a.length === b.length && crypto.timingSafeEqual(a, b) ? m[1] : null;
}

// Chatwoot's own "identity validation": HMAC-SHA256 of the identifier, keyed by the inbox's token (hex).
export const widgetHash = (identifier, hmacToken) => crypto.createHmac('sha256', hmacToken).update(identifier).digest('hex');

const last10 = (p) => String(p || '').replace(/\D/g, '').slice(-10);

export async function resolveIdentity({ schoolId, identifier, phone, channel }) {
  const userId = parseIdentifier(identifier);
  if (userId) {
    const u = await User.findOne({ _id: userId, schoolId, active: true }).lean();
    if (u && ['parent', 'teacher', 'admin'].includes(u.role)) return { verified: true, via: 'portal', userId: String(u._id), role: u.role, name: u.name };
  }
  const ch = String(channel || '').toLowerCase();
  if (phone && last10(phone).length === 10 && env.chatTrustPhoneChannels.some((t) => ch.includes(t))) {
    const parents = (await User.find({ schoolId, role: 'parent', active: true, phone: { $ne: '' } }).select('name phone').lean()).filter((p) => last10(p.phone) === last10(phone));
    if (parents.length === 1) return { verified: true, via: 'phone', userId: String(parents[0]._id), role: 'parent', name: parents[0].name };
  }
  return { verified: false, via: null, userId: null, role: 'visitor', name: '' };
}

// Which document audiences may this person be told about?
export const audiencesFor = (identity) => (identity.verified && identity.role === 'admin' ? ['parents', 'teachers', 'staff'] : identity.verified && identity.role === 'teacher' ? ['parents', 'teachers'] : ['parents']);
