// ─────────────────────────────────────────────────────────────
// SchoolContext: ONE shared store for the admin, teacher and parent portals.
// Teacher actions (attendance, marks, comments) update the same data that admins and
// parents read, so every interface stays in sync.
//   DEMO mode: data lives in the browser (localStorage) and syncs between tabs.
//   LIVE mode: data comes from the server (GET /api/bootstrap) and every action calls the API.
//              A tiny GET /api/version check (every 10 s) tells us when to reload.
// ─────────────────────────────────────────────────────────────
import { createContext, useContext, useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { useAuth } from './AuthContext.jsx';
import { TEACHER, makeInitialData } from '../data/mock.js';
import { LIVE, MON_SHORT, TODAY, YEAR } from '../config.js';
import { api } from '../api.js';
import { assessmentsOf, percent, studentAverage } from '../utils/scoring.js';

const KEY = 'pd_school_v2';
const Ctx = createContext(null);
export const useSchool = () => useContext(Ctx);

const load = () => {
  try { const raw = localStorage.getItem(KEY); if (raw) return JSON.parse(raw); } catch { /* ignore */ }
  return makeInitialData();
};

const hhmm = () => { const n = new Date(); return `${String(n.getHours()).padStart(2, '0')}:${String(n.getMinutes()).padStart(2, '0')}`; };
const stamp = () => `${TODAY} ${MON_SHORT}, ${hhmm()}`;
const uid = (p = 'x') => `${p}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
const first = (n) => n.split(' ')[0];
const BG = ['bg-teal-500', 'bg-sky-500', 'bg-indigo-500', 'bg-emerald-500', 'bg-cyan-600', 'bg-indigo-400'];
const mean = (xs) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);

// Personalised draft from marks & attendance (stand-in until the Gemini call in the AI phase).
const generateAIDraftText = (student, variant = 0, avg = null) => {
  const f = first(student.name);
  const pick = (opts) => opts[variant % opts.length];
  if (avg == null) return pick([`${f} has no marks recorded yet. This comment will be updated once assessments are entered.`]);
  if (avg < 60 || student.absences >= 3) return pick([
    `${f}'s results (${avg}% average across subjects) show gaps in a few key topics. A short daily practice routine at home would make a real difference. ${f} has missed ${student.absences} recent classes; regular attendance will help keep progress steady.`,
    `With a ${avg}% average across subjects, ${f} needs focused revision on core concepts. Reducing recent absences (${student.absences} missed classes) will help build classroom continuity.`,
  ]);
  if (avg >= 82) return pick([
    `${f} has achieved an impressive ${avg}% average across subjects with strong classroom engagement. Keep up this steady focus heading into final term assessments.`,
    `${f}'s consistent effort is reflected in a ${avg}% average and reliable attendance. Practising higher-order questions will help maintain this top-tier performance.`,
  ]);
  return pick([
    `${f} is making steady progress with a ${avg}% average across subjects. Reviewing assessment corrections regularly will help push scores above 80%.`,
    `${f} demonstrates good understanding of class concepts (${avg}% average). Consistent homework completion and active participation will support further improvement.`,
  ]);
};

// pure helpers on the data object
const mapStudents = (d, fn) => ({ ...d, classes: d.classes.map((c) => ({ ...c, students: c.students.map(fn) })) });
const patchStudent = (d, id, patch) => mapStudents(d, (s) => (s.id === id ? { ...s, ...(typeof patch === 'function' ? patch(s) : patch) } : s));
const addAudit = (d, user, action, target) => ({ ...d, audit: [{ id: uid('a'), time: stamp(), user, action, target }, ...d.audit] });
const addNote = (d, n) => ({ ...d, notifications: [{ id: uid('n'), date: `${TODAY} ${MON_SHORT}`, unread: true, ...n }, ...d.notifications] });
const classOfStudent = (d, studentId) => d.classes.find((c) => c.students.some((s) => s.id === studentId));
const avgIn = (d, student) => studentAverage(student.scores, assessmentsOf(classOfStudent(d, student.id)));

const T = `${TEACHER.name} (Teacher)`;
const ADMIN = 'Sana Rehman (Admin)';
const EMPTY = { classes: [], invoices: [], reminders: [], tickets: [], notifications: [], audit: [], automationLogs: [], documents: [], conversations: [], analytics: { feeTrend: [], attTrend: [] }, school: null };

export function SchoolProvider({ children }) {
  const { user } = useAuth();
  const [data, setData] = useState(LIVE ? EMPTY : load);
  const [loadedFor, setLoadedFor] = useState(null); // LIVE: which user's data is currently loaded
  const uidRef = useRef(null);
  uidRef.current = user?.id ?? null;
  const dirty = useRef(new Set());    // LIVE: unsaved local edits (a background reload must never wipe what a teacher is typing)
  const versionRef = useRef(null);    // LIVE: the last data version we loaded
  const ref = useRef(data);
  ref.current = data;
  const [toasts, setToasts] = useState([]);

  const commit = useCallback((next) => { ref.current = next; setData(next); }, []);

  // DEMO: persist + cross-tab live sync
  useEffect(() => { if (LIVE) return; try { localStorage.setItem(KEY, JSON.stringify(data)); } catch { /* ignore */ } }, [data]);
  useEffect(() => {
    if (LIVE) return undefined;
    const onStorage = (e) => { if (e.key === KEY && e.newValue) { try { setData(JSON.parse(e.newValue)); } catch { /* ignore */ } } };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const toast = useCallback((message) => {
    const id = uid('t');
    setToasts((p) => [...p.slice(-2), { id, message }]);
    setTimeout(() => setToasts((p) => p.filter((t) => t.id !== id)), 5000);
  }, []);

  // ── derived views ──
  // DEMO mode: work out "can this user edit this subject" and class averages locally.
  // LIVE mode: the server already did both (and applied the privacy rules).
  const classes = useMemo(() => {
    if (LIVE) return data.classes;
    return data.classes.map((c) => ({
      ...c,
      subjects: c.subjects.map((sub) => ({
        ...sub,
        canEdit: user?.role === 'admin' || (user?.role === 'teacher' && sub.teacher === user.name),
        assessments: sub.assessments.map((a) => {
          const pcts = c.students.filter((s) => s.scores?.[a.id] != null).map((s) => percent(s.scores[a.id], a.max));
          return { ...a, classAvg: pcts.length >= 3 ? mean(pcts) : null };
        }),
      })),
    }));
  }, [data.classes, user]);

  const allStudents = useMemo(() => classes.flatMap((c) => {
    const assessments = assessmentsOf(c);
    return c.students.map((s) => ({ ...s, classId: c.id, room: c.room, teacher: c.teachers?.join(', ') || TEACHER.name, avg: studentAverage(s.scores, assessments) }));
  }), [classes]);

  const summary = useMemo(() => {
    const subjectNames = [...new Set(classes.flatMap((c) => c.subjects.map((s) => s.name)))].sort();
    const classAverages = classes.map((c) => ({
      id: c.id,
      subjects: Object.fromEntries(c.subjects.map((sub) => [sub.name, mean(c.students.map((st) => studentAverage(st.scores, sub.assessments)).filter((v) => v != null))])),
    }));
    const marked = classes.filter((c) => c.submittedToday).length;
    return {
      allStudents, totalStudents: allStudents.length, markedClassesCount: marked,
      totalClassesCount: classes.length, remainingToMark: classes.length - marked,
      reviewCommentsCount: allStudents.filter((s) => s.commentStatus === 'review').length,
      flaggedStudents: allStudents.filter((s) => s.absences >= 3), classAverages, subjectNames,
    };
  }, [classes, allStudents]);

  const pendingReminders = data.reminders.filter((r) => r.status === 'pending').length;
  // LIVE: "open tickets" are chat conversations waiting for a person (the assistant handed them over)
  const openTickets = LIVE ? (data.conversations || []).filter((c) => c.status === 'human').length : data.tickets.filter((t) => t.status === 'open').length;

  // ── TEACHER actions ──
  const setAttendance = (classId, studentId, status) => {
    const d = ref.current;
    commit({ ...d, classes: d.classes.map((c) => (c.id !== classId ? c : { ...c, students: c.students.map((s) => (s.id === studentId ? { ...s, status } : s)) })) });
  };
  const unlockAttendance = (classId) => {
    const d = ref.current;
    commit({ ...d, classes: d.classes.map((c) => (c.id === classId ? { ...c, isEditing: true } : c)) });
  };
  // Submitting attendance → alerts parents, flags 3+ absences for admin, logs the n8n run.
  const submitAttendance = (classId) => {
    let d = ref.current;
    const cls = d.classes.find((c) => c.id === classId); if (!cls) return;
    const t = hhmm(); const logs = []; let alerts = 0;
    const students = cls.students.map((st) => {
      const prev = st.history?.[TODAY];
      let absences = st.absences;
      const newlyAbsent = st.status === 'Absent' && prev !== 'A';
      if (newlyAbsent) absences += 1;
      if (st.status !== 'Absent' && prev === 'A') absences = Math.max(0, absences - 1);
      if (newlyAbsent) {
        alerts += 1;
        if (absences >= 3) logs.unshift({ id: uid('log'), type: 'flag', text: `Flagged to admin: ${st.name} reached ${absences} absences`, time: t });
        logs.push({ id: uid('log'), type: 'alert', text: `Absence alert sent to parent of ${st.name} (WhatsApp)`, time: t });
        d = addNote(d, { type: 'absence', channel: 'WhatsApp', title: 'Absence alert', studentId: st.id,
          body: `${first(st.name)} was marked absent today.${absences >= 3 ? ` This is absence #${absences}; the school administration has been notified.` : ''}` });
      }
      const code = st.status === 'Absent' ? 'A' : st.status === 'Late' ? 'L' : 'P';
      return { ...st, absences, history: { ...st.history, [TODAY]: code } };
    });
    d = { ...d, classes: d.classes.map((c) => (c.id === classId ? { ...c, submittedToday: true, isEditing: false, students } : c)),
      automationLogs: [...logs, ...d.automationLogs] };
    d = addAudit(d, T, 'Submitted attendance', `${classId} · ${students.filter((s) => s.status === 'Absent').length} absent`);
    commit(d);
    toast(alerts ? `Saved. ${alerts} parent ${alerts === 1 ? 'alert' : 'alerts'} sent` : 'Attendance saved. No new alerts.');
  };

  const draftComments = (classId) => {
    const d = ref.current; let n = 0;
    const next = { ...d, classes: d.classes.map((c) => (c.id !== classId ? c : { ...c, students: c.students.map((s) => {
      if (s.commentStatus !== 'none') return s;
      n += 1; return { ...s, commentStatus: 'review', commentText: generateAIDraftText(s, 0, studentAverage(s.scores, assessmentsOf(c))) };
    }) })) };
    if (n) { commit(next); toast(`Generated ${n} AI comment drafts for ${classId}`); }
    return n;
  };
  const draftOne = (studentId) => { const d = ref.current; commit(patchStudent(d, studentId, (s) => ({ commentStatus: 'review', commentText: generateAIDraftText(s, 0, avgIn(d, s)) }))); };

  const commentAction = (student, action) => {
    let d = ref.current;
    if (action === 'regenerate') {
      d = patchStudent(d, student.id, (s) => { const v = (s.draftVariant || 0) + 1; return { draftVariant: v, commentText: generateAIDraftText(s, v, avgIn(d, s)) }; });
      return commit(d);
    }
    d = patchStudent(d, student.id, { commentStatus: action });
    if (action === 'approved') {
      d = addNote(d, { type: 'result', channel: 'Email', title: 'Teacher comment', studentId: student.id, body: `A new comment from ${TEACHER.name} about ${first(student.name)} is available.` });
      d = addAudit(d, T, 'Approved AI comment', student.name);
      toast(`Comment for ${first(student.name)} approved and queued for ${student.parent}`);
    } else if (action === 'rejected') toast(`Draft for ${first(student.name)} moved to Rejected`);
    commit(d);
  };
  const updateCommentText = (id, text) => commit(patchStudent(ref.current, id, { commentText: text }));

  // marks: edit one student's score for one assessment ('' clears it)
  const editScore = (studentId, assessmentId, raw) => {
    const d = ref.current;
    const a = assessmentsOf(classOfStudent(d, studentId)).find((x) => x.id === assessmentId); if (!a) return;
    commit(patchStudent(d, studentId, (s) => {
      const scores = { ...s.scores };
      if (raw === '' || raw == null) delete scores[assessmentId]; else scores[assessmentId] = Math.max(0, Math.min(a.max, Number(raw) || 0));
      return { scores };
    }));
  };
  const saveMarks = (classId, subjectId) => {
    const sub = ref.current.classes.find((c) => c.id === classId)?.subjects.find((s) => s.id === subjectId);
    commit(addAudit(ref.current, T, 'Saved marks', `${classId} · ${sub?.name ?? ''}`)); toast(`Marks saved for ${classId} · ${sub?.name ?? ''}`);
  };
  const withSubject = (d, classId, subjectId, fn) => ({ ...d, classes: d.classes.map((c) => (c.id !== classId ? c : { ...c, subjects: c.subjects.map((s) => (s.id === subjectId ? fn(s) : s)) })) });
  const addAssessment = (classId, subjectId, { name, max }) => {
    commit(withSubject(ref.current, classId, subjectId, (s) => ({ ...s, assessments: [...s.assessments, { id: uid('as'), name, max: Number(max) || 100, weight: 1, classAvg: null }] })));
    toast(`Added “${name}”`);
  };
  const removeAssessment = (classId, subjectId, assessmentId) => {
    let d = withSubject(ref.current, classId, subjectId, (s) => ({ ...s, assessments: s.assessments.filter((a) => a.id !== assessmentId) }));
    d = mapStudents(d, (s) => { if (s.scores?.[assessmentId] == null) return s; const scores = { ...s.scores }; delete scores[assessmentId]; return { ...s, scores }; });
    commit(d);
  };

  // ── ADMIN actions ──
  const addStudent = ({ name, classId, parent, phone }) => {
    let d = ref.current;
    const cls = d.classes.find((c) => c.id === classId); if (!cls) return false;
    const s = { id: uid('s'), roll: cls.students.length + 1, initials: name.split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase(),
      avatarBg: BG[name.length % BG.length], name, parent, phone, parentId: uid('p'), status: 'Present', absences: 0,
      scores: {}, commentStatus: 'none', commentText: '', draftVariant: 0, history: {} };
    d = { ...d, classes: d.classes.map((c) => (c.id === classId ? { ...c, students: [...c.students, s] } : c)) };
    commit(addAudit(d, ADMIN, 'Added student', `${name} (${classId})`));
    return true;
  };
  const importStudents = (rows) => {
    let added = 0;
    rows.forEach((r) => {
      const key = r.classId.toLowerCase().replace(/^class\s*/, '');
      const cls = ref.current.classes.find((c) => c.id.toLowerCase().replace(/^class\s*/, '') === key);
      if (cls && r.name && addStudent({ ...r, classId: cls.id })) added += 1;
    });
    commit(addAudit(ref.current, ADMIN, 'Imported student CSV', `${added} rows`));
    return { added, skipped: rows.length - added };
  };
  const markInvoicePaid = (id) => {
    const d = ref.current; const inv = d.invoices.find((i) => i.id === id);
    let next = { ...d, invoices: d.invoices.map((i) => (i.id === id ? { ...i, status: 'paid', paidOn: `${TODAY} ${MON_SHORT} ${YEAR}` } : i)) };
    next = addAudit(next, ADMIN, 'Marked invoice paid', inv ? inv.id : id);
    commit(next);
  };
  const updateReminder = (id, patch) => { const d = ref.current; commit({ ...d, reminders: d.reminders.map((r) => (r.id === id ? { ...r, ...patch } : r)) }); };
  const approveReminder = (id) => {
    let d = ref.current; const r = d.reminders.find((x) => x.id === id); if (!r) return;
    d = { ...d, reminders: d.reminders.map((x) => (x.id === id ? { ...x, status: 'sent' } : x)) };
    d = addNote(d, { type: 'fee', channel: r.channel, title: 'Fee reminder', studentId: r.studentId, body: r.draft });
    commit(addAudit(d, ADMIN, 'Approved fee reminder', r.student));
    toast(`Sent to ${r.parent} via ${r.channel}`);
  };
  const rejectReminder = (id) => { const d = ref.current; commit({ ...d, reminders: d.reminders.map((r) => (r.id === id ? { ...r, status: 'rejected' } : r)) }); };

  // knowledge base (DEMO versions simulate the processing steps)
  const uploadDocument = (file, audience = 'parents') => {
    if (!/\.(pdf|txt|md)$/i.test(file.name)) { toast('Only PDF, TXT or MD files are supported.'); return null; }
    const id = uid('d');
    const doc = { id, title: file.name.replace(/\.[^.]+$/, '').replace(/^\d+[\s_.-]+/, '').replace(/_+/g, ' ').trim(), filename: file.name, size: file.size, audience, status: 'processing', error: '', pages: 0, chunks: 0, indexed: false };
    commit({ ...ref.current, documents: [doc, ...ref.current.documents] });
    setTimeout(() => {
      const d = ref.current;
      commit(addAudit({ ...d, documents: d.documents.map((x) => (x.id === id ? { ...x, status: 'ready', indexing: true, pages: Math.max(1, Math.round(file.size / 3000)), chunks: Math.max(1, Math.round(file.size / 900)) } : x)) }, ADMIN, 'Uploaded document', doc.title));
      setTimeout(() => { const d2 = ref.current; commit({ ...d2, documents: d2.documents.map((x) => (x.id === id ? { ...x, indexing: false, indexed: true } : x)) }); }, 1400); // "AI indexing" finishes
    }, 1800);
    return doc;
  };
  const reindexDocument = (id) => {
    const d = ref.current; commit({ ...d, documents: d.documents.map((x) => (x.id === id ? { ...x, indexed: false, indexing: true, indexError: '' } : x)) });
    setTimeout(() => { const d2 = ref.current; commit({ ...d2, documents: d2.documents.map((x) => (x.id === id ? { ...x, indexing: false, indexed: true } : x)) }); }, 1200);
  };
  const deleteDocument = (id) => { const d = ref.current; const doc = d.documents.find((x) => x.id === id); commit(addAudit({ ...d, documents: d.documents.filter((x) => x.id !== id) }, ADMIN, 'Deleted document', doc?.title || id)); };
  const setDocumentAudience = (id, audience) => { const d = ref.current; commit({ ...d, documents: d.documents.map((x) => (x.id === id ? { ...x, audience } : x)) }); };

  const addTicket = ({ studentId, parent, child, question, note }) => {
    const d = ref.current;
    const n = Math.max(200, ...d.tickets.map((t) => Number(t.id.replace('T-', '')) || 0)) + 1;
    const id = 'T-' + n;
    const now = new Date(); const h = now.getHours() % 12 || 12;
    const date = `${TODAY} ${MON_SHORT}, ${h}:${String(now.getMinutes()).padStart(2, '0')} ${now.getHours() >= 12 ? 'PM' : 'AM'}`;
    commit({ ...d, tickets: [{ id, studentId, parent, child, channel: 'Chatbot', date, status: 'open', question, note }, ...d.tickets] });
    return id;
  };
  const replyTicket = (id, text) => {
    let d = ref.current; const t = d.tickets.find((x) => x.id === id); if (!t) return;
    d = { ...d, tickets: d.tickets.map((x) => (x.id === id ? { ...x, status: 'resolved', reply: text } : x)) };
    d = addNote(d, { type: 'notice', channel: 'WhatsApp', title: `Reply to your question (${id})`, studentId: t.studentId, body: text });
    commit(addAudit(d, ADMIN, 'Resolved ticket', id));
  };

  // ── PARENT actions ──
  const markRead = (studentIds) => { const d = ref.current; commit({ ...d, notifications: d.notifications.map((n) => (n.studentId === null || studentIds.includes(n.studentId) ? { ...n, unread: false } : n)) }); };

  const updateStudent = (id, patch) => {
    const d = ref.current;
    commit(patchStudent(d, id, { name: patch.name, parent: patch.parentName, phone: patch.parentPhone }));
  };
  const deleteStudent = (id) => {
    const d = ref.current;
    commit({ ...d, classes: d.classes.map((c) => ({ ...c, students: c.students.filter((s) => s.id !== id) })) });
  };
  const voidInvoice = (id) => {
    const d = ref.current;
    commit({ ...d, invoices: d.invoices.filter((i) => i.id !== id) });
  };
  const downloadDocument = () => toast('Original file downloads are available in live mode with cloud storage.');

  const resetData = () => { localStorage.removeItem(KEY); commit(makeInitialData()); };

  // ───────────────────────── LIVE MODE: the same actions, but they call the backend ─────────────────────────
  const refresh = useCallback(async () => {
    try { const d = await api.get('/bootstrap'); versionRef.current = d.school?.version ?? 0; commit(d); }
    catch (e) { if (e.status !== 401) toast(e.message); }
    finally { setLoadedFor(uidRef.current); }
  }, [commit, toast]);

  useEffect(() => {
    if (!LIVE) return undefined;
    if (!user) { commit(EMPTY); dirty.current.clear(); versionRef.current = null; setLoadedFor(null); return undefined; }
    refresh();
    // "Has anything changed?" is a tiny request. We only reload everything when the answer is yes
    // (and never while someone has unsaved edits on screen).
    const tick = async () => {
      if (document.hidden || dirty.current.size > 0) return;
      try {
        const v = await api.get('/version');
        if (v.version !== versionRef.current || (v.locked || null) !== (ref.current.locked?.reason || null)) await refresh();
      } catch { /* offline: try again next time */ }
    };
    const id = setInterval(tick, 10000);
    window.addEventListener('focus', tick);
    return () => { clearInterval(id); window.removeEventListener('focus', tick); };
  }, [user, refresh, commit]);

  const guard = (fn) => async (...args) => { try { return await fn(...args); } catch (e) { toast(e.message); return undefined; } };
  const markDirty = (key, fn) => (...args) => { dirty.current.add(key(...args)); return fn(...args); };
  const classOf = (id) => ref.current.classes.find((c) => c.id === id);
  const studentIn = (id) => ref.current.classes.flatMap((c) => c.students).find((x) => x.id === id);

  const live = !LIVE ? {} : {
    // local edits (saved when the teacher presses Submit / Save)
    setAttendance: markDirty((c) => `att:${c}`, setAttendance),
    unlockAttendance: markDirty((c) => `att:${c}`, unlockAttendance),
    editScore: markDirty(() => 'marks', editScore),
    updateCommentText: markDirty((id) => `cm:${id}`, updateCommentText),

    submitAttendance: guard(async (classId) => {
      const cls = classOf(classId); if (!cls) return;
      const r = await api.post('/attendance/submit', { classId: cls.dbId, records: cls.students.map((s) => ({ studentId: s.id, status: s.status })) });
      dirty.current.delete(`att:${classId}`); await refresh();
      toast(r.newAlerts ? `Saved. ${r.newAlerts} parent ${r.newAlerts === 1 ? 'alert' : 'alerts'} sent` : 'Attendance saved. No new alerts.');
    }),
    // save the scores of ONE class + subject
    saveMarks: guard(async (classId, subjectId) => {
      const cls = classOf(classId); const sub = cls?.subjects.find((s) => s.id === subjectId); if (!sub) return;
      const scores = cls.students.flatMap((st) => sub.assessments.map((a) => ({ studentId: st.id, assessmentId: a.id, score: st.scores?.[a.id] ?? null })));
      if (!scores.length) return toast('Add an assessment first.');
      await api.put(`/scores/class/${cls.dbId}/subject/${subjectId}`, { scores });
      dirty.current.delete('marks'); await refresh(); toast(`Marks saved for ${classId} · ${sub.name}`);
    }),
    addAssessment: guard(async (classId, subjectId, { name, max }) => {
      if (dirty.current.has('marks')) return toast('Save your marks first, then add the assessment.');
      await api.post('/assessments', { classId: classOf(classId).dbId, subjectId, name, max: Number(max) || 100 }); await refresh(); toast(`Added “${name}”`);
    }),
    removeAssessment: guard(async (classId, subjectId, assessmentId) => {
      if (dirty.current.has('marks')) return toast('Save your marks first.');
      await api.del(`/assessments/${assessmentId}`); await refresh();
    }),

    // comments: the SERVER asks the AI for drafts and saves them as "review". Only an approved comment is ever visible to parents.
    draftComments: guard(async (classId) => {
      const cls = classOf(classId); if (!cls) return 0;
      const r = await api.post('/comments/draft', { classId: cls.dbId }); await refresh();
      if (r.error) toast(r.error); else if (r.drafted) toast(`Generated ${r.drafted} AI comment draft${r.drafted === 1 ? '' : 's'} for ${classId}`);
      return r.drafted || 0;
    }),
    draftOne: guard(async (studentId) => {
      const r = await api.post('/comments/draft', { studentIds: [studentId], force: true }); await refresh();
      if (r.error) toast(r.error);
    }),
    commentAction: guard(async (student, action) => {
      if (action === 'regenerate') {
        const r = await api.post('/comments/draft', { studentIds: [student.id], force: true });
        dirty.current.delete(`cm:${student.id}`); await refresh(); if (r.error) toast(r.error); return;
      }
      await api.put(`/comments/${student.id}`, { status: action, text: studentIn(student.id)?.commentText });
      dirty.current.delete(`cm:${student.id}`); await refresh();
      toast(action === 'approved' ? `Comment for ${first(student.name)} approved. The parent has been notified.` : `Draft for ${first(student.name)} moved to Rejected`);
    }),

    // admin
    addStudent: guard(async (f) => {
      const r = await api.post('/students', { name: f.name, className: f.classId, parentName: f.parent, parentPhone: f.phone, parentEmail: f.email || '' });
      await refresh(); return { ok: true, credentials: r.credentials ? [r.credentials] : [] };
    }),
    updateStudent: guard(async (id, patch) => { await api.patch(`/students/${id}`, patch); await refresh(); return true; }),
    deleteStudent: guard(async (id) => { await api.del(`/students/${id}`); await refresh(); return true; }),
    // LIVE: pass the CSV File itself (the server reads it properly, including quoted commas)
    importStudents: guard(async (fileOrRows) => {
      let r;
      if (fileOrRows instanceof File) { const fd = new FormData(); fd.append('file', fileOrRows); r = await api.upload('/students/import', fd); }
      else r = await api.post('/students/import', { rows: fileOrRows.map((x) => ({ name: x.name, class: x.classId, parent: x.parent, phone: x.phone, email: x.email })) });
      await refresh();
      return { added: r.created, skipped: r.errors.length, errors: r.errors, credentials: r.credentials };
    }),
    markInvoicePaid: guard(async (id) => {
      const inv = ref.current.invoices.find((i) => i.id === id); if (!inv) return;
      await api.patch(`/fees/${inv.dbId}/pay`); await refresh();
    }),
    voidInvoice: guard(async (id) => {
      const inv = ref.current.invoices.find((i) => i.id === id); if (!inv) return false;
      await api.del(`/fees/${inv.dbId}`); await refresh(); return true;
    }),
    updateReminder: markDirty((id) => `rem:${id}`, updateReminder),
    approveReminder: async (id) => {
      const r = ref.current.reminders.find((x) => x.id === id); if (!r) return { ok: false };
      try {
        const res = await api.post(`/reminders/${r.dbId || r.id}/approve`, { draft: r.draft, channel: r.channel });
        dirty.current.delete(`rem:${id}`);
        await refresh();
        toast(`Sent to ${r.parent} via ${r.channel}`);
        return { ok: true, res };
      } catch (e) {
        await refresh();
        toast(e.message);
        return { ok: false, error: e.message };
      }
    },
    rejectReminder: guard(async (id) => {
      const r = ref.current.reminders.find((x) => x.id === id); if (!r) return;
      await api.post(`/reminders/${r.dbId || r.id}/reject`, {});
      dirty.current.delete(`rem:${id}`);
      await refresh();
      toast(`Rejected reminder for ${r.student}`);
    }),
    replyTicket: guard(async (id, text) => {
      const tk = ref.current.tickets.find((x) => x.id === id); if (!tk) return;
      await api.post(`/tickets/${tk.dbId}/reply`, { text }); await refresh();
    }),

    // knowledge base
    uploadDocument: guard(async (file, audience = 'parents') => {
      const fd = new FormData(); fd.append('file', file); fd.append('audience', audience);
      const doc = await api.upload('/documents', fd); await refresh();
      if (doc.status === 'failed') toast(doc.error || 'Could not read that file.');
      return doc;
    }),
    deleteDocument: guard(async (id) => { await api.del(`/documents/${id}`); await refresh(); }),
    downloadDocument: guard(async (id) => {
      const r = await api.get(`/documents/${id}/download`);
      if (r?.url) window.open(r.url, '_blank', 'noopener,noreferrer');
    }),
    reindexDocument: guard(async (id) => { await api.post(`/documents/${id}/reindex`); await refresh(); }),
    setDocumentAudience: guard(async (id, audience) => { await api.patch(`/documents/${id}`, { audience }); await refresh(); }),
    learnConversation: guard(async (id, payload) => {
      const r = await api.post(`/chat/conversations/${id}/learn`, payload || {});
      await refresh();
      toast(r?.indexed ? 'Saved to AI Knowledge Base!' : 'Saved to Knowledge Base (indexing pending).');
      return true;
    }),

    // parent
    addTicket: async ({ studentId, question, note }) => {
      try { const t = await api.post('/tickets', { studentId, question, note }); await refresh(); return t.id; }
      catch (e) { toast(e.message); return 'T-?'; }
    },
    markRead: guard(async () => { await api.patch('/notifications/read'); await refresh(); }),
    resetData: () => {},
  };

  const value = {
    ...data, classes, loading: LIVE && !!user && loadedFor !== user.id, refresh, allStudents, summary, pendingReminders, openTickets, toast, resetData,
    setAttendance, unlockAttendance, submitAttendance, draftComments, draftOne, commentAction, updateCommentText,
    editScore, saveMarks, addAssessment, removeAssessment,
    addStudent, updateStudent, deleteStudent, importStudents, markInvoicePaid, voidInvoice, updateReminder, approveReminder, rejectReminder,
    uploadDocument, deleteDocument, downloadDocument, setDocumentAudience, reindexDocument, learnConversation: async () => false, addTicket, replyTicket, markRead,
    ...live, // in live mode these replace the demo versions above
  };

  return (
    <Ctx.Provider value={value}>
      {children}
      {toasts.length > 0 && (
        <div className="pointer-events-none fixed bottom-5 right-5 z-[60] flex w-full max-w-md flex-col gap-2.5 px-4 sm:px-0">
          {toasts.map((t) => (
            <div key={t.id} className="pointer-events-auto flex items-center gap-2.5 rounded-xl border border-[#1d4e66] bg-[#0f3547] px-4 py-3 text-sm font-medium text-white shadow-lg">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[#34d399]" /><span>{t.message}</span>
            </div>
          ))}
        </div>
      )}
    </Ctx.Provider>
  );
}

// ── parent helpers ──
export function useMyChildren() {
  const { user } = useAuth();
  const { allStudents } = useSchool();
  const pid = user?.parentId ?? 'p-malik';
  return useMemo(() => allStudents.filter((s) => s.parentId === pid), [allStudents, pid]);
}
export function useChild() {
  const { childId } = useAuth();
  const kids = useMyChildren();
  return kids.find((k) => k.id === childId) ?? kids[0];
}
