// PUBLIC endpoint that Chatwoot calls whenever something happens in a conversation.
// Because anyone on the internet could call it, every request must prove it came from Chatwoot:
//   1) the secret token in the URL (?token=…) must match, and
//   2) if Chatwoot signs the request, the signature (X-Chatwoot-Signature = HMAC-SHA256 of "timestamp.body") must match.
import crypto from 'node:crypto';
import { Router } from 'express';
import { env } from '../config/env.js';
import { HttpError } from '../utils/errors.js';
import { handleChatwootEvent } from '../services/chatbot.js';

const router = Router();
const same = (a, b) => { const x = Buffer.from(String(a)); const y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

export function verifyWebhook(req) {
  if (!env.chatwootWebhookToken) throw new HttpError(503, 'Chat is not configured on this server (CHATWOOT_WEBHOOK_TOKEN is empty).');
  if (!same(req.query.token || '', env.chatwootWebhookToken)) throw new HttpError(401, 'Invalid webhook token.');
  const sig = req.get('x-chatwoot-signature'); const ts = req.get('x-chatwoot-timestamp');
  if (sig && ts && env.chatwootWebhookSecret) {
    const expected = 'sha256=' + crypto.createHmac('sha256', env.chatwootWebhookSecret).update(`${ts}.`).update(req.rawBody || Buffer.alloc(0)).digest('hex');
    if (!same(sig, expected)) throw new HttpError(401, 'Invalid webhook signature.');
    if (Math.abs(Date.now() / 1000 - Number(ts)) > 900) throw new HttpError(401, 'Webhook timestamp is too old (possible replay).');
  } else if (env.chatwootWebhookSecret && !env.chatwootAllowUnsigned) {
    throw new HttpError(401, 'Missing webhook signature.');
  }
}

router.post('/chatwoot', async (req, res) => {
  verifyWebhook(req);
  const work = handleChatwootEvent(req.body || {}).catch((e) => { console.error('Chat event failed:', e.message); return { error: e.message }; });
  if (req.query.wait === '1' && !env.isProd) return res.json({ ok: true, result: await work }); // used by tests: wait for the result
  res.json({ ok: true }); // otherwise answer Chatwoot at once and keep working
});

export default router;
