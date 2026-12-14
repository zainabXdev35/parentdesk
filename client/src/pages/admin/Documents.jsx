import { useRef, useState } from 'react';
import { CheckCircle2, Download, FileText, Info, Loader2, RefreshCw, Sparkles, Trash2, TriangleAlert, UploadCloud } from 'lucide-react';
import { Badge, Card, PageHeader } from '../../components/ui.jsx';
import { useSchool } from '../../context/SchoolContext.jsx';

const AUDIENCES = [
  { value: 'parents', label: 'Parents and staff', hint: 'Anyone may be told this: handbook, fees, timetable.' },
  { value: 'teachers', label: 'Teachers and admins only', hint: 'For staff guidance parents should not see.' },
  { value: 'staff', label: 'Admins only', hint: 'Internal: salary, discipline, legal.' },
];
const size = (b) => (b >= 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`);

// KNOWLEDGE BASE: the school's own documents. The chatbot (AI phase) answers ONLY from these,
// and only shows a document to people its audience allows.
export default function Documents() {
  const { documents, school, uploadDocument, deleteDocument, downloadDocument, setDocumentAudience, reindexDocument } = useSchool();
  const [audience, setAudience] = useState('parents');
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState(false);
  const ref = useRef();
  const audienceRef = useRef('parents'); // read at upload time, so a quick change can never be missed
  const used = documents.length; const max = school?.limits?.documents;

  const addFiles = async (files) => {
    setBusy(true);
    for (const f of [...files]) await uploadDocument(f, audienceRef.current);
    setBusy(false);
  };

  return (
    <>
      <PageHeader title="Knowledge base" subtitle="The documents your assistant learns from. It answers only from these, and shows each one only to the audience you choose.">
        {max != null && <Badge tone={used >= max ? 'red' : 'slate'}>{used} of {max} documents on your plan</Badge>}
      </PageHeader>

      <div className="grid gap-4 md:grid-cols-[1fr_16rem]">
        <div onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); addFiles(e.dataTransfer.files); }} onClick={() => ref.current.click()}
          className={`cursor-pointer rounded-2xl border-2 border-dashed p-10 text-center transition ${drag ? 'border-brand-500 bg-brand-50' : 'border-slate-300 bg-white hover:border-brand-400'}`}>
          <input ref={ref} type="file" accept=".pdf,.txt,.md,application/pdf" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
          {busy ? <Loader2 className="mx-auto animate-spin text-brand-500" size={36} /> : <UploadCloud className="mx-auto text-brand-500" size={36} />}
          <p className="mt-3 font-bold">{busy ? 'Reading your document…' : 'Drop PDFs here or click to browse'}</p>
          <p className="mt-1 text-sm text-slate-500">PDF, TXT or MD · up to 8 MB each · text-based files (not scans)</p>
        </div>
        <div className="card p-4">
          <label className="label" htmlFor="aud">Who may be told this?</label>
          <select id="aud" className="input" value={audience} onChange={(e) => { audienceRef.current = e.target.value; setAudience(e.target.value); }}>
            {AUDIENCES.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
          </select>
          <p className="mt-2 text-xs leading-relaxed text-slate-500">{AUDIENCES.find((a) => a.value === audience).hint} Applies to the files you upload next; you can change it later.</p>
        </div>
      </div>

      <p className="my-5 flex items-start gap-2 rounded-xl bg-slate-100 px-4 py-3 text-xs leading-relaxed text-slate-600">
        <Info size={15} className="mt-0.5 shrink-0" />
        <span>Each upload is read, split into small passages and stored for your school only. “Ready” means the text was read. “Searchable by AI” means the assistant can now answer questions from it. Check the answers on the AI assistant page before parents use it.</span>
      </p>

      <Card pad={false}>
        {documents.length === 0 ? <p className="py-12 text-center text-sm text-slate-400">No documents yet. Upload your handbook and fee policy to begin.</p> : (
          <ul className="divide-y divide-slate-100">
            {documents.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-4">
                <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-red-50 text-red-500"><FileText size={20} /></div>
                <div className="min-w-0 flex-1 basis-56">
                  <p className="truncate text-sm font-semibold">{d.title}</p>
                  <p className="text-xs text-slate-500">{d.filename} · {size(d.size)}{d.status === 'ready' ? ` · ${d.pages} page${d.pages === 1 ? '' : 's'} · ${d.chunks} passages` : ''}</p>
                  {d.status === 'failed' && <p className="mt-0.5 flex items-center gap-1 text-xs text-red-600"><TriangleAlert size={12} /> {d.error}</p>}
                  {d.status === 'ready' && d.indexError && <p className="mt-0.5 flex items-center gap-1 text-xs text-red-600"><TriangleAlert size={12} /> AI indexing failed: {d.indexError}</p>}
                </div>
                <select aria-label={`Audience for ${d.title}`} className="input !w-auto !py-1.5 text-xs" value={d.audience} onChange={(e) => setDocumentAudience(d.id, e.target.value)}>
                  {AUDIENCES.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
                </select>
                {d.status === 'ready' && (d.indexing ? <Badge tone="amber"><Loader2 size={12} className="animate-spin" /> Indexing for AI</Badge>
                  : d.indexed ? <Badge tone="brand"><Sparkles size={12} /> Searchable by AI</Badge>
                  : <button className="btn-ghost !px-2.5 !py-1 text-xs" onClick={() => reindexDocument(d.id)}><RefreshCw size={12} /> {d.indexError ? 'Retry indexing' : 'Index for AI'}</button>)}
                {d.status === 'ready' ? <Badge tone="green"><CheckCircle2 size={12} /> Ready</Badge>
                  : d.status === 'failed' ? <Badge tone="red">Failed</Badge>
                  : <Badge tone="amber"><Loader2 size={12} className="animate-spin" /> Processing</Badge>}
                {d.hasFile && (
                  <button onClick={() => downloadDocument(d.id)} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700" title="Download original file" aria-label={`Download ${d.title}`}><Download size={17} /></button>
                )}
                <button onClick={() => { if (window.confirm(`Delete “${d.title}”? The assistant will forget it.`)) deleteDocument(d.id); }}
                  className="rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600" aria-label={`Delete ${d.title}`}><Trash2 size={17} /></button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
