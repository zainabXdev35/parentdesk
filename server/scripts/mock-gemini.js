// A FAKE Gemini API (same web addresses and reply shapes as Google's), so the real Gemini provider code can be tested offline,
// including the awkward cases: rate limits, rejected options, wrong key.
import express from 'express';
import { hashEmbed } from '../src/ai/embedding-mock.js';
import { mockAnswerJson } from '../src/ai/mock-answer.js';

export async function startMockGemini({ apiKey = 'test-key' } = {}) {
  const knobs = { rateLimitFirst: 0, rejectJsonMime: false, rejectEmbedExtras: false, models: ['gemini-2.5-flash', 'gemini-3.1-flash-lite', 'gemini-3.6-flash', 'gemini-3.8-flash', 'gemini-3.8-flash-image', 'gemini-3.8-pro'] };
  const seen = { embedRequests: [], generateBodies: [], keyHeaders: [], rateLimited: 0 };
  const app = express();
  app.use(express.json());
  app.use((req, res) => {
    seen.keyHeaders.push(req.get('x-goog-api-key'));
    if (req.get('x-goog-api-key') !== apiKey) return res.status(403).json({ error: { code: 403, message: 'API key not valid.' } });
    if (knobs.rateLimitFirst > 0) { knobs.rateLimitFirst -= 1; seen.rateLimited += 1; return res.status(429).set('retry-after', '0').json({ error: { code: 429, message: 'quota' } }); }
    if (req.method === 'GET' && req.path === '/v1beta/models') {
      return res.json({ models: knobs.models.map((m) => ({ name: `models/${m}`, supportedGenerationMethods: ['generateContent'] })).concat([{ name: 'models/gemini-embedding-001', supportedGenerationMethods: ['embedContent'] }]) });
    }
    const m = /^\/v1beta\/models\/(.+):(batchEmbedContents|generateContent)$/.exec(req.path);
    if (!m) return res.status(404).json({ error: { code: 404, message: 'not found' } });
    if (m[2] === 'batchEmbedContents') {
      seen.embedRequests.push(req.body);
      const extras = req.body.requests.some((r) => r.taskType || r.outputDimensionality);
      if (knobs.rejectEmbedExtras && extras) return res.status(400).json({ error: { code: 400, message: 'Unknown name "taskType"' } });
      const dims = req.body.requests[0].outputDimensionality || 3072;
      return res.json({ embeddings: req.body.requests.map((r) => ({ values: hashEmbed(r.content.parts[0].text, dims) })) });
    }
    seen.generateBodies.push(req.body);
    if (knobs.rejectJsonMime && req.body.generationConfig?.responseMimeType) return res.status(400).json({ error: { code: 400, message: 'responseMimeType not supported' } });
    const prompt = req.body.contents[0].parts[0].text;
    const text = req.body.generationConfig?.responseMimeType === 'application/json' || /QUESTION:/.test(prompt) ? '```json\n' + mockAnswerJson(prompt) + '\n```' : 'A short comment.';
    res.json({ candidates: [{ content: { parts: [{ text }] } }] });
  });
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  return { url: `http://127.0.0.1:${server.address().port}/v1beta`, knobs, seen, close: () => new Promise((r) => server.close(r)) };
}
