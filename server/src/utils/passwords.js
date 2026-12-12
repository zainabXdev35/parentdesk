import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';

// bcrypt turns a password into an irreversible scramble. We only ever store the scramble.
export const hashPassword = (plain) => bcrypt.hash(plain, 10);
export const verifyPassword = (plain, hash) => bcrypt.compare(plain, hash);

// Random one-time password for accounts an admin creates (teachers, parents).
export const tempPassword = () => {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  return Array.from(crypto.randomBytes(10), (b) => chars[b % chars.length]).join('') + '#7';
};
