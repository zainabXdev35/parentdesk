// Checks your AI connection step by step and says what to fix.   Run:  npm run ai:check
import { env } from '../src/config/env.js';
import { embedTexts, generateJsonText, getProvider, providerInfo } from '../src/ai/index.js';
import { cosine } from '../src/services/vector.js';
import { parseModelJson } from '../src/ai/answer.js';

const ok = (m) => console.log(`  ✓ ${m}`); const bad = (m, hint) => { console.log(`  ✗ ${m}`); if (hint) console.log(`     → ${hint}`); process.exitCode = 1; };
console.log(`\nAI provider: ${env.llmProvider}`);
if (env.llmProvider === 'mock') console.log('  (offline stand-in. Set LLM_PROVIDER=gemini and GEMINI_API_KEY in .env to test the real Gemini.)');
try {
  const info = await providerInfo(); ok(`model: ${info.model}   embeddings: ${info.embeddingModel}`);
  const [a, b, c] = await embedTexts(['The monthly fee is due on the 10th.', 'When do I have to pay school fees?', 'The football match is on Friday.'], 'document');
  ok(`embeddings work (${a.length} numbers per passage)`);
  const near = cosine(a, b); const far = cosine(a, c);
  (near > far ? ok : (m) => bad(m, 'Embeddings look wrong: unrelated text scored as close.'))(`related text scores higher (${near.toFixed(2)}) than unrelated (${far.toFixed(2)})`);
  console.log(`     Tip: the "relevant" cut-off is ${getProvider().minScore}. Passages scoring below it are ignored. Adjust AI_MIN_SCORE if answers are too picky or too loose.`);
  const out = parseModelJson(await generateJsonText({ system: 'Reply with JSON only.', prompt: 'SCHOOL DOCUMENTS:\n[S1] (Fee Policy, page 1) The monthly fee is due on the 10th.\n\nQUESTION: When is the fee due?\n\nReply as JSON: {"answer":"...","sources":["S1"],"needs_human":false,"reason":""}' }));
  out && out.answer ? ok(`the model answered: “${out.answer.slice(0, 90)}”`) : bad('The model replied, but not in the expected JSON shape.', 'Try another LLM_MODEL, or set it to "auto".');
} catch (e) {
  const hints = { auth: 'Your GEMINI_API_KEY was rejected. Create a new key at aistudio.google.com and paste it into .env.', rate_limit: 'You hit the free-tier limit. Wait a minute, or enable billing for higher limits.', model_not_found: 'That model name does not exist for your key. Set LLM_MODEL=auto, or pick a name from aistudio.google.com.', network: 'Could not reach Google. Check your internet connection or firewall.' };
  bad(e.message, hints[e.code]);
}
console.log('');
