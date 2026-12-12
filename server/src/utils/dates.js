// Dates are stored as plain "YYYY-MM-DD" text in the SCHOOL'S timezone, so "today" means the
// same thing for everyone and there are no midnight/timezone surprises.
import { env } from '../config/env.js';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const parts = (d, opts, tz = env.timezone) => {
  try {
    return Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz || env.timezone, ...opts }).formatToParts(d).map((p) => [p.type, p.value]));
  } catch {
    return Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: env.timezone, ...opts }).formatToParts(d).map((p) => [p.type, p.value]));
  }
};

export const isISODate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s);

export const todayISO = (d = new Date(), tz = env.timezone) => {
  const p = parts(d, { year: 'numeric', month: '2-digit', day: '2-digit' }, tz);
  return `${p.year}-${p.month}-${p.day}`;
};

// '2026-11-10' -> '10 Nov 2026'
export const isoToLabel = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return `${String(d).padStart(2, '0')} ${MONTHS[m - 1]} ${y}`;
};

// Date -> '23 Nov'
export const shortDate = (d, tz = env.timezone) => {
  const p = parts(d, { day: 'numeric', month: 'short' }, tz);
  return `${p.day} ${p.month}`;
};

// Date -> '23 Nov, 08:12'
export const stampLabel = (d = new Date(), tz = env.timezone) => {
  const p = parts(d, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }, tz);
  return `${p.day} ${p.month}, ${p.hour === '24' ? '00' : p.hour}:${p.minute}`;
};
