// Talks TO Chatwoot: posting the bot's replies and handing a conversation to a person.
// (Chatwoot talks to us through the webhook in routes/webhooks.js.)
import { env } from '../config/env.js';
import { decryptSecret } from '../utils/crypto.js';

const settings = (school) => ({
  baseUrl: (school.chat?.baseUrl || env.chatwootBaseUrl || '').replace(/\/$/, ''),
  token: decryptSecret(school.chat?.botToken) || env.chatwootBotToken,
  accountId: String(school.chat?.accountId || ''),
});
export const isChatConfigured = (school) => { const s = settings(school); return !!(s.baseUrl && s.token && s.accountId); };

async function call(school, path, body) {
  const { baseUrl, token, accountId } = settings(school);
  if (!baseUrl || !token || !accountId) throw new Error('Chatwoot is not fully configured for this school (address, bot token and account id are needed).');
  let lastErr;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const res = await fetch(`${baseUrl}/api/v1/accounts/${accountId}${path}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', api_access_token: token }, body: JSON.stringify(body), signal: AbortSignal.timeout(10000),
      });
      if (res.ok) return res.json().catch(() => ({}));
      const text = await res.text().catch(() => '');
      lastErr = new Error(`Chatwoot ${res.status}: ${text.slice(0, 200)}`);
      if (res.status < 500) break; // a 4xx will not get better by retrying
    } catch (e) { lastErr = e; }
  }
  throw lastErr;
}

export const postMessage = (school, conversationId, content, { isPrivate = false } = {}) =>
  call(school, `/conversations/${conversationId}/messages`, { content, message_type: 'outgoing', private: isPrivate });

// 'open' = a human agent takes over (the bot goes quiet); 'pending' = the bot is in charge; 'resolved' = closed
export const setStatus = (school, conversationId, status) => call(school, `/conversations/${conversationId}/toggle_status`, { status });
