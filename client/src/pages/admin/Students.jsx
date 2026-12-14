import { useMemo, useRef, useState } from 'react';
import { Pencil, Plus, Search, Trash2, Upload } from 'lucide-react';
import { Badge, Card, Empty, Modal, PageHeader, Toast, useToast } from '../../components/ui.jsx';
import Credentials from '../../components/Credentials.jsx';
import { useSchool } from '../../context/SchoolContext.jsx';
import { LIVE, MONTH, TODAY, YEAR } from '../../config.js';
import { fmtPct } from '../../utils/scoring.js';

// attendance % from the shared attendance history (weekdays up to today, unmarked past days = present)
function attPct(s) {
  let p = 0, tot = 0;
  for (let d = 1; d <= TODAY; d++) {
    const dow = new Date(YEAR, MONTH, d).getDay();
    if (dow === 0 || dow === 6) continue;
    const c = s.history?.[d];
    if (d === TODAY && !c) continue;
    tot += 1; if (c !== 'A') p += 1;
  }
  return tot ? Math.round((p / tot) * 100) : 100;
}

export default function Students() {
  const { allStudents, classes, addStudent, updateStudent, deleteStudent, importStudents } = useSchool();
  const blank = { name: '', classId: classes[0]?.id ?? '', parent: '', phone: '', email: '' };
  const [q, setQ] = useState('');
  const [cls, setCls] = useState('all');
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(blank);
  const [creds, setCreds] = useState(null);
  const [toast, show] = useToast();
  const fileRef = useRef();

  const list = useMemo(() => allStudents.filter((s) =>
    (cls === 'all' || s.classId === cls) && (s.name + s.parent).toLowerCase().includes(q.toLowerCase())), [allStudents, q, cls]);

  const add = async (e) => {
    e.preventDefault();
    const r = await addStudent(form);
    if (!r) return;
    setAdding(false); setForm(blank);
    show('Student added. Teacher and parent views updated.');
    if (r.credentials?.length) setCreds(r.credentials);
  };

  const saveEdit = async (e) => {
    e.preventDefault();
    const ok = await updateStudent(editing.id, {
      name: editing.name,
      className: editing.classId,
      parentName: editing.parent,
      parentPhone: editing.phone,
    });
    if (ok !== false) { setEditing(null); show('Student updated.'); }
  };

  const removeStudent = async (s) => {
    if (!window.confirm(`Delete ${s.name}? Their attendance, scores and fee records will also be removed.`)) return;
    const ok = await deleteStudent(s.id);
    if (ok !== false) show(`Removed ${s.name}`);
  };

  // LIVE: the CSV file goes to the server. DEMO: parsed here. Columns: name, class, parent, phone, email
  const importCsv = async (e) => {
    const file = e.target.files[0]; e.target.value = ''; if (!file) return;
    let rows = file;
    if (!LIVE) {
      const [head, ...lines] = (await file.text()).trim().split(/\r?\n/);
      const cols = head.split(',').map((c) => c.trim().toLowerCase());
      rows = lines.filter(Boolean).map((l) => {
        const v = l.split(',').map((x) => x.trim()); const g = (k) => v[cols.indexOf(k)] ?? '';
        return { name: g('name'), classId: g('class'), parent: g('parent'), phone: g('phone'), email: g('email') };
      });
    }
    const r = await importStudents(rows);
    if (!r) return;
    show(`Imported ${r.added} students${r.skipped ? `, skipped ${r.skipped}` : ''}`);
    if (r.errors?.length) show(`Skipped: ${r.errors.slice(0, 2).map((x) => `row ${x.row}: ${x.message}`).join(' · ')}`);
    if (r.credentials?.length) setCreds(r.credentials);
  };

  return (
    <>
      <PageHeader title="Students" subtitle={`${allStudents.length} students on record · shared live with teachers and parents`}>
        <input ref={fileRef} type="file" accept=".csv" hidden onChange={importCsv} />
        <button className="btn-ghost" onClick={() => fileRef.current.click()}><Upload size={16} /> Import CSV</button>
        <button className="btn-primary" onClick={() => setAdding(true)}><Plus size={16} /> Add student</button>
      </PageHeader>

      <Card pad={false}>
        <div className="flex flex-wrap gap-3 border-b border-slate-100 p-4">
          <div className="relative min-w-[200px] flex-1">
            <Search size={16} className="absolute left-3 top-3 text-slate-400" />
            <input className="input !pl-9" placeholder="Search student or parent…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <select className="input !w-auto" value={cls} onChange={(e) => setCls(e.target.value)}>
            <option value="all">All classes</option>
            {classes.map((c) => <option key={c.id}>{c.id}</option>)}
          </select>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-slate-50"><tr>{['Student', 'Class', 'Parent / Guardian', 'Phone', 'Absences', 'Attendance', 'Avg', ...(LIVE ? [''] : [])].map((h, i) => <th key={i} className="th">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-slate-100">
              {list.map((s) => { const a = attPct(s); return (
                <tr key={s.id} className="hover:bg-slate-50/60">
                  <td className="td"><div className="flex items-center gap-3">
                    <div className={`grid h-9 w-9 place-items-center rounded-full text-xs font-bold text-white ${s.avatarBg}`}>{s.initials}</div>
                    <span className="font-semibold">{s.name}</span></div></td>
                  <td className="td">{s.classId}</td>
                  <td className="td">{s.parent}</td>
                  <td className="td text-slate-500">{s.phone}</td>
                  <td className="td">{s.absences >= 3 ? <Badge tone="red">{s.absences} · flagged</Badge> : s.absences}</td>
                  <td className="td"><Badge tone={a >= 90 ? 'green' : a >= 80 ? 'amber' : 'red'}>{a}%</Badge></td>
                  <td className="td text-slate-500">{fmtPct(s.avg)}</td>
                  {LIVE && (
                    <td className="td text-right whitespace-nowrap">
                      <button type="button" onClick={() => setEditing({ id: s.id, name: s.name, classId: s.classId, parent: s.parent, phone: s.phone })} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label={`Edit ${s.name}`}><Pencil size={15} /></button>
                      <button type="button" onClick={() => removeStudent(s)} className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600" aria-label={`Delete ${s.name}`}><Trash2 size={15} /></button>
                    </td>
                  )}
                </tr>); })}
            </tbody>
          </table>
          {!list.length && <Empty text={allStudents.length ? 'No students match your search.' : 'No students yet. Add one, or import a CSV (columns: name, class, parent, phone, email).'} />}
        </div>
      </Card>

      {adding && (
        <Modal title="Add student" onClose={() => setAdding(false)}>
          <form onSubmit={add} className="space-y-4">
            <div><label className="label">Full name</label><input required className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
            <div className="grid grid-cols-2 gap-4">
              <div><label className="label">Class</label>
                <input required list="class-options" className="input" placeholder="e.g. 8-A" value={form.classId} onChange={(e) => setForm({ ...form, classId: e.target.value })} />
                <datalist id="class-options">{classes.map((c) => <option key={c.id} value={c.id} />)}</datalist></div>
              <div><label className="label">Parent phone</label><input className="input" placeholder="+92 3xx xxxxxxx" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
            </div>
            <div><label className="label">Parent / guardian</label><input required className="input" value={form.parent} onChange={(e) => setForm({ ...form, parent: e.target.value })} /></div>
            {LIVE && <div><label className="label">Parent email (creates their login)</label><input type="email" className="input" placeholder="parent@example.com" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>}
            <div className="flex justify-end gap-2 pt-2"><button type="button" className="btn-ghost" onClick={() => setAdding(false)}>Cancel</button><button className="btn-primary">Save student</button></div>
          </form>
        </Modal>
      )}
      {editing && (
        <Modal title="Edit student" onClose={() => setEditing(null)}>
          <form onSubmit={saveEdit} className="space-y-4">
            <div><label className="label">Full name</label><input required className="input" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} /></div>
            <div className="grid grid-cols-2 gap-4">
              <div><label className="label">Class</label>
                <input required list="class-options" className="input" value={editing.classId} onChange={(e) => setEditing({ ...editing, classId: e.target.value })} /></div>
              <div><label className="label">Parent phone</label><input className="input" value={editing.phone} onChange={(e) => setEditing({ ...editing, phone: e.target.value })} /></div>
            </div>
            <div><label className="label">Parent / guardian</label><input className="input" value={editing.parent} onChange={(e) => setEditing({ ...editing, parent: e.target.value })} /></div>
            <div className="flex justify-end gap-2 pt-2"><button type="button" className="btn-ghost" onClick={() => setEditing(null)}>Cancel</button><button className="btn-primary">Save changes</button></div>
          </form>
        </Modal>
      )}
      {creds && <Credentials items={creds} title="Parent accounts created" onClose={() => setCreds(null)} />}
      <Toast msg={toast} />
    </>
  );
}
