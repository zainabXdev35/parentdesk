import { useState } from 'react';
import { ExternalLink, MessageCircle } from 'lucide-react';
import { Badge, Card, Empty, PageHeader, Tabs } from '../../components/ui.jsx';
import { useSchool } from '../../context/SchoolContext.jsx';

const REASONS = {
  asked_for_person: 'Asked for a person', no_knowledge: 'Nothing relevant in your documents', quota_reached: 'Monthly AI allowance used up',
  ai_unavailable: 'AI service could not be reached', ai_bad_output: 'AI gave an unusable reply', ungrounded: 'AI answered without a source',
  model_unsure: 'Assistant was not sure', not_in_context: 'Not in your documents', empty_question: 'Empty message',
};
const STATUS = { human: ['amber', 'Needs a person'], bot: ['green', 'Assistant answered'], resolved: ['slate', 'Resolved'] };

// The CHAT happens in Chatwoot. This page only shows what the assistant did, so you can see what needs a person.
export default function Conversations() {
  const { conversations, school } = useSchool();
  const [tab, setTab] = useState('human');
  const waiting = conversations.filter((c) => c.status === 'human').length;
  const list = conversations.filter((c) => tab === 'all' || c.status === 'human');

  return (
    <>
      <PageHeader title="Conversations" subtitle="Chats with parents handled by the assistant. When it cannot answer, it hands the same conversation to your staff in Chatwoot." />
      {!school?.chatEnabled && <p className="mb-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">Chat is not connected for your school yet, so no conversations will appear. Ask the ParentDesk team to connect it.</p>}
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'human', label: 'Needs a person', count: waiting }, { value: 'all', label: 'All conversations', count: conversations.length }]} />
      <Card pad={false} className="mt-5">
        {list.length === 0 ? <Empty text={tab === 'human' ? 'Nothing is waiting for a person. 🎉' : 'No conversations yet.'} /> : (
          <ul className="divide-y divide-slate-100">
            {list.map((c) => { const [tone, label] = STATUS[c.status] || STATUS.bot; return (
              <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-4">
                <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-600"><MessageCircle size={19} /></div>
                <div className="min-w-0 flex-1 basis-64">
                  <p className="truncate text-sm font-semibold">{c.question || '(no question yet)'}</p>
                  <p className="text-xs text-slate-500">{c.who}{c.role !== 'visitor' ? ` · verified ${c.role}` : ' · not verified'} · {c.at}{c.reason ? ` · ${REASONS[c.reason] || c.reason}` : ''}</p>
                </div>
                <Badge tone={tone}>{label}</Badge>
                {c.link && <a className="btn-ghost !py-1.5 text-xs" href={c.link} target="_blank" rel="noreferrer"><ExternalLink size={14} /> Open in Chatwoot</a>}
              </li>); })}
          </ul>
        )}
      </Card>
    </>
  );
}
