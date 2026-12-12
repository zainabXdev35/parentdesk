// An OFFLINE stand-in for real embeddings, used when LLM_PROVIDER=mock (and by the tests).
// It turns text into numbers by hashing its words, so passages that share words end up close together.
// It is far less clever than Gemini's embeddings, but it lets the whole pipeline run with no internet or API key.
const STOP = new Set(['the', 'a', 'an', 'is', 'are', 'of', 'to', 'and', 'in', 'on', 'for', 'at', 'by', 'it', 'this', 'that', 'with', 'as', 'be', 'what', 'when', 'how', 'do', 'does', 'i', 'my', 'me', 'you', 'your', 'we', 'our', 'can', 'will', 'from', 'or', 'not', 'if', 'there', 'any', 'hai', 'kab', 'ka', 'ki', 'ke', 'kya', 'mera', 'meri', 'aur', 'se', 'ko', 'ne', 'tak', 'par', 'mein', 'main', 'aaj', 'kyun']);
const stem = (w) => {
  if (w.length <= 3) return w;
  if (w.endsWith('ies')) return `${w.slice(0, -3)}y`;
  if (w.endsWith('sses')) return w.slice(0, -2);
  if (w.endsWith('s') && !w.endsWith('ss')) w = w.slice(0, -1);          // fees → fee, charges → charge
  if (w.length > 5 && w.endsWith('ing')) w = w.slice(0, -3);               // paying → pay
  else if (w.length > 4 && w.endsWith('ed')) w = w.slice(0, -2);
  return w;
};
export const tokenize = (text) => String(text).toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter((w) => w && !STOP.has(w)).map(stem);

const fnv = (str) => { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };

export function hashEmbed(text, dims = 256) {
  const v = new Array(dims).fill(0);
  for (const tok of tokenize(text)) { const h = fnv(tok); v[h % dims] += (h >>> 16) & 1 ? 1 : -1; }
  const norm = Math.sqrt(v.reduce((a, x) => a + x * x, 0)) || 1;
  return v.map((x) => x / norm);
}
