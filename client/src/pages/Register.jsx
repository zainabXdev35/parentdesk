import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { School } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../api.js';

// A new school signs up here: this creates the school AND its first administrator account.
export default function Register() {
  const { registerSchool } = useAuth();
  const navigate = useNavigate();
  const [f, setF] = useState({ schoolName: '', adminName: '', email: '', password: '', inviteCode: '' });
  const [mode, setMode] = useState('invite');
  useEffect(() => { api.get('/auth/config').then((c) => setMode(c.registrationMode)).catch(() => {}); }, []);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault(); setError(''); setBusy(true);
    try { await registerSchool({ ...f, inviteCode: f.inviteCode.trim() || undefined }); navigate('/admin/setup', { replace: true }); }
    catch (err) { setError(err.message); setBusy(false); }
  };

  return (
    <div className="grid min-h-screen place-items-center bg-[#f4f7f6] p-6">
      <form onSubmit={submit} className="card w-full max-w-md p-8">
        <div className="mb-6 flex items-center gap-3">
          <div className="grid h-11 w-11 place-items-center rounded-xl bg-brand-600 text-white"><School size={22} /></div>
          <div><h1 className="text-xl font-extrabold">Register your school</h1><p className="text-sm text-slate-500">Create your ParentDesk workspace in a minute.</p></div>
        </div>
        <div className="space-y-4">
          {mode === 'invite' && <div><label className="label" htmlFor="ic">Invite code</label><input id="ic" required className="input font-mono" placeholder="PD-XXXX-XXXX" value={f.inviteCode} onChange={set('inviteCode')} />
            <p className="mt-1 text-xs text-slate-500">ParentDesk is onboarding schools by invitation. Don’t have a code? Ask the ParentDesk team.</p></div>}
          <div><label className="label" htmlFor="sn">School name</label><input id="sn" required className="input" placeholder="e.g. Bright Future School" value={f.schoolName} onChange={set('schoolName')} /></div>
          <div><label className="label" htmlFor="an">Your name (administrator)</label><input id="an" required className="input" value={f.adminName} onChange={set('adminName')} /></div>
          <div><label className="label" htmlFor="em">Your email</label><input id="em" required type="email" className="input" value={f.email} onChange={set('email')} /></div>
          <div><label className="label" htmlFor="pw">Password (8+ characters)</label><input id="pw" required type="password" minLength={8} className="input" value={f.password} onChange={set('password')} /></div>
        </div>
        {error && <p className="mt-3 text-sm font-medium text-red-600">{error}</p>}
        <button className="btn-primary mt-6 w-full !py-3" disabled={busy}>{busy ? 'Creating…' : 'Create my school'}</button>
        <p className="mt-4 text-center text-sm text-slate-500">Already registered? <Link to="/login" className="font-semibold text-brand-600 hover:underline">Sign in</Link></p>
      </form>
    </div>
  );
}
