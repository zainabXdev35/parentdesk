// How averages are calculated. The SERVER uses the identical formula (server/src/services/scoring.js),
// so a number on a teacher's screen, a parent's screen and (later) in an AI answer always agree.
//   each score → percentage of its maximum;  average = weighted mean of those percentages.
export const percent = (score, max) => (max > 0 ? (score / max) * 100 : 0);

// scores: { [assessmentId]: number }   assessments: [{ id, max, weight }]   → whole number, or null if nothing entered
export function studentAverage(scores, assessments) {
  let sum = 0; let w = 0;
  for (const a of assessments || []) {
    const s = scores?.[a.id];
    if (s == null) continue;
    const weight = a.weight ?? 1;
    sum += percent(s, a.max) * weight; w += weight;
  }
  return w > 0 ? Math.round(sum / w) : null;
}

export const fmtPct = (n) => (n == null ? '—' : `${n}%`);
export const assessmentsOf = (cls) => (cls?.subjects || []).flatMap((s) => s.assessments);
