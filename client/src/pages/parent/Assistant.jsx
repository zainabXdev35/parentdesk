import { useEffect } from 'react';
import { Bot, MessageCircle, ShieldCheck, UserRound } from 'lucide-react';
import { Card, PageHeader } from '../../components/ui.jsx';
import { openChat } from '../../components/ChatWidget.jsx';
import { LIVE } from '../../config.js';
import { useSchool } from '../../context/SchoolContext.jsx';
import DemoAssistant from './DemoAssistant.jsx';

// LIVE mode: the chat interface is CHATWOOT'S (the bubble at the bottom right). This page just explains it and opens it.
// DEMO mode (no backend, no Chatwoot): a small built-in demo so the page still shows what the assistant does.
export default function Assistant() {
  const { school } = useSchool();
  useEffect(() => { if (!LIVE || !school?.chatEnabled) return undefined; const t = setTimeout(openChat, 900); return () => clearTimeout(t); }, [school?.chatEnabled]);
  if (!LIVE) return <DemoAssistant />;

  return (
    <>
      <PageHeader title="Ask the school" subtitle="Questions about fees, timings, policies, or your child’s attendance and marks." />
      {school?.chatEnabled ? (
        <Card>
          <div className="flex flex-wrap items-center gap-4">
            <div className="grid h-14 w-14 place-items-center rounded-2xl bg-brand-50 text-brand-600"><MessageCircle size={26} /></div>
            <div className="min-w-0 flex-1"><p className="font-bold">The chat opens in the bubble at the bottom right of this page.</p><p className="text-sm text-slate-500">You can also use it from any page of the portal.</p></div>
            <button className="btn-primary" onClick={openChat}><Bot size={16} /> Open the chat</button>
          </div>
          <ul className="mt-6 grid gap-4 text-sm text-slate-600 sm:grid-cols-3">
            <li className="flex gap-2"><ShieldCheck size={18} className="mt-0.5 shrink-0 text-brand-600" /><span>Answers come only from the school’s own documents and your child’s record, and always say where they come from.</span></li>
            <li className="flex gap-2"><UserRound size={18} className="mt-0.5 shrink-0 text-brand-600" /><span>If the assistant isn’t sure, a staff member takes over the same conversation.</span></li>
            <li className="flex gap-2"><Bot size={18} className="mt-0.5 shrink-0 text-brand-600" /><span>You are signed in, so the assistant knows which children are yours. It will never discuss anyone else’s.</span></li>
          </ul>
        </Card>
      ) : (
        <Card><p className="py-6 text-center text-sm text-slate-500">The chat assistant has not been switched on for your school yet. Please contact the school office.</p></Card>
      )}
    </>
  );
}
