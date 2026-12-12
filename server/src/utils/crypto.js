import crypto from 'node:crypto';
import { env } from '../config/env.js';

const PREFIX = 'enc:v1:';
const key = () => crypto.createHash('sha256').update(`${env.jwtSecret}:parentdesk-chat-secrets`).digest();

// Encrypts write-only integration secrets (e.g. Chatwoot tokens) at rest in MongoDB.
export function encryptSecret(plain) {
  const s = String(plain || '');
  if (!s || s.startsWith(PREFIX)) return s;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const enc = Buffer.concat([cipher.update(s, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${PREFIX}${iv.toString('hex')}:${tag.toString('hex')}:${enc.toString('hex')}`;
}

// Backwards-compatible: plaintext values created before encryption remain readable.
export function decryptSecret(value) {
  const s = String(value || '');
  if (!s.startsWith(PREFIX)) return s;
  const parts = s.slice(PREFIX.length).split(':');
  if (parts.length !== 3) return '';
  try {
    const [ivHex, tagHex, dataHex] = parts;
    const decipher = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    return Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}
