import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, Check, FileText, MessageCircle, School, ShieldCheck } from 'lucide-react';
import { LIVE } from '../config.js';

// The first page. Instead of describing the product, it lets the visitor use it:
//   1) a parent chat they drive, 2) a teacher tap that notifies parent and admin, 3) a calculator on their own numbers.
// Everything here is SAMPLE content about a fictional school; the page says so.

const QUESTIONS = [
  { q: 'Fee kab due hai?', a: 'Monthly fee is due by the 10th. If it is not paid by the 15th, a late charge of PKR 500 is added.', kind: 'doc', source: 'Fee Policy · page 1' },
  { q: 'What are the school timings?', a: 'Winter timings are 8:30 AM to 2:00 PM, Monday to Friday. On Fridays the school closes at 12:30 PM for prayers.', kind: 'doc', source: 'Winter Timetable · page 1' },
  { q: 'Is there a sibling discount?', a: 'Yes. The second child gets 10% off tuition and the third gets 15%. It does not apply to annual charges.', kind: 'doc', source: 'Fee Policy · page 2' },
  { q: 'Mera beta aaj absent kyun mark hua?', a: 'Ali Khan (Class 8-A) was marked absent today at 8:12 AM by Ms. Ayesha. If this is a mistake, tell me and I will ask the teacher to correct it.', kind: 'record', source: 'Your child’s record. Only you can see this.' },
  { q: 'Can I get a school bus pass?', a: 'I could not find this in the school’s documents, so I have passed your question to the front office. They will reply right here.', kind: 'handoff', source: 'Passed to a person' },
];

function Bubble({ m }) {
  if (m.from === 'me') return <div className="animate-rise ml-auto max-w-[82%] rounded-2xl rounded-tr-sm bg-[#d6f1e3] px-3.5 py-2 text-[13.5px] leading-snug text-ink">{m.text}</div>;
  const tag = { doc: { icon: FileText, cls: 'bg-brand-50 text-brand-800 ring-brand-200' }, record: { icon: ShieldCheck, cls: 'bg-sky-50 text-sky-800 ring-sky-200' }, handoff: { icon: Bell, cls: 'bg-amber-50 text-amber-800 ring-amber-200' } }[m.kind];
  return (
    <div className="animate-rise max-w-[88%]">
      <div className="rounded-2xl rounded-tl-sm bg-white px-3.5 py-2 text-[13.5px] leading-snug text-ink shadow-sm">{m.text}</div>
      {tag && <span className={`mt-1.5 inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${tag.cls}`}><tag.icon size={11} />{m.source}</span>}
    </div>
  );
}

function ChatDemo() {
  const [msgs, setMsgs] = useState([{ from: 'bot', text: 'Assalam-o-Alaikum! Ask me anything about Bright Future School.' }]);
  const [used, setUsed] = useState([]);
  const [busy, setBusy] = useState(false);
  const box = useRef(null);
  useEffect(() => { box.current?.scrollTo({ top: box.current.scrollHeight, behavior: 'smooth' }); }, [msgs, busy]);

  const ask = (item) => {
    if (busy) return;
    setUsed((u) => [...u, item.q]); setBusy(true);
    setMsgs((m) => [...m, { from: 'me', text: item.q }]);
    setTimeout(() => { setMsgs((m) => [...m, { from: 'bot', text: item.a, kind: item.kind, source: item.source }]); setBusy(false); }, 950);
  };
  const left = QUESTIONS.filter((x) => !used.includes(x.q));
  const reset = () => { setMsgs(msgs.slice(0, 1)); setUsed([]); };

  return (
    <figure className="mx-auto w-[19.5rem] sm:w-[21.5rem]">
      <div className="rounded-[2.4rem] bg-ink p-2.5 shadow-[0_30px_60px_-20px_rgba(12,59,48,0.55)]">
        <div className="overflow-hidden rounded-[1.9rem] bg-[#e7efe9]">
          <div className="flex items-center gap-3 bg-brand-700 px-4 py-3 text-white">
            <div className="grid h-9 w-9 place-items-center rounded-full bg-white/15 text-xs font-bold">BF</div>
            <div className="leading-tight"><p className="text-sm font-bold">Bright Future School</p><p className="text-[11px] text-brand-100"><span className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-emerald-300" />answers parents, any hour</p></div>
          </div>
          <div ref={box} aria-live="polite" className="flex h-[22rem] flex-col gap-2.5 overflow-y-auto px-3 py-4">
            {msgs.map((m, i) => <Bubble key={i} m={m} />)}
            {busy && <div className="flex w-14 items-center justify-center gap-1 rounded-2xl rounded-tl-sm bg-white py-3 shadow-sm" aria-label="typing">{[0, 1, 2].map((d) => <i key={d} className="dot-blink h-1.5 w-1.5 rounded-full bg-slate-400" style={{ animationDelay: `${d * 160}ms` }} />)}</div>}
          </div>
          <div className="border-t border-slate-200 bg-white px-3 py-3">
            {left.length ? (
              <>
                <p className="mb-2 text-[11px] font-semibold text-slate-500">Tap a question a parent might send</p>
                <div className="flex flex-wrap gap-1.5">{left.map((x) => <button key={x.q} onClick={() => ask(x)} disabled={busy} className="rounded-full border border-brand-200 bg-brand-50 px-3 py-1.5 text-left text-[12px] font-semibold text-brand-800 transition hover:bg-brand-100 disabled:opacity-50">{x.q}</button>)}</div>
              </>
            ) : <button onClick={reset} className="w-full rounded-xl bg-brand-50 py-2 text-sm font-semibold text-brand-800 hover:bg-brand-100">Start the conversation again</button>}
          </div>
        </div>
      </div>
      <figcaption className="mt-4 text-center text-xs text-slate-500">A sample conversation about a fictional school. The real assistant answers from your own documents.</figcaption>
    </figure>
  );
}

function AbsenceScene() {
  const [marked, setMarked] = useState(false);
  const [parentSees, setParentSees] = useState(false);
  const tap = () => { setMarked(true); setTimeout(() => setParentSees(true), 650); };
  const reset = () => { setMarked(false); setParentSees(false); };

  const panel = 'rounded-2xl border border-slate-200 bg-white p-5 shadow-sm';
  return (
    <div>
      <div className="grid items-stretch gap-4 md:grid-cols-[1fr_auto_1fr_auto_1fr]">
        <div className={panel}>
          <p className="text-sm font-bold">Teacher’s screen <span className="font-normal text-slate-500">Class 8-A</span></p>
          <ul className="mt-3 divide-y divide-slate-100 text-sm">
            {['Sara Ahmed', 'Zoya Malik', 'Hamza Butt'].map((n) => (
              <li key={n} className="flex items-center justify-between py-2.5">
                <span>{n}</span>
                {n !== 'Zoya Malik' ? <span className="rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-semibold text-brand-700">Present</span>
                  : marked ? <span className="rounded-full bg-red-50 px-2.5 py-0.5 text-xs font-semibold text-red-700">Absent</span>
                  : <button onClick={tap} className="rounded-full border border-slate-300 px-3 py-1 text-xs font-semibold hover:border-red-300 hover:bg-red-50 hover:text-red-700">Mark absent</button>}
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-slate-500">{marked ? 'Saved. That one tap was all the teacher had to do.' : 'Try it: tap “Mark absent” next to Zoya.'}</p>
        </div>

        <div className="hidden items-center text-slate-300 md:flex" aria-hidden="true"><svg width="34" height="12" viewBox="0 0 34 12"><path d="M0 6h30m0 0-5-5m5 5-5 5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg></div>

        <div className={panel}>
          <p className="text-sm font-bold">Parent’s WhatsApp</p>
          <div className="mt-3 min-h-[8.5rem] rounded-xl bg-[#e7efe9] p-3">
            {parentSees ? (
              <div className="animate-rise max-w-[92%] rounded-2xl rounded-tl-sm bg-white px-3 py-2 text-[13px] leading-snug shadow-sm">
                Zoya was marked absent today. Reply here if this is a mistake.
                <span className="mt-1 block text-right text-[10.5px] text-slate-400">8:12 AM</span>
              </div>
            ) : <p className="pt-10 text-center text-xs text-slate-400">No new messages</p>}
          </div>
          <p className="mt-3 text-xs text-slate-500">{parentSees ? 'Delivered within seconds, with no phone call.' : 'Waiting…'}</p>
        </div>

        <div className="hidden items-center text-slate-300 md:flex" aria-hidden="true"><svg width="34" height="12" viewBox="0 0 34 12"><path d="M0 6h30m0 0-5-5m5 5-5 5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg></div>

        <div className={panel}>
          <p className="text-sm font-bold">Administrator’s dashboard</p>
          <dl className="mt-3 space-y-3 text-sm">
            <div className="flex justify-between"><dt className="text-slate-500">Class 8-A attendance</dt><dd className={`font-semibold ${marked ? 'text-brand-700' : 'text-amber-600'}`}>{marked ? 'Marked' : 'Waiting for teacher'}</dd></div>
            <div className="flex justify-between"><dt className="text-slate-500">Absent today</dt><dd className="font-semibold">{marked ? 1 : 0}</dd></div>
            <div>
              <div className="flex justify-between"><dt className="text-slate-500">Zoya’s absences</dt><dd className="font-semibold">{marked ? 1 : 0} of 3</dd></div>
              <div className="mt-1.5 flex gap-1.5">{[0, 1, 2].map((i) => <i key={i} className={`h-1.5 flex-1 rounded-full ${i < (marked ? 1 : 0) ? 'bg-amber-400' : 'bg-slate-100'}`} />)}</div>
              <p className="mt-1.5 text-xs text-slate-500">At three, the administrator is alerted automatically.</p>
            </div>
          </dl>
        </div>
      </div>
      {marked && <button onClick={reset} className="mt-4 text-sm font-semibold text-brand-700 underline underline-offset-4">Try it again</button>}
    </div>
  );
}

function Calculator() {
  const [students, setStudents] = useState(500);
  const [msgs, setMsgs] = useState(2);
  const [mins, setMins] = useState(3);
  const [share, setShare] = useState(60);
  const hours = Math.round((students * msgs * mins * (share / 100)) / 60);
  const row = (id, label, value, set, min, max, step, fmt) => (
    <div>
      <label htmlFor={id} className="flex justify-between text-sm font-semibold"><span>{label}</span><output className="text-brand-700">{fmt(value)}</output></label>
      <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={(e) => set(Number(e.target.value))} className="mt-2 w-full accent-brand-600" />
    </div>
  );
  return (
    <div className="grid gap-8 md:grid-cols-[1.1fr_1fr] md:items-center">
      <div className="space-y-6">
        {row('c1', 'Students in your school', students, setStudents, 100, 3000, 50, (v) => v.toLocaleString())}
        {row('c2', 'Questions per student, per month', msgs, setMsgs, 1, 8, 1, (v) => v)}
        {row('c3', 'Minutes your staff spend on each', mins, setMins, 1, 10, 1, (v) => `${v} min`)}
        {row('c4', 'Share the assistant can answer by itself', share, setShare, 20, 90, 5, (v) => `${v}%`)}
      </div>
      <div className="rounded-3xl bg-brand-900 p-8 text-white">
        <p className="text-sm text-brand-200">Staff time handed back each month</p>
        <p className="mt-2 font-display text-6xl font-extrabold leading-none">{hours.toLocaleString()}<span className="ml-2 text-2xl font-bold text-brand-200">hours</span></p>
        <p className="mt-5 text-sm leading-relaxed text-brand-100">{students.toLocaleString()} students × {msgs} questions × {mins} minutes × {share}% handled automatically ÷ 60. These are your estimates, not ours; move the sliders until they match your school.</p>
      </div>
    </div>
  );
}

const PLAN_ROWS = [
  ['Students', '50', '500', '2,000'], ['Teachers', '5', '40', '150'], ['Documents the assistant learns from', '3', '25', '100'],
  ['AI answers per month', '200', '5,000', '25,000'], ['WhatsApp messages per month', '—', '2,000', '10,000'],
];

export default function Landing() {
  const cta = LIVE ? { to: '/register', label: 'Request access' } : { to: '/login', label: 'Open the demo' };
  return (
    <div className="min-h-screen bg-[#fbfdfc] font-sans text-ink">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5">
        <Link to="/" className="flex items-center gap-2.5"><span className="grid h-9 w-9 place-items-center rounded-xl bg-brand-600 text-white"><School size={19} /></span><span className="font-display text-xl font-extrabold">ParentDesk</span></Link>
        <nav className="flex items-center gap-1 text-sm font-semibold">
          <a href="#how" className="hidden rounded-lg px-3 py-2 text-slate-600 hover:bg-slate-100 sm:block">How it works</a>
          <a href="#savings" className="hidden rounded-lg px-3 py-2 text-slate-600 hover:bg-slate-100 sm:block">Time saved</a>
          <a href="#plans" className="hidden rounded-lg px-3 py-2 text-slate-600 hover:bg-slate-100 sm:block">Plans</a>
          <Link to="/login" className="rounded-lg px-3 py-2 text-slate-700 hover:bg-slate-100">Log in</Link>
          <Link to={cta.to} className="btn-primary ml-1">{cta.label}</Link>
        </nav>
      </header>

      <section className="ruled border-y border-slate-200/70">
        <div className="mx-auto grid max-w-6xl gap-10 px-5 py-14 md:grid-cols-[1.15fr_1fr] md:items-center md:py-20">
          <div className="md:pl-10">
            <h1 className="font-display text-5xl font-extrabold leading-[1.02] tracking-tight md:text-6xl">Your school’s front office, answering parents all night.</h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-slate-600">ParentDesk tells parents about absences and fees the moment they happen, and answers their questions from your own handbook, on WhatsApp or the web. Your staff step in only when a person is really needed.</p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link to={cta.to} className="btn-primary !px-5 !py-3 text-base">{cta.label}</Link>
              <a href="#how" className="btn-ghost !px-5 !py-3 text-base">See it in action</a>
            </div>
            <p className="mt-4 text-sm text-slate-500">{LIVE ? 'Onboarding schools by invitation. Every new school starts with a 14-day trial.' : 'Demo mode: everything you see uses sample data.'}</p>
          </div>
          <ChatDemo />
        </div>
      </section>

      <section id="how" className="mx-auto max-w-6xl scroll-mt-6 px-5 py-20">
        <h2 className="max-w-2xl font-display text-3xl font-extrabold tracking-tight md:text-4xl">When a teacher marks an absence, nobody has to make a phone call.</h2>
        <p className="mt-3 max-w-2xl text-slate-600">One tap on the teacher’s screen reaches the parent and the administrator. Try it below.</p>
        <div className="mt-10"><AbsenceScene /></div>
      </section>

      <section className="border-y border-slate-200/70 bg-white">
        <div className="mx-auto grid max-w-6xl gap-12 px-5 py-20 md:grid-cols-3">
          {[
            ['It only says what your documents say.', 'Upload your handbook, fee policy and timetable. The assistant answers from them, names the page, and refuses to guess. Staff-only documents are never shown to parents.', FileText],
            ['It knows which child it is talking about.', 'Parents see their own children and nobody else’s. Questions about a child’s attendance, fees or marks are answered from the school’s live records, after the parent is verified.', ShieldCheck],
            ['A person is always one step away.', 'When the assistant is unsure, it hands the conversation to your front office instead of inventing an answer, and the parent sees it was passed on.', MessageCircle],
          ].map(([t, d, Icon]) => (
            <div key={t}>
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-50 text-brand-700"><Icon size={20} /></span>
              <h3 className="mt-4 text-lg font-bold leading-snug">{t}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">{d}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="savings" className="mx-auto max-w-6xl scroll-mt-6 px-5 py-20">
        <h2 className="font-display text-3xl font-extrabold tracking-tight md:text-4xl">What does your front office spend on repeat questions?</h2>
        <div className="mt-10"><Calculator /></div>
      </section>

      <section id="plans" className="scroll-mt-6 border-t border-slate-200/70 bg-white">
        <div className="mx-auto max-w-6xl px-5 py-20">
          <h2 className="font-display text-3xl font-extrabold tracking-tight md:text-4xl">Plans grow with your school.</h2>
          <p className="mt-3 max-w-2xl text-slate-600">Every school begins with a free 14-day trial on the Trial plan. Prices are agreed with each school during the trial.</p>
          <div className="mt-8 overflow-x-auto rounded-2xl border border-slate-200">
            <table className="w-full min-w-[32rem] text-left text-sm">
              <thead className="bg-slate-50"><tr><th className="th">What is included</th>{['Trial', 'Standard', 'Pro'].map((p) => <th key={p} className="th">{p}</th>)}</tr></thead>
              <tbody className="divide-y divide-slate-100">{PLAN_ROWS.map(([label, ...vals]) => <tr key={label}><td className="td font-semibold">{label}</td>{vals.map((v, i) => <td key={i} className="td">{v}</td>)}</tr>)}</tbody>
            </table>
          </div>
          <ul className="mt-6 grid gap-2 text-sm text-slate-600 sm:grid-cols-2">
            {['Each school’s data is kept completely separate.', 'Teachers can only change the marks of subjects they teach.', 'Nothing reaches parents without a teacher’s or administrator’s approval where it matters (comments, fee reminders).', 'Parents never see an AI draft, only approved comments.'].map((t) => <li key={t} className="flex gap-2"><Check size={16} className="mt-0.5 shrink-0 text-brand-600" />{t}</li>)}
          </ul>
        </div>
      </section>

      <section className="bg-brand-900 text-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-6 px-5 py-14">
          <div><h2 className="font-display text-3xl font-extrabold tracking-tight">Let parents get answers tonight.</h2><p className="mt-2 text-brand-200">{LIVE ? 'Ask the ParentDesk team for an invite code and start your 14-day trial.' : 'Open the demo and click through the admin, teacher and parent views.'}</p></div>
          <Link to={cta.to} className="rounded-xl bg-white px-6 py-3 text-base font-bold text-brand-900 transition hover:bg-brand-50">{cta.label}</Link>
        </div>
      </section>
      <footer className="mx-auto max-w-6xl px-5 py-8 text-xs text-slate-500">&copy; {new Date().getFullYear()} ParentDesk. School communication, attendance, and fee automation platform.</footer>
    </div>
  );
}
