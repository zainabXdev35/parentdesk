// What each plan allows. The server ENFORCES these numbers (see services/limits.js and usage.js).
// These are PLACEHOLDERS: change them to your real pricing before selling to a school.
export const PLANS = {
  trial: { label: 'Trial', students: 50, teachers: 5, documents: 3, aiReplies: 200, whatsapp: 0 },
  standard: { label: 'Standard', students: 500, teachers: 40, documents: 25, aiReplies: 5000, whatsapp: 2000 },
  pro: { label: 'Pro', students: 2000, teachers: 150, documents: 100, aiReplies: 25000, whatsapp: 10000 },
};
export const planNames = Object.keys(PLANS);
export const limitsFor = (plan) => {
  const { label, ...limits } = PLANS[plan] ?? PLANS.trial; // eslint-disable-line no-unused-vars
  return limits;
};
export const LIMIT_LABELS = { students: 'students', teachers: 'teachers', documents: 'documents', aiReplies: 'AI replies this month', whatsapp: 'WhatsApp messages this month' };
