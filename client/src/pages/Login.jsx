import { useState } from 'react';
import { ArrowLeft, BellRing, BookOpen, Bot, Eye, EyeOff, Lock, School, ShieldCheck, ShieldHalf, UsersRound } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { LIVE } from '../config.js';
import { useSchool } from '../context/SchoolContext.jsx';

const features = [
  { icon: Bot, t: 'Verified AI Knowledge Assistant', d: 'Answers parent queries strictly from approved school documents with source citations.' },
  { icon: BellRing, t: 'Automated Fee & Attendance Alerts', d: 'Scheduled WhatsApp, SMS, and email workflows with human approval controls.' },
  { icon: ShieldCheck, t: 'Strict Multi-Tenant Isolation', d: 'Role-based portals where parents only access their own child’s live records.' },
];

export default function Login() {
  const { login } = useAuth();
  const { resetData } = useSchool();
  const [role, setRole] = useState('admin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (!email.trim() || password.length < (LIVE ? 1 : 4)) {
      return setError(LIVE ? 'Enter your email and password.' : 'Enter your email and a password of at least 4 characters.');
    }
    setBusy(true);
    setError('');
    try {
      await login(LIVE ? { email: email.trim(), password } : role);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      {/* Left showcase panel */}
      <div className="relative hidden flex-col justify-between overflow-hidden bg-gradient-to-br from-brand-900 via-brand-900 to-brand-800 p-12 text-white lg:flex">
        <div className="pointer-events-none absolute -right-28 -top-28 h-96 w-96 rounded-full bg-brand-600/25 blur-2xl" />
        <div className="pointer-events-none absolute -bottom-36 -left-24 h-[26rem] w-[26rem] rounded-full bg-brand-500/20 blur-2xl" />

        <div className="relative flex items-center justify-between">
          <Link to="/" className="flex items-center gap-3 transition hover:opacity-90">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-brand-500 shadow-lg shadow-brand-950/30">
              <School size={22} />
            </div>
            <span className="font-display text-2xl font-extrabold tracking-tight">ParentDesk</span>
          </Link>
          <span className="rounded-full bg-white/10 px-3 py-1 text-xs font-medium text-brand-100 ring-1 ring-white/15">
            School Operations Suite
          </span>
        </div>

        <div className="relative my-auto py-8">
          <h2 className="font-display max-w-lg text-4xl font-extrabold leading-[1.15] tracking-tight">
            Intelligent school communication, built for trust.
          </h2>
          <p className="mt-4 max-w-md text-[15px] leading-relaxed text-brand-100/90">
            Unify parent support, attendance &amp; fee automation, and academic insights inside one secure workspace.
          </p>

          <ul className="mt-9 space-y-3.5">
            {features.map(({ icon: Icon, t, d }) => (
              <li key={t} className="flex gap-3.5 rounded-2xl bg-white/[0.06] p-4 ring-1 ring-white/10 backdrop-blur-sm">
                <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-500/25 text-brand-200 ring-1 ring-brand-400/30">
                  <Icon size={20} />
                </div>
                <div>
                  <p className="text-sm font-bold text-white">{t}</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-brand-100/80">{d}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <div className="relative flex items-center justify-between border-t border-white/10 pt-5 text-xs text-brand-200/80">
          <span>&copy; {new Date().getFullYear()} ParentDesk</span>
          <span className="flex items-center gap-1.5">
            <Lock size={12} /> Encrypted multi-tenant portal
          </span>
        </div>
      </div>

      {/* Right sign-in panel */}
      <div className="flex flex-col justify-between bg-[#f4f7f6] p-6 sm:p-10">
        <div className="flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2.5 lg:hidden">
            <div className="grid h-9 w-9 place-items-center rounded-xl bg-brand-600 text-white">
              <School size={19} />
            </div>
            <span className="font-display text-xl font-extrabold text-ink">ParentDesk</span>
          </Link>
          <Link to="/" className="ml-auto inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 transition hover:text-brand-700">
            <ArrowLeft size={14} /> Back to home
          </Link>
        </div>

        <div className="mx-auto my-auto w-full max-w-md py-8">
          <div className="card p-7 shadow-lg shadow-slate-200/60 sm:p-9">
            <h1 className="font-display text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">
              Sign in to your workspace
            </h1>
            <p className="mt-1.5 text-sm text-slate-500">
              Enter your school credentials to access your portal.
            </p>

            {!LIVE && (
              <div className="mt-6 grid grid-cols-3 gap-2.5">
                {[
                  { v: 'admin', l: 'Admin', i: ShieldHalf },
                  { v: 'teacher', l: 'Teacher', i: BookOpen },
                  { v: 'parent', l: 'Parent', i: UsersRound },
                ].map(({ v, l, i: Icon }) => (
                  <button
                    type="button"
                    key={v}
                    onClick={() => setRole(v)}
                    className={`flex flex-col items-center gap-1.5 rounded-xl border-2 p-3 text-xs font-bold transition ${
                      role === v
                        ? 'border-brand-500 bg-brand-50 text-brand-700'
                        : 'border-slate-200 text-slate-500 hover:border-slate-300'
                    }`}
                  >
                    <Icon size={20} />
                    {l}
                  </button>
                ))}
              </div>
            )}

            <form onSubmit={submit} className="mt-6 space-y-4">
              <div>
                <label className="label" htmlFor="email">Work or parent email</label>
                <input
                  id="email"
                  className="input"
                  type="email"
                  autoComplete="email"
                  placeholder="name@yourschool.edu"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>

              <div>
                <label className="label" htmlFor="pw">Password</label>
                <div className="relative">
                  <input
                    id="pw"
                    className="input pr-10"
                    type={showPw ? 'text' : 'password'}
                    autoComplete="current-password"
                    placeholder="Enter your password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPw((v) => !v)}
                    aria-label={showPw ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
                  >
                    {showPw ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              {error && (
                <p className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
                  {error}
                </p>
              )}

              <button className="btn-primary mt-2 w-full !py-3 text-[15px] shadow-sm shadow-brand-600/20" type="submit" disabled={busy}>
                {busy
                  ? 'Signing in…'
                  : LIVE
                    ? 'Sign in'
                    : `Sign in as ${{ admin: 'Administrator', teacher: 'Teacher', parent: 'Parent' }[role]}`}
              </button>
            </form>

            {LIVE ? (
              <p className="mt-6 border-t border-slate-100 pt-5 text-center text-sm text-slate-500">
                Onboarding a new school?{' '}
                <Link to="/register" className="font-semibold text-brand-600 hover:text-brand-700 hover:underline">
                  Register workspace
                </Link>
              </p>
            ) : (
              <div className="mt-5 border-t border-slate-100 pt-4 text-center">
                <p className="text-xs text-slate-400">Preview mode: any email and password (4+ characters) works.</p>
                <button
                  type="button"
                  onClick={() => { resetData(); setError(''); }}
                  className="mt-2 text-xs font-semibold text-brand-600 hover:underline"
                >
                  Reset sample data
                </button>
              </div>
            )}
          </div>
        </div>

        <p className="text-center text-xs text-slate-400">
          Protected by role-based access control &amp; JWT session security.
        </p>
      </div>
    </div>
  );
}
