// A tiny FAKE Chatwoot, for tests and for trying the bot without installing Docker.
// It accepts the same API calls the real one does (post a message, change status), remembers them so tests can
// check what the bot did, and serves a minimal chat-widget script so the React app's widget loading can be tested.
import crypto from 'node:crypto';
import express from 'express';

export async function startMockChatwoot({ botToken = 'bot-token', port = 0 } = {}) {
  const state = { messages: [], statuses: [], widgetUsers: [] };
  const app = express();
  app.use(express.json());
  const auth = (req, res, next) => (req.get('api_access_token') === botToken ? next() : res.status(401).json({ error: 'bad token' }));
  app.post('/api/v1/accounts/:acc/conversations/:cid/messages', auth, (req, res) => {
    state.messages.push({ account: req.params.acc, conversation: Number(req.params.cid), content: req.body.content, private: !!req.body.private, type: req.body.message_type });
    res.json({ id: state.messages.length, content: req.body.content });
  });
  app.post('/api/v1/accounts/:acc/conversations/:cid/toggle_status', auth, (req, res) => {
    state.statuses.push({ account: req.params.acc, conversation: Number(req.params.cid), status: req.body.status });
    res.json({ payload: { current_status: req.body.status } });
  });
  app.get('/__state', (_req, res) => res.json(state)); // lets a test script see what the bot posted
  // minimal widget SDK: records what the page asks it to do
  app.get('/packs/js/sdk.js', (_req, res) => {
    res.type('application/javascript').send(`
      window.__chatwoot = { runs: [], users: [], toggles: [], resets: 0 };
      window.chatwootSDK = { run: function (cfg) {
        window.__chatwoot.runs.push(cfg);
        window.$chatwoot = { setUser: function (id, u) { window.__chatwoot.users.push({ id: id, user: u }); }, toggle: function (s) { window.__chatwoot.toggles.push(s); }, reset: function () { window.__chatwoot.resets++; } };
        window.dispatchEvent(new Event('chatwoot:ready'));
      } };`);
  });
  const server = await new Promise((resolve) => { const s = app.listen(port, '127.0.0.1', () => resolve(s)); });
  const url = `http://127.0.0.1:${server.address().port}`;
  return { url, state, close: () => new Promise((r) => server.close(r)), reset: () => { state.messages.length = 0; state.statuses.length = 0; } };
}

// Build a webhook request exactly the way real Chatwoot signs it: "sha256=" + HMAC-SHA256(secret, timestamp + "." + body)
export async function sendWebhook(baseUrl, payload, { token = 'wh-token', secret = 'wh-secret', ts = Math.floor(Date.now() / 1000), sign = true, wait = true } = {}) {
  const body = JSON.stringify(payload);
  const headers = { 'Content-Type': 'application/json' };
  if (sign && secret) { headers['X-Chatwoot-Timestamp'] = String(ts); headers['X-Chatwoot-Signature'] = 'sha256=' + crypto.createHmac('sha256', secret).update(`${ts}.${body}`).digest('hex'); }
  const res = await fetch(`${baseUrl}/api/webhooks/chatwoot?token=${encodeURIComponent(token)}${wait ? '&wait=1' : ''}`, { method: 'POST', headers, body });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

// A message_created payload shaped like Chatwoot's
export const incoming = ({ account = 7, conv = 101, id = 1, text, identifier, phone, status = 'pending', channel = 'Channel::WebWidget' }) => ({
  event: 'message_created', id, content: text, message_type: 'incoming', private: false,
  sender: { id: 5, name: 'Visitor', identifier, phone_number: phone, type: 'contact' },
  conversation: { id: conv, status, channel, inbox_id: 3 }, account: { id: account, name: 'x' }, inbox: { id: 3, channel_type: channel },
});
