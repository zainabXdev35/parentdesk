import { useCallback, useEffect, useState } from 'react';
import { Building2, Copy, RefreshCw, Trash2 } from 'lucide-react';
import { Badge, Card, PageHeader, StatCard, Toast, useToast } from '../../components/ui.jsx';
import { api } from '../../api.js';

const tone = { trial: 'amber', active: 'green', suspended: 'red' };
const daysLeft = (iso) => (iso ? Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 86400000)) : null);

// PLATFORM CONSOLE: only the ParentDesk owner sees this. Manage every school and hand out invite codes.
export default function Schools() {
  const [schools, setSchools] = useState([]);
  const [invites, setInvites] = useState([]);
  const [plans, setPlans] = useState({});
  const [form, setForm] = useState({ plan: 'trial', trialDays: 14, expiresInDays: 30, note: '' });
  const [fresh, setFresh] = useState(null);
  const [toast, show] = useToast();

  const load = useCallback(async () => {
    try { const [s, i, p] = await Promise.all([api.get('/platform/schools'), api.get('/platform/invites'), api.get('/platform/plans')]); setSchools(s); setInvites(i); setPlans(p); }
    catch (e) { show(e.message); }
  }, [show]);
  useEffect(() => { load(); }, [load]);

  const act = async (fn, msg) => { try { await fn(); await load(); if (msg) show(msg); } catch (e) { show(e.message); } };
  const createInvite = async (e) => {
    e.preventDefault();
    try { const r = await api.post('/platform/invites', { plan: form.plan, trialDays: Number(form.trialDays), expiresInDays: Number(form.expiresInDays) || undefined, note: form.note || undefined }); setFresh(r.code); await load(); }
    catch (err) { show(err.message); }
  };
  const copy = (text) => { navigator.clipboard?.writeText(text); show('Copied'); };

  const counts = { all: schools.length, trial: schools.filter((s) => s.status === 'trial').length, active: schools.filter((s) => s.status === 'active').length, suspended: schools.filter((s) => s.status === 'suspended').length };

  return (
    <>
      <PageHeader title="Platform console" subtitle="Every school on ParentDesk, their plans, and the invite codes that let new schools register.">
        <button className="btn-ghost" onClick={load}><RefreshCw size={15} /> Refresh</button>
      </PageHeader>

      <div className="grid gap-4 sm:grid-cols-4">
        <StatCard label="Schools" value={counts.all} icon={Building2} />
        <StatCard label="On trial" value={counts.trial} icon={Building2} tone="amber" />
        <StatCard label="Active" value={counts.active} icon={Building2} />
        <StatCard label="Suspended" value={counts.suspended} icon={Building2} tone="red" />
      </div>

      <Card title="Invite a school" className="mt-6">
        <form onSubmit={createInvite} className="grid gap-3 sm:grid-cols-5">
          <div><label className="label" htmlFor="ip">Plan</label><select id="ip" className="input" value={form.plan} onChange={(e) => setForm({ ...form, plan: e.target.value })}>{Object.keys(plans).map((p) => <option key={p} value={p}>{plans[p].label}</option>)}</select></div>
          <div><label className="label" htmlFor="td">Trial days (0 = active now)</label><input id="td" type="number" min="0" className="input" value={form.trialDays} onChange={(e) => setForm({ ...form, trialDays: e.target.value })} /></div>
          <div><label className="label" htmlFor="ex">Code valid for (days)</label><input id="ex" type="number" min="1" className="input" value={form.expiresInDays} onChange={(e) => setForm({ ...form, expiresInDays: e.target.value })} /></div>
          <div><label className="label" htmlFor="nt">Note (who is it for?)</label><input id="nt" className="input" placeholder="e.g. City School Gulberg" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /></div>
          <div className="flex items-end"><button className="btn-primary w-full">Create code</button></div>
        </form>
        {fresh && (
          <p className="mt-4 flex flex-wrap items-center gap-3 rounded-xl bg-brand-50 p-3 text-sm">
            New invite code: <b className="font-mono text-base">{fresh}</b>
            <button className="btn-ghost !py-1" onClick={() => copy(fresh)}><Copy size={14} /> Copy</button>
            <span className="text-xs text-slate-500">Send it to the school’s administrator. It works once.</span>
          </p>
        )}
        <div className="mt-4 overflow-x-auto">
          <table className="w-full">
            <thead className="bg-slate-50"><tr>{['Code', 'Plan', 'Note', 'Valid until', 'Status', ''].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-slate-100">
              {invites.map((i) => (
                <tr key={i.code}>
                  <td className="td font-mono text-xs">{i.code}</td><td className="td capitalize">{i.plan}{i.trialDays ? ` · ${i.trialDays}d trial` : ''}</td>
                  <td className="td text-slate-500">{i.note || '—'}</td><td className="td text-slate-500">{i.expiresAt ? new Date(i.expiresAt).toLocaleDateString() : 'no expiry'}</td>
                  <td className="td">{i.used ? <Badge tone="slate">Used</Badge> : <Badge tone="green">Available</Badge>}</td>
                  <td className="td text-right">{!i.used && <button className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600" aria-label={`Delete ${i.code}`} onClick={() => act(() => api.del(`/platform/invites/${i.code}`), 'Invite deleted')}><Trash2 size={15} /></button>}</td>
                </tr>
              ))}
              {!invites.length && <tr><td className="td text-slate-400" colSpan={6}>No invite codes yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title="Schools" pad={false} className="mt-6">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-slate-50"><tr>{['School', 'Administrator', 'Plan', 'Status', 'Students', 'Teachers', 'AI / WhatsApp (month)', ''].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-slate-100">
              {schools.map((s) => (
                <tr key={s.id} className="align-top">
                  <td className="td"><p className="font-semibold">{s.name}</p><p className="text-xs text-slate-400">since {new Date(s.createdAt).toLocaleDateString()}</p></td>
                  <td className="td text-xs text-slate-500">{s.admin?.name}<br />{s.admin?.email}</td>
                  <td className="td"><select aria-label={`Plan for ${s.name}`} className="input !w-32 !py-1.5 text-xs" value={s.plan} onChange={(e) => act(() => api.patch(`/platform/schools/${s.id}`, { plan: e.target.value }), 'Plan updated')}>{Object.keys(plans).map((p) => <option key={p} value={p}>{plans[p].label}</option>)}</select></td>
                  <td className="td"><Badge tone={tone[s.status]}>{s.status}</Badge>{s.status === 'trial' && s.trialEndsAt && <p className="mt-1 text-xs text-slate-400">{daysLeft(s.trialEndsAt)} days left</p>}</td>
                  <td className="td">{s.counts.students} <span className="text-xs text-slate-400">/ {s.limits.students}</span></td>
                  <td className="td">{s.counts.teachers} <span className="text-xs text-slate-400">/ {s.limits.teachers}</span></td>
                  <td className="td text-xs text-slate-500">{s.usage.aiReplies} / {s.usage.whatsapp}</td>
                  <td className="td"><div className="flex flex-wrap justify-end gap-1.5">
                    <button className="btn-ghost !px-2.5 !py-1 text-xs" onClick={() => act(() => api.patch(`/platform/schools/${s.id}`, { extendTrialDays: 7 }), 'Trial extended by 7 days')}>+7 days</button>
                    {s.status === 'active' || s.status === 'trial'
                      ? <button className="btn-danger !px-2.5 !py-1 text-xs" onClick={() => { if (window.confirm(`Suspend ${s.name}? Its staff and parents will be locked out until you reinstate it.`)) act(() => api.patch(`/platform/schools/${s.id}`, { status: 'suspended' }), 'School suspended'); }}>Suspend</button>
                      : <button className="btn-primary !px-2.5 !py-1 text-xs" onClick={() => act(() => api.patch(`/platform/schools/${s.id}`, { status: 'active' }), 'School reinstated')}>Reinstate</button>}
                  </div></td>
                </tr>
              ))}
              {!schools.length && <tr><td className="td py-10 text-center text-slate-400" colSpan={8}>No schools yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </Card>
      <Toast msg={toast} />
    </>
  );
}
