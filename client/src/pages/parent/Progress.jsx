import { Lock, Sparkles } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Badge, Card, PageHeader } from '../../components/ui.jsx';
import { useChild, useSchool } from '../../context/SchoolContext.jsx';
import { fmtPct, percent, studentAverage } from '../../utils/scoring.js';

const grade = (n) => (n == null ? '—' : n >= 90 ? 'A+' : n >= 80 ? 'A' : n >= 70 ? 'B' : n >= 60 ? 'C' : 'D');
const tone = (n) => (n == null ? 'slate' : n >= 80 ? 'green' : n >= 70 ? 'blue' : 'amber');

// weighted mean of the class averages the server supplied for a subject's assessments (null if none are available)
function classSubjectAvg(sub) {
  let s = 0; let w = 0;
  for (const a of sub.assessments) if (a.classAvg != null) { s += a.classAvg * (a.weight ?? 1); w += a.weight ?? 1; }
  return w ? Math.round(s / w) : null;
}

export default function Progress() {
  const child = useChild();
  const { classes } = useSchool();
  const subjects = classes.find((c) => c.id === child.classId)?.subjects ?? [];
  const rows = subjects.map((sub) => ({ subject: sub.name, mine: studentAverage(child.scores, sub.assessments), avg: classSubjectAvg(sub) })).filter((r) => r.mine != null);
  const approved = child.commentStatus === 'approved' && child.commentText;

  return (
    <>
      <PageHeader title="Academic progress" subtitle={`${child.name} · ${child.classId} · ${child.avg == null ? 'no marks yet' : `overall average ${child.avg}%`}`} />
      {rows.length === 0 ? (
        <Card><p className="py-8 text-center text-sm text-slate-400">Marks have not been entered yet.</p></Card>
      ) : (
        <>
          <Card title="Each subject against the class average">
            <div className="h-72">
              <ResponsiveContainer>
                <BarChart data={rows} barGap={6}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e8eeec" />
                  <XAxis dataKey="subject" tickLine={false} axisLine={false} fontSize={12} />
                  <YAxis domain={[0, 100]} tickLine={false} axisLine={false} fontSize={12} width={30} />
                  <Tooltip cursor={{ fill: '#f4f7f6' }} />
                  <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="mine" name={child.name.split(' ')[0]} fill="#1f9d7a" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="avg" name="Class average" fill="#cbd5d1" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <p className="mt-2 text-xs text-slate-400">Class averages appear once at least three students have a score, so no individual child can be identified.</p>
          </Card>

          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            {subjects.map((sub) => {
              const avg = studentAverage(child.scores, sub.assessments);
              return (
                <Card key={sub.id} title={sub.name} pad={false} action={<span className="flex items-center gap-2 text-xs text-slate-500">{sub.teacher && <>Taught by {sub.teacher}</>}<Badge tone={tone(avg)}>{avg == null ? 'no marks' : `${avg}% · ${grade(avg)}`}</Badge></span>}>
                  <table className="w-full">
                    <thead className="bg-slate-50"><tr>{['Assessment', 'Score', '%', 'Class avg'].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
                    <tbody className="divide-y divide-slate-100">
                      {sub.assessments.map((a) => {
                        const sc = child.scores?.[a.id];
                        return (
                          <tr key={a.id}><td className="td font-semibold">{a.name}</td>
                            <td className="td">{sc == null ? '—' : `${sc} / ${a.max}`}</td>
                            <td className="td">{sc == null ? '—' : fmtPct(Math.round(percent(sc, a.max)))}</td>
                            <td className="td text-slate-500">{fmtPct(a.classAvg)}</td></tr>
                        );
                      })}
                      {sub.assessments.length === 0 && <tr><td className="td text-slate-400" colSpan={4}>No assessments yet.</td></tr>}
                    </tbody>
                  </table>
                </Card>
              );
            })}
          </div>
        </>
      )}

      <Card title="Teacher comment" className="mt-6">
        {approved ? (
          <div className="rounded-xl bg-slate-50 p-4">
            <p className="text-sm leading-relaxed">{child.commentText}</p>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="font-semibold">{child.teacher}</span><span>·</span><span>Class teacher</span>
              <Badge tone="brand"><Sparkles size={11} /> AI-assisted, teacher approved</Badge>
            </div>
          </div>
        ) : (
          <p className="flex items-center gap-2 py-4 text-sm text-slate-400"><Lock size={15} /> Comments appear here only after the teacher has reviewed and approved them.</p>
        )}
      </Card>
    </>
  );
}
