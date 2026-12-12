import { useCallback, useEffect, useState } from 'react';
import { Bot, CheckCircle2, CircleAlert, FileText, Send, ShieldCheck, UserRound } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Badge, Card, PageHeader } from '../../components/ui.jsx';
import { api } from '../../api.js';
import { LIVE } from '../../config.js';

const REASONS = { asked_for_person: 'The user asked for a person', no_knowledge: 'Nothing relevant found in the documents', quota_reached: 'The monthly AI allowance is used up', ai_unavailable: 'The AI service could not be reached', ai_bad_output: 'The AI gave an unusable reply', ungrounded: 'The AI answered without citing a source', model_unsure: 'The assistant was not sure', not_in_context: 'Not in the documents' };
const Row = ({ ok, label, hint }) => (
  <li className="flex items-start gap-2.5 py-2 text-sm">
    {ok ? <CheckCircle2 size={17} className="mt-0.5 shrink-0 text-brand-600" /> : <CircleAlert size={17} className="mt-0.5 shrink-0 text-amber-500" />}
    <span><span className="font-semibold">{label}</span>{!ok && hint && <span className="block text-xs text-slate-500">{hint}</span>}</span>
  </li>
);

// Shows what is connected and lets an admin TRY the assistant right here, without Chatwoot.
export default function AssistantAdmin() {
  const [st, setSt] = useState(null);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('Fee kab due hai?');
  const [as, setAs] = useState('visitor');
  const [parentId, setParentId] = useState('');
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState(null);

  const load = useCallback(() => api.get('/chat/status').then(setSt).catch((e) => setErr(e.message)), []);
  useEffect(() => { if (LIVE) load(); }, [load]);

  if (!LIVE) return (<><PageHeader title="AI assistant" /><Card><p className="text-sm text-slate-500">The assistant console is available when the app is connected to the backend (set <code>VITE_API_URL</code>).</p></Card></>);
  if (err) return (<><PageHeader title="AI assistant" /><Card><p className="text-sm text-red-600">{err}</p></Card></>);
  if (!st) return <p className="py-20 text-center text-sm text-slate-400">Loading…</p>;

  const ask = async (e) => {
    e.preventDefault(); setBusy(true); setRes(null);
    try { setRes(await api.post('/chat/test', { question: q, as, parentId: as === 'parent' ? parentId || st.parents[0]?.id : undefined })); await load(); }
    catch (er) { setRes({ error: er.message }); } finally { setBusy(false); }
  };
  const d = st.documents; const mock = st.ai.provider === 'mock';

  return (
    <>
      <PageHeader title="AI assistant" subtitle="What is connected, and a place to try the assistant before parents do." />
      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="AI engine">
          <p className="text-sm"><b className="capitalize">{st.ai.provider}</b>{st.ai.model ? ` · ${st.ai.model}` : ''}</p>
          <p className="mt-1 text-xs text-slate-500">Embeddings: {st.ai.embeddingModel}</p>
          {st.ai.error && <p className="mt-2 text-xs text-red-600">{st.ai.error}</p>}
          {mock && <p className="mt-3 rounded-xl bg-amber-50 p-3 text-xs leading-relaxed text-amber-900">Using the <b>offline stand-in</b>: answers are simple sentence matches. To use real Gemini, set <code>LLM_PROVIDER=gemini</code> and <code>GEMINI_API_KEY</code> on the server.</p>}
          <div className="mt-4"><div className="flex justify-between text-xs"><span className="font-semibold text-slate-600">AI replies this month</span><span className="text-slate-500">{st.usage.aiReplies}{st.usage.limit != null ? ` / ${st.usage.limit}` : ''}</span></div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-brand-500" style={{ width: `${st.usage.limit ? Math.min(100, (st.usage.aiReplies / st.usage.limit) * 100) : 0}%` }} /></div></div>
        </Card>

        <Card title="Knowledge" action={<Link to="/admin/documents" className="text-xs font-semibold text-brand-600">Manage</Link>}>
          <ul className="divide-y divide-slate-100">
            <Row ok={d.ready > 0} label={`${d.ready} document${d.ready === 1 ? '' : 's'} read`} hint="Upload your handbook and fee policy in the Knowledge base." />
            <Row ok={d.ready > 0 && d.searchable === d.ready} label={`${d.searchable} searchable by the AI${d.indexing ? ` (${d.indexing} indexing…)` : ''}`} hint={d.errors ? `${d.errors} document(s) failed to index. Open the Knowledge base and press Retry.` : 'Documents become searchable a few seconds after upload.'} />
          </ul>
        </Card>

        <Card title="Chat connection (Chatwoot)">
          <ul className="divide-y divide-slate-100">
            <Row ok={st.chat.widgetReady} label="Chat bubble for logged-in people" hint="The platform owner connects your Chatwoot workspace in the Platform console." />
            <Row ok={st.chat.botReady} label="Assistant can reply in Chatwoot" hint="Needs the bot token, Chatwoot address and your account number." />
            <Row ok={st.chat.webhookTokenSet} label="Server accepts Chatwoot messages" hint="Set CHATWOOT_WEBHOOK_TOKEN on the server." />
          </ul>
          {st.chat.baseUrl && <p className="mt-2 text-xs text-slate-500">{st.chat.baseUrl}{st.chat.accountId ? ` · account ${st.chat.accountId}` : ''}</p>}
        </Card>

        <Card title="Try the assistant" className="lg:col-span-3" action={<Badge tone="slate">Counts towards your monthly AI replies</Badge>}>
          <form onSubmit={ask} className="grid gap-3 md:grid-cols-[1fr_12rem_auto]">
            <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type a parent’s question…" aria-label="Question" />
            <select className="input" value={as} onChange={(e) => setAs(e.target.value)} aria-label="Ask as">
              <option value="visitor">Ask as: a visitor</option><option value="parent">Ask as: a parent</option><option value="teacher">Ask as: a teacher</option><option value="admin">Ask as: an admin</option>
            </select>
            <button className="btn-primary" disabled={busy || !q.trim()}><Send size={15} /> {busy ? 'Thinking…' : 'Ask'}</button>
            {as === 'parent' && (
              <select className="input md:col-span-2" value={parentId || st.parents[0]?.id || ''} onChange={(e) => setParentId(e.target.value)} aria-label="Which parent">
                {st.parents.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                {!st.parents.length && <option value="">No parents in this school yet</option>}
              </select>
            )}
          </form>
          <p className="mt-2 text-xs text-slate-500">Visitors see only parent-audience documents. Parents also get their own children’s record. Teachers and admins see more documents. Try: “Has my fee been paid?” as a visitor, then as a parent.</p>

          {res && (
            <div className="mt-5 rounded-2xl border border-slate-200 p-5" aria-live="polite">
              {res.error ? <p className="text-sm text-red-600">{res.error}</p> : (<>
                <div className="flex flex-wrap items-center gap-2">
                  {res.needsHuman ? <Badge tone="amber"><UserRound size={12} /> Handed to a person</Badge> : <Badge tone="green"><Bot size={12} /> Answered</Badge>}
                  {res.needsHuman && <span className="text-xs text-slate-500">Reason: {REASONS[res.reason] || res.reason}</span>}
                </div>
                <p className="mt-3 text-sm leading-relaxed">{res.answer}</p>
                {res.sources?.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {res.sources.map((s, i) => <span key={i} className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${s.kind === 'record' ? 'bg-sky-50 text-sky-800 ring-sky-200' : 'bg-brand-50 text-brand-800 ring-brand-200'}`}>{s.kind === 'record' ? <ShieldCheck size={11} /> : <FileText size={11} />}{s.title}{s.page ? ` · page ${s.page}` : ''}</span>)}
                  </div>
                )}
              </>)}
            </div>
          )}
        </Card>
      </div>
    </>
  );
}
