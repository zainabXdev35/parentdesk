// Splits a long document into small passages so search can find the right paragraph.
// Target size ~800 characters; neighbouring chunks overlap a little so a sentence cut at the
// edge still appears whole in one of them.
export function chunkText(text, { size = 800, overlap = 120 } = {}) {
  const clean = String(text).replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  if (!clean) return [];
  const paras = clean.split(/\n\s*\n/).map((p) => p.replace(/\n/g, ' ').trim()).filter(Boolean);

  // break any paragraph longer than `size` at sentence ends (or at a space as a last resort)
  const pieces = [];
  for (const p of paras) {
    if (p.length <= size) { pieces.push(p); continue; }
    let rest = p;
    while (rest.length > size) {
      let cut = rest.lastIndexOf('. ', size); if (cut < size * 0.5) cut = rest.lastIndexOf(' ', size); if (cut <= 0) cut = size;
      pieces.push(rest.slice(0, cut + 1).trim()); rest = rest.slice(cut + 1).trim();
    }
    if (rest) pieces.push(rest);
  }

  const chunks = []; let cur = '';
  for (const piece of pieces) {
    if (cur && (cur + ' ' + piece).length > size) {
      chunks.push(cur);
      const tail = cur.slice(-overlap); const sp = tail.indexOf(' ');
      cur = (sp > -1 ? tail.slice(sp + 1) : tail) + ' ' + piece;
    } else cur = cur ? cur + ' ' + piece : piece;
  }
  if (cur) chunks.push(cur);
  return chunks.map((c) => c.trim()).filter((c) => c.length > 0);
}
