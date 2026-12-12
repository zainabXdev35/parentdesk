// Checks the Chatwoot connection and prints exactly what to do next.   Run:  npm run chatwoot:check   (server running)
import crypto from 'node:crypto';
import { env } from '../src/config/env.js';

const ok = (m) => console.log(`  ✓ ${m}`); const bad = (m, hint) => { console.log(`  ✗ ${m}`); if (hint) console.log(`     → ${hint}`); process.exitCode = 1; };
console.log('\n1. Settings in .env');
env.chatwootBaseUrl ? ok(`CHATWOOT_BASE_URL = ${env.chatwootBaseUrl}`) : bad('CHATWOOT_BASE_URL is empty', 'Start Chatwoot first (docs/CHATWOOT_SETUP.md), then set it, e.g. http://localhost:3000');
env.chatwootBotToken ? ok('CHATWOOT_BOT_TOKEN is set') : bad('CHATWOOT_BOT_TOKEN is empty', 'Chatwoot → Settings → Agent Bots → your bot → copy the access token');
env.chatwootWebhookToken ? ok('CHATWOOT_WEBHOOK_TOKEN is set') : bad('CHATWOOT_WEBHOOK_TOKEN is empty', 'Make up a long random secret; you also paste it into the bot’s webhook URL');
env.chatwootWebhookSecret ? ok('CHATWOOT_WEBHOOK_SECRET is set (requests will be signature-checked)') : console.log('  ! CHATWOOT_WEBHOOK_SECRET is empty: only the URL token protects the webhook. Recommended: copy the bot’s signing secret.');

console.log('\n2. Can this server reach Chatwoot?');
if (env.chatwootBaseUrl) {
  try { const r = await fetch(`${env.chatwootBaseUrl}/api`, { signal: AbortSignal.timeout(6000) }); const j = await r.json().catch(() => ({})); r.ok ? ok(`Chatwoot answered${j.version ? ` (version ${j.version})` : ''}`) : bad(`Chatwoot answered with status ${r.status}`, 'Is the address right? Open it in your browser.'); }
  catch (e) { bad(`No answer: ${e.message}`, 'Is Docker running? Try: docker compose ps   (all services should be "running")'); }
}

console.log('\n3. Does THIS server accept webhooks correctly? (it must be running: npm run dev)');
const port = process.env.PORT || 5000; const url = `http://localhost:${port}/api/webhooks/chatwoot?token=${encodeURIComponent(env.chatwootWebhookToken)}&wait=1`;
const body = JSON.stringify({ event: 'message_created', id: 1, content: 'self-test', message_type: 'incoming', conversation: { id: 1, status: 'pending' }, account: { id: 999999 } });
const ts = Math.floor(Date.now() / 1000);
const headers = { 'Content-Type': 'application/json', ...(env.chatwootWebhookSecret ? { 'X-Chatwoot-Timestamp': String(ts), 'X-Chatwoot-Signature': 'sha256=' + crypto.createHmac('sha256', env.chatwootWebhookSecret).update(`${ts}.${body}`).digest('hex') } : {}) };
try {
  const r = await fetch(url, { method: 'POST', headers, body, signal: AbortSignal.timeout(6000) }); const j = await r.json().catch(() => ({}));
  r.status === 200 && j.result?.ignored === 'unknown_account' ? ok('webhook endpoint works, and token + signature checks pass') : bad(`unexpected answer: ${r.status} ${JSON.stringify(j).slice(0, 120)}`, r.status === 401 ? 'The token or signing secret does not match the ones in .env.' : '');
} catch (e) { bad(`Could not call ${url.split('?')[0]}: ${e.message}`, 'Start the server with npm run dev, then run this check again.'); }

console.log('\n4. Put this in Chatwoot → Settings → Agent Bots → Outgoing webhook URL');
console.log(`     Chatwoot in Docker on this PC:   http://host.docker.internal:${port}/api/webhooks/chatwoot?token=${env.chatwootWebhookToken || '<your CHATWOOT_WEBHOOK_TOKEN>'}`);
console.log(`     If Chatwoot refuses that address (newer versions block private addresses), use a public tunnel:`);
console.log(`       cloudflared tunnel --url http://localhost:${port}   then use  https://<the-address-it-prints>/api/webhooks/chatwoot?token=…\n`);
