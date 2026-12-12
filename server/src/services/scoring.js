// How a student's average is calculated. The React app uses the SAME formula (client/src/utils/scoring.js),
// and the AI phase will use this one, so every screen and every AI answer agrees.
//   each score → percentage of its maximum;  average = weighted mean of those percentages.
export const percent = (score, max) => (max > 0 ? (score / max) * 100 : 0);

// scores: { [assessmentId]: number }   assessments: [{ id, max, weight }]
export function studentAverage(scores, assessments) {
  let sum = 0; let w = 0;
  for (const a of assessments) {
    const s = scores?.[a.id];
    if (s == null) continue;
    const weight = a.weight ?? 1;
    sum += percent(s, a.max) * weight; w += weight;
  }
  return w > 0 ? Math.round(sum / w) : null;
}
