import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Lock, Plus, Save, Sparkles, X } from 'lucide-react';
import { useSchool } from '../../context/SchoolContext.jsx';
import { useTeacherUI } from '../../context/TeacherUI.jsx';
import { fmtPct, studentAverage } from '../../utils/scoring.js';

// Marks: pick a class, pick a subject, fill the grid of assessments.
// You can edit only the subjects you teach (the server enforces this too); other subjects are read-only.
export default function TeacherMarks() {
  const navigate = useNavigate();
  const { classes: classesData, editScore, saveMarks, addAssessment, removeAssessment, draftOne } = useSchool();
  const { setSelectedClassId, currentClassObj, setCommentTab } = useTeacherUI();
  const [pickedSubject, setPickedSubject] = useState(null);
  const [adding, setAdding] = useState({ name: '', max: '20' });
  const [draftingId, setDraftingId] = useState(null);

  if (!currentClassObj) return null;
  const subjects = currentClassObj.subjects ?? [];
  const subject = subjects.find((s) => s.id === pickedSubject) ?? subjects.find((s) => s.canEdit) ?? subjects[0];

  const submitNew = (e) => {
    e.preventDefault();
    if (!adding.name.trim()) return;
    addAssessment(currentClassObj.id, subject.id, { name: adding.name.trim(), max: adding.max });
    setAdding({ name: '', max: '20' });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-[22px] font-bold text-[#132a38] tracking-tight">Marks</h2>
          <p className="text-[13px] text-[#6a8190] mt-0.5">
            {subject ? `${currentClassObj.id} · ${subject.name}${subject.teacher ? ` · taught by ${subject.teacher}` : ''}` : currentClassObj.id}
          </p>
        </div>
        {subject?.canEdit && (
          <button type="button" onClick={() => saveMarks(currentClassObj.id, subject.id)}
            className="px-4 py-2 rounded-xl bg-[#178466] hover:bg-[#136a54] text-white text-[12.5px] font-semibold shadow-sm transition flex items-center gap-1.5">
            <Save className="w-3.5 h-3.5" /> Save marks
          </button>
        )}
      </div>

      {/* class selector */}
      <div className="flex flex-wrap gap-2">
        {classesData.map((c) => (
          <button key={c.id} type="button" onClick={() => { setSelectedClassId(c.id); setPickedSubject(null); }}
            className={`px-3.5 py-1.5 rounded-full text-[12.5px] font-semibold border transition ${c.id === currentClassObj.id ? 'bg-[#178466] border-[#178466] text-white' : 'bg-white border-[#dce7ed] text-[#284252] hover:bg-[#f0f6f9]'}`}>
            {c.id}
          </button>
        ))}
      </div>

      {subjects.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#cfdde5] bg-white p-10 text-center text-[13px] text-[#6a8190]">
          No subjects are set up for {currentClassObj.id} yet. Ask your administrator to add them (Admin → Setup).
        </div>
      ) : (
        <>
          {/* subject tabs */}
          <div className="flex flex-wrap gap-2 border-b border-[#e3edf2] pb-3">
            {subjects.map((s) => (
              <button key={s.id} type="button" onClick={() => setPickedSubject(s.id)}
                className={`px-3.5 py-2 rounded-xl text-[12.5px] font-semibold flex items-center gap-1.5 transition ${s.id === subject.id ? 'bg-[#e6f4ef] text-[#136a54] ring-1 ring-[#bfe3d6]' : 'text-[#5c7382] hover:bg-[#f0f6f9]'}`}>
                {!s.canEdit && <Lock className="w-3 h-3 opacity-60" />}{s.name}
                <span className="text-[11px] font-normal opacity-70">{s.teacher ? s.teacher.split(' ')[0] : 'no teacher'}</span>
              </button>
            ))}
          </div>

          {!subject.canEdit && (
            <p className="rounded-xl bg-[#f4f8fa] px-4 py-2.5 text-[12.5px] text-[#5c7382]">
              You can view {subject.name} but only {subject.teacher || 'an administrator'} can change its marks.
            </p>
          )}

          <div className="bg-white rounded-2xl border border-[#e3edf2] overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="bg-[#f7fafc] text-[11px] uppercase tracking-wide text-[#7a909e]">
                  <th className="px-4 py-3 font-semibold">Student</th>
                  {subject.assessments.map((a) => (
                    <th key={a.id} className="px-3 py-3 font-semibold whitespace-nowrap">
                      <span className="inline-flex items-center gap-1">{a.name} <span className="normal-case font-normal">/ {a.max}</span>
                        {subject.canEdit && (
                          <button type="button" title="Remove this assessment" onClick={() => { if (window.confirm(`Remove “${a.name}” and all its scores?`)) removeAssessment(currentClassObj.id, subject.id, a.id); }}
                            className="text-[#a3b5c1] hover:text-[#c93b52]"><X className="w-3 h-3" /></button>)}
                      </span>
                    </th>
                  ))}
                  <th className="px-3 py-3 font-semibold">Subject avg</th>
                  <th className="px-3 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-[#edf3f6] text-[13px]">
                {currentClassObj.students.map((st) => (
                  <tr key={st.id} className="hover:bg-[#fafcfd]">
                    <td className="px-4 py-2.5 font-semibold text-[#132a38] whitespace-nowrap">{st.name}</td>
                    {subject.assessments.map((a) => (
                      <td key={a.id} className="px-3 py-2">
                        {subject.canEdit ? (
                          <input type="number" min="0" max={a.max} step="0.5" value={st.scores?.[a.id] ?? ''} aria-label={`${st.name} ${a.name}`}
                            onChange={(e) => editScore(st.id, a.id, e.target.value)}
                            className="w-20 rounded-lg border border-[#dce7ed] px-2.5 py-1.5 text-[13px] outline-none focus:border-[#178466] focus:ring-2 focus:ring-[#d4f1e7]" />
                        ) : <span className="text-[#284252]">{st.scores?.[a.id] ?? '—'}</span>}
                      </td>
                    ))}
                    <td className="px-3 py-2.5 font-semibold text-[#136a54]">{fmtPct(studentAverage(st.scores, subject.assessments))}</td>
                    <td className="px-3 py-2 text-right">
                      <button type="button" disabled={draftingId === st.id} onClick={async () => { setDraftingId(st.id); try { await draftOne(st.id); setCommentTab('review'); navigate('/teacher/comments'); } finally { setDraftingId(null); } }}
                        className="text-[12px] font-semibold text-[#178466] hover:underline disabled:opacity-50 inline-flex items-center gap-1"><Sparkles className="w-3 h-3" /> {draftingId === st.id ? 'Drafting…' : 'Draft comment'}</button>
                    </td>
                  </tr>
                ))}
                <tr className="bg-[#f7fafc] text-[12.5px] text-[#5c7382]">
                  <td className="px-4 py-2.5 font-semibold">Class average</td>
                  {subject.assessments.map((a) => <td key={a.id} className="px-3 py-2.5 font-semibold">{fmtPct(a.classAvg)}</td>)}
                  <td colSpan={2} />
                </tr>
              </tbody>
            </table>
            {subject.assessments.length === 0 && <p className="px-4 py-8 text-center text-[13px] text-[#6a8190]">No assessments yet. {subject.canEdit ? 'Add the first one below (for example “Quiz 1”).' : ''}</p>}
          </div>

          {subject.canEdit && (
            <form onSubmit={submitNew} className="flex flex-wrap items-end gap-3 rounded-2xl border border-[#e3edf2] bg-white p-4">
              <div><label className="block text-[11px] font-semibold uppercase tracking-wide text-[#7a909e] mb-1">New assessment</label>
                <input value={adding.name} onChange={(e) => setAdding({ ...adding, name: e.target.value })} placeholder="e.g. Quiz 2"
                  className="w-48 rounded-lg border border-[#dce7ed] px-3 py-2 text-[13px] outline-none focus:border-[#178466]" /></div>
              <div><label className="block text-[11px] font-semibold uppercase tracking-wide text-[#7a909e] mb-1">Out of</label>
                <input type="number" min="1" value={adding.max} onChange={(e) => setAdding({ ...adding, max: e.target.value })}
                  className="w-24 rounded-lg border border-[#dce7ed] px-3 py-2 text-[13px] outline-none focus:border-[#178466]" /></div>
              <button className="px-3.5 py-2 rounded-xl border border-[#cfe3da] bg-[#f1f9f6] text-[#136a54] text-[12.5px] font-semibold hover:bg-[#e6f4ef] flex items-center gap-1.5"><Plus className="w-3.5 h-3.5" /> Add assessment</button>
            </form>
          )}
        </>
      )}
    </div>
  );
}
