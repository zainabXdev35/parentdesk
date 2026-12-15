// Talks to Google's Gemini API over plain HTTPS (no SDK to install). Built to survive change:
//   • LLM_MODEL=auto picks the newest Flash model your key can use (Google renames models often)
//   • rate-limit and server errors are retried with waiting
//   • if Google rejects an optional setting (a 400), we retry without it
import { env } from '../../config/env.js';

export class AiError extends Error {
  constructor(message, code, status) { super(message); this.code = code; this.status = status; }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function createGeminiProvider(cfg = env) {
  const base = cfg.geminiBaseUrl;
  const headers = { 'x-goog-api-key': cfg.geminiApiKey, 'Content-Type': 'application/json' };
  let modelPromise = null;
  let minimalEmbed = false;   // set if Google rejects our optional embedding settings
  let effectiveDims = cfg.embeddingDims;

  async function call(path, { method = 'POST', body, tries = 4, timeoutMs = 20000 } = {}) {
    let wait = cfg.aiRetryMs;
    for (let attempt = 1; ; attempt++) {
      let res;
      try { res = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(timeoutMs) }); }
      catch (e) { if (attempt >= tries) throw new AiError(`Could not reach Gemini: ${e.message}`, 'network'); await sleep(wait); wait *= 2; continue; }
      if (res.ok) return res.json();
      const text = await res.text().catch(() => '');
      let detail = text; try { detail = JSON.parse(text).error?.message || text; } catch { /* keep raw */ }
      if ((res.status === 429 || res.status >= 500) && attempt < tries) {
        const ra = Number(res.headers.get('retry-after')); await sleep(ra > 0 ? Math.min(ra * 1000, 20000) : Math.min(wait, 20000)); wait *= 2; continue;
      }
      const code = res.status === 401 || res.status === 403 ? 'auth' : res.status === 404 ? 'model_not_found' : res.status === 429 ? 'rate_limit' : res.status === 400 ? 'bad_request' : 'unavailable';
      throw new AiError(`Gemini ${res.status}: ${String(detail).slice(0, 300)}`, code, res.status);
    }
  }

  // Newest "Flash" model that supports generateContent (skips lite/image/tts/live variants)
  async function resolveModel() {
    if (cfg.llmModel && cfg.llmModel !== 'auto') return cfg.llmModel;
    modelPromise ||= (async () => {
      try {
        const all = []; let token = '';
        for (let i = 0; i < 4; i++) {
          const r = await call(`/models?pageSize=100${token ? `&pageToken=${token}` : ''}`, { method: 'GET', tries: 2 });
          all.push(...(r.models || [])); token = r.nextPageToken; if (!token) break;
        }
        const ok = all.map((m) => ({ name: m.name.replace(/^models\//, ''), methods: m.supportedGenerationMethods || [] }))
          .filter((m) => m.methods.includes('generateContent') && /^gemini-\d+(\.\d+)?-flash$/.test(m.name));
        const ver = (n) => Number(/gemini-(\d+(?:\.\d+)?)/.exec(n)[1]);
        ok.sort((a, b) => ver(b.name) - ver(a.name));
        if (ok[0]) return ok[0].name;
      } catch (e) { if (e.code === 'auth') throw e; }
      return 'gemini-flash-latest'; // Google's moving alias, used if the list can't be read
    })();
    return modelPromise;
  }

  return {
    name: 'gemini', embeddingModel: cfg.embeddingModel, get dims() { return effectiveDims; }, minScore: cfg.aiMinScore ?? 0.55,
    get model() { return cfg.llmModel === 'auto' ? '(auto)' : cfg.llmModel; },
    resolveModel,

    // texts → arrays of numbers. kind: 'document' (stored passages) or 'query' (a question).
    async embed(texts, { kind = 'document' } = {}) {
      const out = [];
      for (let i = 0; i < texts.length; i += 32) {
        const batch = texts.slice(i, i + 32);
        const build = (minimal) => ({ requests: batch.map((t) => ({
          model: `models/${cfg.embeddingModel}`, content: { parts: [{ text: t }] },
          ...(minimal ? {} : { taskType: kind === 'query' ? 'RETRIEVAL_QUERY' : 'RETRIEVAL_DOCUMENT', ...(cfg.embeddingDims ? { outputDimensionality: cfg.embeddingDims } : {}) }),
        })) });
        let r;
        try { r = await call(`/models/${cfg.embeddingModel}:batchEmbedContents`, { body: build(minimalEmbed) }); }
        catch (e) { if (e.code === 'bad_request' && !minimalEmbed) { minimalEmbed = true; r = await call(`/models/${cfg.embeddingModel}:batchEmbedContents`, { body: build(true) }); } else throw e; }
        if (!r.embeddings || r.embeddings.length !== batch.length) throw new AiError('Gemini returned an unexpected embeddings response.', 'bad_response');
        if (r.embeddings[0]?.values?.length) effectiveDims = r.embeddings[0].values.length;
        out.push(...r.embeddings.map((e) => e.values));
      }
      return out;
    },

    async generate({ system, prompt, json = false }) {
      const model = await resolveModel();
      const body = (withJson) => ({
        ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.2, maxOutputTokens: 1200, ...(withJson ? { responseMimeType: 'application/json' } : {}) },
      });
      const ask = async (m, tries) => {
        let r;
        try { r = await call(`/models/${m}:generateContent`, { body: body(json), tries }); }
        catch (e) { if (json && e.code === 'bad_request') r = await call(`/models/${m}:generateContent`, { body: body(false), tries }); else throw e; }
        const text = (r.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').trim();
        if (!text) throw new AiError(`Gemini returned no text${r.promptFeedback?.blockReason ? ` (blocked: ${r.promptFeedback.blockReason})` : ''}.`, 'empty');
        return text;
      };
      try {
        return await ask(model, cfg.llmModel === 'auto' ? 2 : 4);
      } catch (e) {
        if (cfg.llmModel === 'auto' && e.code !== 'auth' && model !== 'gemini-flash-lite-latest') {
          return ask('gemini-flash-lite-latest', 2);
        }
        throw e;
      }
    },
  };
}
