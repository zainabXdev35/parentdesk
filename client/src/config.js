// One switch decides the mode:
//   VITE_API_URL set   → LIVE mode: real backend, real login, real database
//   VITE_API_URL empty → DEMO mode: sample data in the browser (what you had before)
export const API_URL = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
export const LIVE = Boolean(API_URL);

// In demo mode "today" is frozen at 23 Nov 2026 so the sample data always lines up.
// In live mode it is the real date.
const NOW = LIVE ? new Date() : new Date(2026, 10, 23);
const WEEKDAY = NOW.toLocaleString('en-US', { weekday: 'long' });
const MONTH_LONG = NOW.toLocaleString('en-US', { month: 'long' });

export const YEAR = NOW.getFullYear();
export const MONTH = NOW.getMonth();            // 0-11
export const TODAY = NOW.getDate();
export const MON_SHORT = NOW.toLocaleString('en-US', { month: 'short' });
export const MONTH_LABEL = `${MONTH_LONG} ${YEAR}`;                       // "November 2026"
export const TERM = MONTH_LABEL;                                          // fee term shown by default
export const TODAY_LABEL = `${WEEKDAY}, ${TODAY} ${MONTH_LONG} ${YEAR}`;  // "Monday, 23 November 2026"
