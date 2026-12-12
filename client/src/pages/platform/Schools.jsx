import { useCallback, useEffect, useState } from 'react';
import { Building2, Copy, MessageCircle, RefreshCw, Trash2 } from 'lucide-react';
import { Badge, Card, Modal, PageHeader, StatCard, Toast, useToast } from '../../components/ui.jsx';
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
  const [chatFor, setChatFor] = useState(null);
  const [cf, setCf] = useState({ accountId: '', websiteToken: '', hmacToken: '', botToken: '', baseUrl: '', publicUrl: '' });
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
  const openChat = (s) => { setChatFor(s); setCf({ accountId: s.chat?.accountId || '', websiteToken: '', hmacToken: '', botToken: '', baseUrl: s.chat?.baseUrl || '', publicUrl: s.chat?.publicUrl || '' }); };
  const saveChat = async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(Object.entries(cf).filter(([, v]) => v.trim() !== '')); // blank = leave as it is (tokens are write-only)
    try { await api.patch(`/platform/schools/${chatFor.id}/chat`, body); setChatFor(null); await load(); show('Chat settings saved'); } catch (er) { show(er.message); }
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
            <thead className="bg-slate-50"><tr>{['School', 'Administrator', 'Plan', 'Status', 'Students', 'Teachers', 'AI / WhatsApp (month)', 'Chat', ''].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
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
                  <td className="td"><button className="btn-ghost !px-2.5 !py-1 text-xs" onClick={() => openChat(s)}><MessageCircle size={13} /> {s.chat?.configured ? 'Connected' : 'Connect'}</button></td>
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
      {chatFor && (
        <Modal title={`Chat settings: ${chatFor.name}`} onClose={() => setChatFor(null)}>
          <form onSubmit={saveChat} className="space-y-3">
            <p className="rounded-xl bg-slate-50 p-3 text-xs leading-relaxed text-slate-600">Values come from this school’s Chatwoot workspace (see <code>docs/CHATWOOT_SETUP.md</code>). Secrets are <b>write-only</b>: once saved they are never shown again. Leave a box empty to keep what is saved.</p>
            <div><label className="label" htmlFor="cf1">Chatwoot account number</label><input id="cf1" className="input" placeholder="1" value={cf.accountId} onChange={(e) => setCf({ ...cf, accountId: e.target.value })} /></div>
            <div><label className="label" htmlFor="cf2">Website inbox token {chatFor.chat?.configured && <span className="normal-case text-slate-400">(saved)</span>}</label><input id="cf2" className="input font-mono" autoComplete="off" value={cf.websiteToken} onChange={(e) => setCf({ ...cf, websiteToken: e.target.value })} /></div>
            <div><label className="label" htmlFor="cf3">Inbox identity-validation (HMAC) token {chatFor.chat?.configured && <span className="normal-case text-slate-400">(saved)</span>}</label><input id="cf3" type="password" className="input font-mono" autoComplete="off" value={cf.hmacToken} onChange={(e) => setCf({ ...cf, hmacToken: e.target.value })} /></div>
            <div><label className="label" htmlFor="cf4">Agent bot token (only if this school has its own bot) {chatFor.chat?.hasBotToken && <span className="normal-case text-slate-400">(saved)</span>}</label><input id="cf4" type="password" className="input font-mono" autoComplete="off" value={cf.botToken} onChange={(e) => setCf({ ...cf, botToken: e.target.value })} /></div>
            <div><label className="label" htmlFor="cf5">Chatwoot server URL (optional override)</label><input id="cf5" className="input" placeholder="https://chatwoot.example.com" value={cf.baseUrl} onChange={(e) => setCf({ ...cf, baseUrl: e.target.value })} /></div>
            <div><label className="label" htmlFor="cf6">Chatwoot public widget URL (optional override)</label><input id="cf6" className="input" placeholder="https://chatwoot.example.com" value={cf.publicUrl} onChange={(e) => setCf({ ...cf, publicUrl: e.target.value })} /></div>
            <div className="flex justify-end gap-2 pt-1"><button type="button" className="btn-ghost" onClick={() => setChatFor(null)}>Cancel</button><button className="btn-primary">Save</button></div>
          </form>
        </Modal>
      )}
      <Toast msg={toast} />
    </>
  );
}
