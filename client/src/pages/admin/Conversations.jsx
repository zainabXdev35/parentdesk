import { useState } from 'react';
import { Check, ExternalLink, Loader2, MessageCircle, Pencil, Sparkles } from 'lucide-react';
import { Badge, Card, Empty, PageHeader, Tabs } from '../../components/ui.jsx';
import { useSchool } from '../../context/SchoolContext.jsx';

const REASONS = {
  asked_for_person: 'Asked for a person', no_knowledge: 'Nothing relevant in your documents', quota_reached: 'Monthly AI allowance used up',
  ai_unavailable: 'AI service could not be reached', ai_bad_output: 'AI gave an unusable reply', ungrounded: 'AI answered without a source',
  model_unsure: 'Assistant was not sure', not_in_context: 'Not in your documents', empty_question: 'Empty message',
};
const STATUS = { human: ['amber', 'Needs a person'], bot: ['green', 'Assistant answered'], resolved: ['slate', 'Resolved'] };

function itemsOf(c) {
  if (c.qaItems?.length) return c.qaItems;
  return c.staffReply ? [{ id: null, question: c.question, answer: c.staffReply, learned: !!c.learned }] : [];
}

// The CHAT happens in Chatwoot. This page shows what the assistant did, what needs a person,
// and lets Admins approve human staff answers into the AI Knowledge Base (Option A).
export default function Conversations() {
  const { conversations, school, learnConversation } = useSchool();
  const [tab, setTab] = useState('human');
  const [busyKey, setBusyKey] = useState(null);
  const [editing, setEditing] = useState(null); // { key, convId, itemId, question, answer }

  const waiting = conversations.filter((c) => c.status === 'human').length;
  const pendingLearn = conversations.flatMap((c) => itemsOf(c).filter((q) => !q.learned).map((q) => ({ conv: c, q })));
  const list = conversations.filter((c) => tab === 'all' || c.status === 'human');

  const saveToKB = async (convId, itemId, custom) => {
    const key = `${convId}:${itemId || 'last'}`;
    setBusyKey(key);
    try {
      await learnConversation(convId, { ...(itemId ? { itemId } : {}), ...(custom || {}) });
      setEditing(null);
    } finally {
      setBusyKey(null);
    }
  };

  const renderQaItem = (c, q) => {
    const key = `${c.id}:${q.id || 'last'}`;
    const isEditing = editing?.key === key;
    const isBusy = busyKey === key;
    return (
      <div key={key} className="mt-2 ml-14 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
        {isEditing ? (
          <div className="space-y-2">
            <input className="input text-xs" value={editing.question} onChange={(e) => setEditing((x) => ({ ...x, question: e.target.value }))} placeholder="Question" />
            <textarea className="input text-xs" rows={2} value={editing.answer} onChange={(e) => setEditing((x) => ({ ...x, answer: e.target.value }))} placeholder="Answer to teach the AI" />
            <div className="flex gap-2">
              <button type="button" disabled={isBusy} onClick={() => saveToKB(c.id, q.id, { question: editing.question, answer: editing.answer })} className="btn-primary !py-1.5 text-xs">
                {isBusy ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />} Save to AI Knowledge Base
              </button>
              <button type="button" onClick={() => setEditing(null)} className="btn-ghost !py-1.5 text-xs">Cancel</button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 flex-1 space-y-0.5 text-slate-700">
              {q.question && <p className="truncate"><span className="font-semibold text-slate-900">Q:</span> {q.question}</p>}
              <p><span className="font-semibold text-slate-900">Staff reply:</span> {q.answer}</p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {q.learned ? (
                <Badge tone="green"><Check size={12} /> Learned by AI</Badge>
              ) : (
                <>
                  <button type="button" disabled={isBusy} onClick={() => saveToKB(c.id, q.id)} className="btn-primary !py-1.5 text-xs">
                    {isBusy ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />} Teach AI
                  </button>
                  <button type="button" onClick={() => setEditing({ key, convId: c.id, itemId: q.id, question: q.question || '', answer: q.answer || '' })} className="btn-ghost !py-1.5 text-xs" title="Edit Q&A before saving">
                    <Pencil size={13} /> Edit
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      <PageHeader title="Conversations" subtitle="Chats with parents handled by the assistant. When it cannot answer, it hands the same conversation to your staff in Chatwoot.">
        <Badge tone={school?.chatAutoLearn ? 'brand' : 'slate'}>
          {school?.chatAutoLearn ? 'AI learning: Auto (Option B)' : 'AI learning: Admin approval (Option A)'}
        </Badge>
      </PageHeader>
      {!school?.chatEnabled && <p className="mb-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">Chat is not connected for your school yet, so no conversations will appear. Ask the ParentDesk team to connect it.</p>}
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'human', label: 'Needs a person', count: waiting },
          { value: 'learn', label: 'Teach AI', count: pendingLearn.length },
          { value: 'all', label: 'All conversations', count: conversations.length },
        ]}
      />
      <Card pad={false} className="mt-5">
        {tab === 'learn' ? (
          pendingLearn.length === 0 ? <Empty text="No staff replies waiting to be saved to the AI Knowledge Base." /> : (
            <ul className="divide-y divide-slate-100">
              {pendingLearn.map(({ conv: c, q }) => (
                <li key={`${c.id}:${q.id || 'last'}`} className="px-5 py-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-slate-500">{c.who}{c.role !== 'visitor' ? ` · verified ${c.role}` : ' · not verified'} · {c.at}</p>
                    {c.link && <a className="btn-ghost !py-1 text-xs" href={c.link} target="_blank" rel="noreferrer"><ExternalLink size={13} /> Open in Chatwoot</a>}
                  </div>
                  {renderQaItem(c, q)}
                </li>
              ))}
            </ul>
          )
        ) : list.length === 0 ? <Empty text={tab === 'human' ? 'Nothing is waiting for a person. 🎉' : 'No conversations yet.'} /> : (
          <ul className="divide-y divide-slate-100">
            {list.map((c) => {
              const [tone, label] = STATUS[c.status] || STATUS.bot;
              const items = itemsOf(c);
              return (
                <li key={c.id} className="px-5 py-4">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                    <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-600"><MessageCircle size={19} /></div>
                    <div className="min-w-0 flex-1 basis-64">
                      <p className="truncate text-sm font-semibold">{c.question || '(no question yet)'}</p>
                      <p className="text-xs text-slate-500">{c.who}{c.role !== 'visitor' ? ` · verified ${c.role}` : ' · not verified'} · {c.at}{c.reason ? ` · ${REASONS[c.reason] || c.reason}` : ''}</p>
                    </div>
                    <Badge tone={tone}>{label}</Badge>
                    {c.link && <a className="btn-ghost !py-1.5 text-xs" href={c.link} target="_blank" rel="noreferrer"><ExternalLink size={14} /> Open in Chatwoot</a>}
                  </div>
                  {items.map((q) => renderQaItem(c, q))}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </>
  );
}
