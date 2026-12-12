// The ONE door to the AI. The rest of the app calls these functions and never knows which provider is behind them.
// Switching from the offline mock to Gemini (or later to a paid plan or another company) is a settings change.
import { env } from '../config/env.js';
import { createMockProvider } from './providers/mock.js';
import { createGeminiProvider } from './providers/gemini.js';

let provider = null;
export const getProvider = () => (provider ||= env.llmProvider === 'gemini' ? createGeminiProvider() : createMockProvider());
export const resetProvider = () => { provider = null; };

export const embedTexts = (texts, kind = 'document') => getProvider().embed(texts, { kind });
export const embedQuery = async (text) => (await getProvider().embed([text], { kind: 'query' }))[0];
export const generateText = (args) => getProvider().generate({ ...args, json: false });
export const generateJsonText = (args) => getProvider().generate({ ...args, json: true });

// Describes the provider for status screens. `dims` is only known for sure after the first embedding.
export async function providerInfo() {
  const p = getProvider();
  const model = p.resolveModel ? await p.resolveModel().catch(() => p.model) : p.model;
  return { provider: p.name, model, embeddingModel: p.embeddingModel, dims: p.dims, minScore: p.minScore };
}
// Identifies the embedding "recipe". If any part changes, stored vectors must be rebuilt.
export const modelKey = (dims) => `${getProvider().name}:${getProvider().embeddingModel}:${dims}`;
export const expectedModelKey = () => modelKey(getProvider().dims);
