import { Copy, KeyRound } from 'lucide-react';
import { Modal } from './ui.jsx';

// Shows one-time passwords for newly created accounts. The server never shows them again.
export default function Credentials({ items, title = 'New accounts created', onClose }) {
  const text = items.map((c) => `${c.name}\t${c.email}\t${c.tempPassword}`).join('\n');
  return (
    <Modal title={title} onClose={onClose}>
      <p className="mb-3 flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
        <KeyRound size={18} className="mt-0.5 shrink-0" /> Copy these now. For security, passwords are shown only once. People can change theirs after logging in.
      </p>
      <div className="max-h-72 overflow-auto rounded-xl border border-slate-200">
        <table className="w-full text-sm">
          <thead className="bg-slate-50"><tr><th className="th">Name</th><th className="th">Email</th><th className="th">Temporary password</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {items.map((c) => <tr key={c.email}><td className="td">{c.name}</td><td className="td">{c.email}</td><td className="td font-mono">{c.tempPassword}</td></tr>)}
          </tbody>
        </table>
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <button className="btn-ghost" onClick={() => navigator.clipboard?.writeText(text)}><Copy size={15} /> Copy all</button>
        <button className="btn-primary" onClick={onClose}>Done</button>
      </div>
    </Modal>
  );
}
