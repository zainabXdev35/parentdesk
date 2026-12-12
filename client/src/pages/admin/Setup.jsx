import { useCallback, useEffect, useState } from 'react';
import { BookOpen, GraduationCap, KeyRound, Plus, Receipt, Trash2, UserPlus, X } from 'lucide-react';
import { Badge, Card, PageHeader, Toast, useToast } from '../../components/ui.jsx';
import Credentials from '../../components/Credentials.jsx';
import { api } from '../../api.js';
import { LIVE, TERM } from '../../config.js';
import { useSchool } from '../../context/SchoolContext.jsx';

const daysLeft = (iso) => Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 86400000));

function Meter({ label, used, max }) {
  const pct = max ? Math.min(100, Math.round((used / max) * 100)) : 0;
  return (
    <div>
      <div className="flex justify-between text-xs"><span className="font-semibold text-slate-600">{label}</span><span className="text-slate-500">{used}{max != null ? ` / ${max}` : ''}</span></div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className={`h-full rounded-full ${pct >= 90 ? 'bg-red-500' : 'bg-brand-500'}`} style={{ width: `${max ? pct : 0}%` }} /></div>
    </div>
  );
}

// First-time setup for a new school: teachers → classes → subjects → students (Students page) → invoices.
export default function Setup() {
  const { school, refresh } = useSchool();
  const [teachers, setTeachers] = useState([]);
  const [classes, setClasses] = useState([]);
  const [cur, setCur] = useState({ subjects: [], classSubjects: [], assessments: [] });
  const [selClass, setSelClass] = useState(null);
  const [toast, show] = useToast();
  const [creds, setCreds] = useState(null);
  const [tForm, setTForm] = useState({ name: '', email: '' });
  const [cForm, setCForm] = useState({ name: '', room: '' });
  const [newSubject, setNewSubject] = useState('');
  const [newTest, setNewTest] = useState({}); // per subject: { name, max }
  const monthEnd = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0);
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const [inv, setInv] = useState({ className: '', term: TERM, amount: '', dueDate: iso(monthEnd) });

  const load = useCallback(async () => {
    try {
      const [t, c, k] = await Promise.all([api.get('/users?role=teacher'), api.get('/classes'), api.get('/curriculum')]);
      setTeachers(t); setClasses(c); setCur(k);
    } catch (e) { show(e.message); }
  }, [show]);
  useEffect(() => { if (LIVE) load(); }, [load]);

  if (!LIVE) return (<><PageHeader title="Setup" /><Card><p className="text-sm text-slate-500">Setup is available when the app is connected to the backend (set <code>VITE_API_URL</code>). Demo mode uses sample data.</p></Card></>);

  const act = async (fn, okMsg) => { try { const r = await fn(); await load(); await refresh(); if (okMsg) show(okMsg(r)); return r; } catch (e) { show(e.message); return undefined; } };
  const cls = classes.find((c) => c.id === selClass) ?? classes[0];

  const addTeacher = async (e) => {
    e.preventDefault();
    const r = await act(() => api.post('/users', { ...tForm, role: 'teacher' }));
    if (r) { setCreds([{ name: r.user.name, email: r.user.email, tempPassword: r.tempPassword }]); setTForm({ name: '', email: '' }); }
  };
  const addClass = async (e) => { e.preventDefault(); await act(() => api.post('/classes', cForm), () => 'Class created'); setCForm({ name: '', room: '' }); };
  const toggleTeacher = (c, tid) => {
    const ids = c.teacherIds.includes(tid) ? c.teacherIds.filter((x) => x !== tid) : [...c.teacherIds, tid];
    act(() => api.patch(`/classes/${c.id}`, { teacherIds: ids }), () => 'Class teachers updated');
  };
  const addSubject = async (e) => { e.preventDefault(); const r = await act(() => api.post('/subjects', { name: newSubject }), () => 'Subject added'); if (r) setNewSubject(''); };
  const csOf = (subjectId) => cur.classSubjects.find((x) => x.classId === cls?.id && x.subjectId === subjectId);
  const testsOf = (subjectId) => cur.assessments.filter((a) => a.classId === cls?.id && a.subjectId === subjectId);
  const generate = async (e) => {
    e.preventDefault();
    await act(() => api.post('/fees/bulk', { ...inv, amount: Number(inv.amount), className: inv.className || undefined }), (r) => `${r.created} invoices created${r.skipped ? `, ${r.skipped} already existed` : ''}`);
  };

  const usage = school?.usage; const counts = school?.counts; const lim = school?.limits;
  return (
    <>
      <PageHeader title="School setup" subtitle="Set up in this order: teachers → classes → subjects → students → invoices." />

      {school && lim && (
        <Card title={`Your plan: ${school.plan[0].toUpperCase() + school.plan.slice(1)}`} className="mb-6"
          action={school.status === 'trial' && school.trialEndsAt ? <Badge tone="amber">Trial · {daysLeft(school.trialEndsAt)} days left</Badge> : <Badge tone="green">Active</Badge>}>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <Meter label="Students" used={counts?.students ?? 0} max={lim.students} />
            <Meter label="Teachers" used={counts?.teachers ?? 0} max={lim.teachers} />
            <Meter label="Documents" used={counts?.documents ?? 0} max={lim.documents} />
            <Meter label="AI replies this month" used={usage?.aiReplies ?? 0} max={lim.aiReplies} />
            <Meter label="WhatsApp this month" used={usage?.whatsapp ?? 0} max={lim.whatsapp} />
          </div>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="1 · Add a teacher" action={<UserPlus size={18} className="text-slate-400" />}>
          <form onSubmit={addTeacher} className="space-y-3">
            <input required className="input" placeholder="Full name" value={tForm.name} onChange={(e) => setTForm({ ...tForm, name: e.target.value })} />
            <input required type="email" className="input" placeholder="Email (their login)" value={tForm.email} onChange={(e) => setTForm({ ...tForm, email: e.target.value })} />
            <button className="btn-primary w-full">Create teacher account</button>
          </form>
          <ul className="mt-4 divide-y divide-slate-100 text-sm">
            {teachers.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div>
                  <span className={`font-semibold ${!t.active ? 'line-through text-slate-400' : ''}`}>{t.name}</span>
                  <span className="ml-2 text-xs text-slate-500">{t.email}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button type="button" className="btn-ghost !px-2 !py-1 text-xs" title="Reset password" onClick={async () => {
                    if (!window.confirm(`Reset password for ${t.name}?`)) return;
                    const r = await act(() => api.post(`/users/${t.id}/reset-password`));
                    if (r) setCreds([{ name: r.user.name, email: r.user.email, tempPassword: r.tempPassword }]);
                  }}><KeyRound size={12} /> Reset</button>
                  <button type="button" className="btn-ghost !px-2 !py-1 text-xs" onClick={() => act(() => api.patch(`/users/${t.id}`, { active: !t.active }), () => t.active ? 'Teacher deactivated' : 'Teacher reactivated')}>
                    {t.active ? 'Deactivate' : 'Activate'}
                  </button>
                </div>
              </li>
            ))}
            {!teachers.length && <li className="py-3 text-slate-400">No teachers yet.</li>}
          </ul>
        </Card>

        <Card title="2 · Classes and class teachers" action={<GraduationCap size={18} className="text-slate-400" />}>
          <form onSubmit={addClass} className="flex gap-2">
            <input required className="input" placeholder="Class name, e.g. 8-A" value={cForm.name} onChange={(e) => setCForm({ ...cForm, name: e.target.value })} />
            <input className="input !w-28" placeholder="Room" value={cForm.room} onChange={(e) => setCForm({ ...cForm, room: e.target.value })} />
            <button className="btn-primary" aria-label="Add class"><Plus size={16} /></button>
          </form>
          <p className="mt-2 text-xs text-slate-500">Class teachers can mark attendance and write comments. Assigning someone to a subject below also gives them the class.</p>
          <ul className="mt-3 space-y-3">
            {classes.map((c) => (
              <li key={c.id} className="rounded-xl bg-slate-50 p-3">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-bold">{c.name}</span>
                  <div className="flex items-center gap-2">
                    <span className="text-slate-500">{c.studentCount} students</span>
                    {c.studentCount === 0 && (
                      <button type="button" aria-label={`Delete ${c.name}`} className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                        onClick={() => { if (window.confirm(`Delete empty class ${c.name}?`)) act(() => api.del(`/classes/${c.id}`), () => 'Class deleted'); }}>
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {teachers.map((t) => (
                    <label key={t.id} className={`cursor-pointer rounded-full border px-3 py-1 text-xs font-semibold ${c.teacherIds.includes(t.id) ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-slate-200 text-slate-500'}`}>
                      <input type="checkbox" className="sr-only" checked={c.teacherIds.includes(t.id)} onChange={() => toggleTeacher(c, t.id)} />{t.name}
                    </label>
                  ))}
                  {!teachers.length && <span className="text-xs text-slate-400">Add a teacher first.</span>}
                </div>
              </li>
            ))}
            {!classes.length && <li className="py-3 text-sm text-slate-400">No classes yet. Add one here, or import students (classes are created automatically).</li>}
          </ul>
        </Card>

        <Card title="3 · Subjects and who teaches them" className="lg:col-span-2" action={<BookOpen size={18} className="text-slate-400" />}>
          <form onSubmit={addSubject} className="flex max-w-md gap-2">
            <input required className="input" placeholder="New subject, e.g. Physics" value={newSubject} onChange={(e) => setNewSubject(e.target.value)} />
            <button className="btn-primary">Add subject</button>
          </form>
          <div className="mt-3 flex flex-wrap gap-2">
            {cur.subjects.map((s) => (
              <span key={s.id} className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
                {s.name}
                <button aria-label={`Delete ${s.name}`} className="text-slate-400 hover:text-red-600" onClick={() => { if (window.confirm(`Delete the subject “${s.name}”?`)) act(() => api.del(`/subjects/${s.id}`), () => 'Subject deleted'); }}><X size={12} /></button>
              </span>
            ))}
            {!cur.subjects.length && <span className="text-sm text-slate-400">No subjects yet. Every school defines its own.</span>}
          </div>

          {classes.length > 0 && cur.subjects.length > 0 && (
            <div className="mt-6">
              <div className="flex flex-wrap gap-2">
                {classes.map((c) => (
                  <button key={c.id} onClick={() => setSelClass(c.id)} className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold ${c.id === cls?.id ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}>{c.name}</button>
                ))}
              </div>
              <div className="mt-3 overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full">
                  <thead className="bg-slate-50"><tr>{['Taught in ' + cls.name, 'Teacher', 'Assessments (out of)'].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {cur.subjects.map((s) => {
                      const cs = csOf(s.id); const tests = testsOf(s.id); const nt = newTest[s.id] || { name: '', max: '20' };
                      return (
                        <tr key={s.id} className="align-top">
                          <td className="td"><label className="flex items-center gap-2 font-semibold">
                            <input type="checkbox" checked={!!cs} onChange={(e) => (e.target.checked
                              ? act(() => api.put('/class-subjects', { classId: cls.id, subjectId: s.id, teacherId: null }))
                              : act(() => api.del(`/class-subjects/${cs.id}`), () => 'Removed from this class'))} />{s.name}</label></td>
                          <td className="td">{cs && (
                            <select className="input !w-44 !py-1.5 text-xs" value={cs.teacherId || ''} aria-label={`Teacher for ${s.name}`}
                              onChange={(e) => act(() => api.put('/class-subjects', { classId: cls.id, subjectId: s.id, teacherId: e.target.value || null }))}>
                              <option value="">No teacher yet</option>{teachers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                            </select>)}</td>
                          <td className="td">{cs && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              {tests.map((a) => (
                                <span key={a.id} className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-700">{a.name} / {a.max}
                                  <button aria-label={`Remove ${a.name}`} className="text-brand-400 hover:text-red-600" onClick={() => { if (window.confirm(`Remove “${a.name}” and its scores?`)) act(() => api.del(`/assessments/${a.id}`)); }}><X size={11} /></button></span>
                              ))}
                              <form className="flex items-center gap-1" onSubmit={async (e) => { e.preventDefault(); if (!nt.name.trim()) return; await act(() => api.post('/assessments', { classId: cls.id, subjectId: s.id, name: nt.name.trim(), max: Number(nt.max) || 100 })); setNewTest({ ...newTest, [s.id]: { name: '', max: '20' } }); }}>
                                <input className="input !w-28 !py-1 text-xs" placeholder="Quiz 1" value={nt.name} onChange={(e) => setNewTest({ ...newTest, [s.id]: { ...nt, name: e.target.value } })} aria-label={`New assessment for ${s.name}`} />
                                <input className="input !w-16 !py-1 text-xs" type="number" min="1" value={nt.max} onChange={(e) => setNewTest({ ...newTest, [s.id]: { ...nt, max: e.target.value } })} aria-label="Maximum marks" />
                                <button className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-50" aria-label="Add assessment"><Plus size={13} /></button>
                              </form>
                            </div>)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="mt-2 text-xs text-slate-500">Teachers can also add assessments themselves from their Marks page. Only the subject’s teacher (or you) can enter its marks.</p>
            </div>
          )}
        </Card>

        <Card title="4 · Generate fee invoices" className="lg:col-span-2" action={<Receipt size={18} className="text-slate-400" />}>
          <form onSubmit={generate} className="grid gap-3 sm:grid-cols-5">
            <select className="input" value={inv.className} onChange={(e) => setInv({ ...inv, className: e.target.value })} aria-label="Class">
              <option value="">Whole school</option>{classes.map((c) => <option key={c.id}>{c.name}</option>)}
            </select>
            <input required className="input" placeholder="Term" value={inv.term} onChange={(e) => setInv({ ...inv, term: e.target.value })} />
            <input required type="number" min="1" className="input" placeholder="Amount (PKR)" value={inv.amount} onChange={(e) => setInv({ ...inv, amount: e.target.value })} />
            <input required type="date" className="input" value={inv.dueDate} onChange={(e) => setInv({ ...inv, dueDate: e.target.value })} />
            <button className="btn-primary">Generate</button>
          </form>
          <p className="mt-3 text-xs text-slate-500">One invoice per student. Running it twice for the same term never creates duplicates. Invoices past their due date automatically show as overdue.</p>
        </Card>
      </div>

      {creds && <Credentials items={creds} title="Teacher account created" onClose={() => setCreds(null)} />}
      <Toast msg={toast} />
    </>
  );
}
