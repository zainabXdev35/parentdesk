// The OFFLINE stand-in for the language model. It reads the same prompt Gemini would get and answers
// by picking the best-matching sentence, so you can test and demo the whole assistant without a key.
import { tokenize } from './embedding-mock.js';

const sentences = (t) => t.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);

export function mockAnswerJson(prompt) {
  const q = /QUESTION:\s*(.*)/.exec(prompt)?.[1] ?? '';
  const qTokens = new Set(tokenize(q));
  const chunks = [...prompt.matchAll(/^\[(S\d+)\] \(([^)]*)\) (.*)$/gm)].map((m) => ({ id: m[1], text: m[3] }));
  const records = [...prompt.matchAll(/^\[(R\d+)\] (.*)$/gm)].map((m) => ({ id: m[1], text: m[2] }));

  // 1) personal questions → the child's record
  const topics = [[/fee|invoice|due|paid|payment|overdue|pay/i, 'FEES'], [/absent|attendance|present|late/i, 'ATTENDANCE'], [/mark|result|grade|score|average|progress|subject/i, 'MARKS'], [/comment|teacher said|remark/i, 'TEACHER COMMENT']];
  for (const [re, tag] of topics) {
    if (!re.test(q)) continue;
    const hit = records.filter((r) => r.text.startsWith(tag));
    if (hit.length) {
      const parts = hit.map((h) => { const m = /^[A-Z ]+ \(([^)]*)\): (.*)$/.exec(h.text); return m ? `${m[1]}: ${m[2]}` : h.text; });
      return JSON.stringify({ answer: parts.join(' '), sources: [hit[0].id], needs_human: false, reason: '' });
    }
  }
  // 2) general questions → the best sentence in the school documents
  let best = null;
  for (const c of chunks) for (const s of sentences(c.text)) {
    const overlap = tokenize(s).filter((w) => qTokens.has(w)).length;
    if (overlap > 0 && (!best || overlap > best.overlap)) best = { overlap, s, id: c.id };
  }
  if (best && best.overlap >= Math.min(2, qTokens.size)) return JSON.stringify({ answer: best.s, sources: [best.id], needs_human: false, reason: '' });
  return JSON.stringify({ answer: '', sources: [], needs_human: true, reason: 'not_in_context' });
}

// Teacher-comment & fee-reminder drafts (non-JSON). Reads small markers the real prompt also contains.
export function mockCommentText(prompt) {
  if (/TASK:\s*FEE_REMINDER/.test(prompt)) {
    const school = /SCHOOL_NAME:\s*(.+)/.exec(prompt)?.[1]?.trim() ?? 'School';
    const parent = /PARENT_NAME:\s*(.+)/.exec(prompt)?.[1]?.trim() ?? 'Parent';
    const student = /STUDENT_NAME:\s*(.+)/.exec(prompt)?.[1]?.trim() ?? 'your child';
    const cls = /CLASS_NAME:\s*(.+)/.exec(prompt)?.[1]?.trim() ?? '';
    const term = /TERM:\s*(.+)/.exec(prompt)?.[1]?.trim() ?? 'this term';
    const amount = /AMOUNT:\s*(.+)/.exec(prompt)?.[1]?.trim() ?? '';
    const due = /DUE_DATE:\s*(.+)/.exec(prompt)?.[1]?.trim() ?? '';
    const days = Number(/DAYS_OVERDUE:\s*(\d+)/.exec(prompt)?.[1] ?? 0);
    const clsPart = cls ? ` (${cls})` : '';
    const overduePart = days > 0 ? ` (${days} day${days === 1 ? '' : 's'} overdue)` : '';
    return `Assalam-o-Alaikum ${parent}, this is a gentle reminder that the ${term} fee of ${amount} for ${student}${clsPart} was due on ${due}${overduePart}. Kindly clear it at your earliest convenience. JazakAllah, ${school}.`;
  }
  const f = /STUDENT_FIRST_NAME:\s*(.+)/.exec(prompt)?.[1]?.trim() ?? 'The student';
  const avgRaw = /OVERALL_AVERAGE:\s*(\S+)/.exec(prompt)?.[1];
  const avg = avgRaw && avgRaw !== 'none' ? Number(avgRaw) : null;
  const abs = Number(/ABSENCES:\s*(\d+)/.exec(prompt)?.[1] ?? 0);
  if (avg == null) return `${f} has no marks recorded yet. This comment will be updated once assessments are entered.`;
  if (avg < 60 || abs >= 3) return `${f}'s results (${avg}% average across subjects) show gaps in a few key topics. A short daily practice routine at home would make a real difference. ${f} has missed ${abs} recent classes; regular attendance will help keep progress steady.`;
  if (avg >= 82) return `${f} has achieved an impressive ${avg}% average across subjects with strong classroom engagement. Keep up this steady focus heading into final term assessments.`;
  return `${f} is making steady progress with a ${avg}% average across subjects. Reviewing assessment corrections regularly will help push scores above 80%.`;
}
