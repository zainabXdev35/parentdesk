// THE ASSISTANT'S BRAIN. One function: question in → answer (with sources) or a handoff to a person out.
//
//   1. asked for a person?            → hand off
//   2. find relevant school passages (only those this person's audience may see)
//   3. verified parent?               → add their own children's record
//   4. nothing relevant at all?       → hand off (no AI call, no cost)
//   5. enough AI quota left?          → otherwise hand off
//   6. ask the model, require a cited source, otherwise hand off
//   7. any AI error                   → hand off politely (the chat never just breaks)
import { env } from '../config/env.js';
import { embedQuery, generateJsonText, getProvider } from './index.js';
import { buildAnswerPrompt } from './prompt.js';
import { searchChunks } from '../services/vector.js';
import { childFactsForParent } from '../services/childFacts.js';
import { audiencesFor } from '../services/chatIdentity.js';
import { consume } from '../services/usage.js';
import { indexPending } from '../services/indexing.js';

export const HANDOFF_TEXT = 'I could not find a reliable answer to that in the school’s information, so I have passed your question to the school office. A staff member will reply here soon.';
const WANTS_PERSON = [
  /\b(talk|speak|chat|connect|transfer)\b.{0,30}\b(human|person|someone|somebody|agent|staff|principal|teacher|office)\b/i,
  /\b(real|live)\s+(person|human|agent)\b/i, /\bcomplain(t|ing)?\b/i,
  /\b(insaan|insan|banda|bande se|kisi se baat|principal se|office se)\b/i, /انسان|شکایت/,
];
const NO_ANSWER_PHRASES = [
  /\b(maazrat|sorry|unfortunately)\b.{0,80}\b(maloomat|info(?:rmation)?|details|faraham|available|found|mentioned|nahi|not)\b/i,
  /\b(koi maloomat (?:faraham )?nahi|not (?:mentioned|provided|available|included|found) in (?:the )?(?:school )?documents)\b/i,
];

export function parseModelJson(text) {
  const cleaned = String(text).replace(/```(?:json)?/gi, '').trim();
  const a = cleaned.indexOf('{'); const b = cleaned.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try {
    const o = JSON.parse(cleaned.slice(a, b + 1));
    return { answer: typeof o.answer === 'string' ? o.answer.trim() : '', sources: Array.isArray(o.sources) ? o.sources.map(String) : [], needs_human: o.needs_human === true || o.needs_human === 'true', reason: typeof o.reason === 'string' ? o.reason : '' };
  } catch { return null; }
}

const handoff = (reason, extra = {}) => ({ answer: HANDOFF_TEXT, sources: [], needsHuman: true, reason, usedRecord: false, ...extra });

export async function answerQuestion({ school, identity, question, history = [] }) {
  const q = String(question || '').trim().slice(0, 1000);
  if (!q) return handoff('empty_question');
  if (WANTS_PERSON.some((re) => re.test(q))) return handoff('asked_for_person');

  const schoolId = String(school._id);
  const provider = getProvider();
  let retrieval; let facts = [];
  try {
    retrieval = await searchChunks(schoolId, await embedQuery(q), audiencesFor(identity), { k: env.aiTopK, minScore: provider.minScore });
    if (retrieval.stale > 0) indexPending().catch(() => {}); // some passages were made by an older model: rebuild in the background
    if (identity.verified && identity.role === 'parent') facts = await childFactsForParent({ id: identity.userId, schoolId, timezone: school.timezone });
  } catch (e) { return handoff('ai_unavailable', { error: e.message }); }

  const childLines = facts.flatMap((f) => f.lines);
  if (!retrieval.hits.length && !childLines.length) return handoff('no_knowledge');

  try { await consume(schoolId, 'aiReplies'); }
  catch (e) { if (e.details?.code === 'QUOTA_REACHED') return handoff('quota_reached'); throw e; }

  const { system, prompt } = buildAnswerPrompt({ school, question: q, history, chunks: retrieval.hits, childLines });
  let parsed;
  try { parsed = parseModelJson(await generateJsonText({ system, prompt })); }
  catch (e) { return handoff('ai_unavailable', { error: e.message }); }
  if (!parsed) return handoff('ai_bad_output');

  const docLabels = new Map(retrieval.hits.map((h, i) => [`S${i + 1}`, h]));
  const recLabels = new Set(childLines.map((_, i) => `R${i + 1}`));
  const cited = parsed.sources.filter((s) => docLabels.has(s) || recLabels.has(s));

  if (parsed.needs_human) return handoff(parsed.reason || 'model_unsure');
  if (!parsed.answer) return handoff('empty_answer');
  if (!cited.length) return handoff('ungrounded'); // an answer with no source is never sent
  if (NO_ANSWER_PHRASES.some((re) => re.test(parsed.answer))) return handoff('not_in_context');
  const cleanAnswer = parsed.answer.replace(/\s*\[(?:S|R)\d+\]/g, '').trim();

  const seen = new Set(); const sources = [];
  for (const s of cited) {
    if (recLabels.has(s)) { if (!seen.has('record')) { seen.add('record'); sources.push({ kind: 'record', title: 'Your child’s school record' }); } continue; }
    const h = docLabels.get(s); const key = `${h.documentId}:${h.page}`;
    if (!seen.has(key)) { seen.add(key); sources.push({ kind: 'document', title: h.title, page: h.page, documentId: h.documentId }); }
  }
  return { answer: cleanAnswer || parsed.answer, sources, needsHuman: false, reason: '', usedRecord: sources.some((s) => s.kind === 'record') };
}
