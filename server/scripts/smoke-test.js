// End-to-end check of the whole API. Steps:  1) npm run seed   2) npm run dev (leave running)   3) npm run smoke
// It creates brand-new schools with random emails, so you can run it as often as you like.
// (It signs in as the demo platform owner from `npm run seed` to create invite codes.)
import { readFileSync } from 'node:fs';
const BASE = process.env.API_URL || 'http://localhost:5000/api';
const SAMPLES = new URL('../../samples/', import.meta.url);
let passed = 0; let failed = 0;

const check = (name, ok, extra = '') => { ok ? passed++ : failed++; console.log(`${ok ? '  ✓' : '  ✗ FAIL'} ${name}${!ok && extra ? `  → ${extra}` : ''}`); };
const api = async (method, path, { token, body, form } = {}) => {
  const headers = { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(form ? {} : { 'Content-Type': 'application/json' }) };
  const res = await fetch(BASE + path, { method, headers, body: form ?? (body ? JSON.stringify(body) : undefined) });
  return { status: res.status, data: await res.json().catch(() => ({})) };
};
const upload = (token, file, audience = 'parents', name = file) => {
  const form = new FormData();
  form.append('file', new Blob([readFileSync(new URL(file, SAMPLES))], { type: file.endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream' }), name);
  form.append('audience', audience);
  return api('POST', '/documents', { token, form });
};
const section = (t) => console.log(`\n${t}`);

const run = Date.now().toString(36);
const email = (who) => `${who}.${run}@smoke.test`;
const PASSWORD = 'SmokeTest#123';
const flat = (b) => b.classes.flatMap((c) => c.students);

section('1. Platform owner, invite-only sign-up');
const owner = await api('POST', '/auth/login', { body: { email: process.env.OWNER_EMAIL || 'owner@parentdesk.test', password: process.env.OWNER_PASSWORD || 'Demo@12345' } });
check('platform owner can log in (run `npm run seed` first if this fails)', owner.status === 200 && owner.data.user?.role === 'superadmin', JSON.stringify(owner.data));
const ownerToken = owner.data.token;
check('health endpoint', (await api('GET', '/health')).data.status === 'ok');
check('sign-up page can ask the server which mode is on', ['invite', 'open'].includes((await api('GET', '/auth/config')).data.registrationMode));
const regBody = { schoolName: 'Smoke School A', adminName: 'Admin A', email: email('adminA'), password: PASSWORD };
const invite = (await api('POST', '/platform/invites', { token: ownerToken, body: { plan: 'trial', trialDays: 14, note: 'smoke' } })).data;
check('owner creates an invite code', /^PD-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(invite.code || ''), JSON.stringify(invite));
check('registration WITHOUT a code is refused (403)', (await api('POST', '/auth/register-school', { body: regBody })).status === 403);
check('registration with a made-up code is refused (403)', (await api('POST', '/auth/register-school', { body: { ...regBody, inviteCode: 'PD-FAKE-FAKE' } })).status === 403);
const regA = await api('POST', '/auth/register-school', { body: { ...regBody, inviteCode: invite.code } });
check('school A registers with a valid code (201)', regA.status === 201 && regA.data.token, JSON.stringify(regA.data));
const adminA = regA.data.token;
check('the same code cannot be used twice (403)', (await api('POST', '/auth/register-school', { body: { ...regBody, schoolName: 'Other School', email: email('other'), inviteCode: invite.code } })).status === 403);
check('duplicate email rejected', [403, 409].includes((await api('POST', '/auth/register-school', { body: { ...regBody, inviteCode: invite.code } })).status));
const inv2 = (await api('POST', '/platform/invites', { token: ownerToken, body: {} })).data;
check('weak password rejected (400)', (await api('POST', '/auth/register-school', { body: { schoolName: 'Weak School', adminName: 'W', email: email('weak'), password: '123', inviteCode: inv2.code } })).status === 400);
check('wrong password rejected (401)', (await api('POST', '/auth/login', { body: { email: email('adminA'), password: 'nope-nope' } })).status === 401);
check('correct login works', (await api('POST', '/auth/login', { body: { email: email('adminA'), password: PASSWORD } })).data.user?.role === 'admin');
check('no token → 401', (await api('GET', '/bootstrap')).status === 401);
check('school admin cannot use the platform console (403)', (await api('GET', '/platform/schools', { token: adminA })).status === 403);
const bA = (await api('GET', '/bootstrap', { token: adminA })).data;
check('new school starts on a 14-day trial with trial limits', bA.school.plan === 'trial' && bA.school.status === 'trial' && bA.school.limits.students === 50 && !!bA.school.trialEndsAt);

section('2. Admin sets up: teachers, classes, subjects');
const t = await api('POST', '/users', { token: adminA, body: { name: 'Ayesha Khan', email: email('teacher'), role: 'teacher' } });
check('admin creates a teacher (one-time password)', t.status === 201 && t.data.tempPassword);
const teacher = (await api('POST', '/auth/login', { body: { email: email('teacher'), password: t.data.tempPassword } })).data.token;
const t2 = await api('POST', '/users', { token: adminA, body: { name: 'Hassan Raza', email: email('teacher2'), role: 'teacher' } });
const cls = await api('POST', '/classes', { token: adminA, body: { name: '8-A' } });
check('class name normalised to "Class 8-A"', cls.status === 201 && cls.data.name === 'Class 8-A');
const math = (await api('POST', '/subjects', { token: adminA, body: { name: 'Mathematics' } })).data;
const eng = (await api('POST', '/subjects', { token: adminA, body: { name: 'English' } })).data;
check('admin defines custom subjects', !!math.id && !!eng.id);
check('duplicate subject name refused (409)', (await api('POST', '/subjects', { token: adminA, body: { name: 'mathematics' } })).status === 409);
check('teacher cannot create subjects (403)', (await api('POST', '/subjects', { token: teacher, body: { name: 'Hacking' } })).status === 403);
check('assign Mathematics in 8-A to Ayesha', (await api('PUT', '/class-subjects', { token: adminA, body: { classId: cls.data.id, subjectId: math.id, teacherId: t.data.user.id } })).status === 200);
check('assign English in 8-A to Hassan', (await api('PUT', '/class-subjects', { token: adminA, body: { classId: cls.data.id, subjectId: eng.id, teacherId: t2.data.user.id } })).status === 200);
const q1 = await api('POST', '/assessments', { token: teacher, body: { classId: cls.data.id, subjectId: math.id, name: 'Quiz 1', max: 20 } });
check('subject teacher adds an assessment (Quiz 1 out of 20)', q1.status === 201 && q1.data.max === 20);
check('…but NOT in a subject taught by someone else (403)', (await api('POST', '/assessments', { token: teacher, body: { classId: cls.data.id, subjectId: eng.id, name: 'Sneaky', max: 10 } })).status === 403);
await api('POST', '/assessments', { token: adminA, body: { classId: cls.data.id, subjectId: eng.id, name: 'Quiz 1', max: 10 } });

section('3. Admin imports students (+ parents)');
const imp = await api('POST', '/students/import', { token: adminA, body: { rows: [
  { name: 'Zoya Malik', class: '8-A', parent: 'Tariq Malik', phone: '0300 1112223', email: email('tariq') },
  { name: 'Eman Malik', class: '9-B', parent: 'Tariq Malik', phone: '0300 1112223', email: email('tariq') },
  { name: 'Hamza Butt', class: 'Class 8-A', parent: 'Nadeem Butt', phone: '0300 9998887', email: email('nadeem') },
  { name: 'Areeba Noor', class: '8-A', parent: 'Saima Noor', phone: '0300 5554443', email: email('saima') },
  { name: '', class: '8-A' },
] } });
check('4 students created, 1 bad row reported', imp.data.created === 4 && imp.data.errors?.length === 1, JSON.stringify(imp.data));
check('3 parent accounts (sibling shares one)', imp.data.parentsCreated === 3);
const pw = (who) => imp.data.credentials?.find((c) => c.email === email(who))?.tempPassword;

section('4. Teacher sees ONLY their own classes');
const tb = (await api('GET', '/bootstrap', { token: teacher })).data;
check('teacher has exactly 1 class (8-A, not 9-B)', tb.classes?.length === 1 && tb.classes[0].id === 'Class 8-A');
check('8-A lists both subjects; teacher may edit only Mathematics', tb.classes[0].subjects.length === 2 && tb.classes[0].subjects.find((s) => s.name === 'Mathematics').canEdit === true && tb.classes[0].subjects.find((s) => s.name === 'English').canEdit === false);
const ids = Object.fromEntries(tb.classes[0].students.map((s) => [s.name, s.id]));
const c9 = (await api('GET', '/classes', { token: adminA })).data.find((c) => c.name === 'Class 9-B');
check('teacher CANNOT mark attendance for an unassigned class (403)', (await api('POST', '/attendance/submit', { token: teacher, body: { classId: c9.id, records: [{ studentId: ids['Zoya Malik'], status: 'Absent' }] } })).status === 403);

section('5. Attendance → parent alerted');
const records = tb.classes[0].students.map((s) => ({ studentId: s.id, status: s.name === 'Zoya Malik' ? 'Absent' : 'Present' }));
const sub = await api('POST', '/attendance/submit', { token: teacher, body: { classId: tb.classes[0].dbId, records } });
check('attendance saved, 1 new alert', sub.status === 200 && sub.data.newAlerts === 1);
check('re-submitting does not alert twice', (await api('POST', '/attendance/submit', { token: teacher, body: { classId: tb.classes[0].dbId, records } })).data.newAlerts === 0);
const tariq = (await api('POST', '/auth/login', { body: { email: email('tariq'), password: pw('tariq') } })).data.token;
const pb = (await api('GET', '/bootstrap', { token: tariq })).data;
const zoya = flat(pb).find((s) => s.name === 'Zoya Malik');
check('parent sees BOTH children, Zoya absent, and an alert', flat(pb).length === 2 && zoya.status === 'Absent' && pb.notifications.some((n) => n.type === 'absence' && n.unread));

section('6. Isolation between parents and schools');
const nadeem = (await api('POST', '/auth/login', { body: { email: email('nadeem'), password: pw('nadeem') } })).data.token;
const nb = (await api('GET', '/bootstrap', { token: nadeem })).data;
check('another parent sees only their own child', flat(nb).map((s) => s.name).join() === 'Hamza Butt');
check('…and cannot read Zoya via the API (403)', (await api('GET', `/parent/children/${zoya.id}/attendance`, { token: nadeem })).status === 403);
check('…nor her scores (403)', (await api('GET', `/parent/children/${zoya.id}/scores`, { token: nadeem })).status === 403);
const inv3 = (await api('POST', '/platform/invites', { token: ownerToken, body: {} })).data;
const adminB = (await api('POST', '/auth/register-school', { body: { schoolName: 'Smoke School B', adminName: 'Admin B', email: email('adminB'), password: PASSWORD, inviteCode: inv3.code } })).data.token;
const bb = (await api('GET', '/bootstrap', { token: adminB })).data;
check('SCHOOL B sees none of school A’s classes, subjects or students', bb.classes.length === 0);
check('school B cannot touch school A’s class (404)', (await api('POST', '/attendance/submit', { token: adminB, body: { classId: tb.classes[0].dbId, records } })).status === 404);
check('school B cannot save school A’s scores (404)', (await api('PUT', `/scores/class/${tb.classes[0].dbId}/subject/${math.id}`, { token: adminB, body: { scores: [{ studentId: ids['Zoya Malik'], assessmentId: q1.data.id, score: 1 }] } })).status === 404);

section('7. Subjects: scores, validation, privacy of class averages');
const put = (token, rows, subjectId = math.id) => api('PUT', `/scores/class/${tb.classes[0].dbId}/subject/${subjectId}`, { token, body: { scores: rows } });
check('teacher saves two scores', (await put(teacher, [{ studentId: ids['Zoya Malik'], assessmentId: q1.data.id, score: 18 }, { studentId: ids['Hamza Butt'], assessmentId: q1.data.id, score: 10 }])).status === 200);
check('a score above the maximum is rejected (400)', (await put(teacher, [{ studentId: ids['Zoya Malik'], assessmentId: q1.data.id, score: 25 }])).status === 400);
check('teacher cannot save English scores (403)', (await put(teacher, [{ studentId: ids['Zoya Malik'], assessmentId: q1.data.id, score: 5 }], eng.id)).status === 403);
let pz = (await api('GET', '/bootstrap', { token: tariq })).data;
let mathCls = pz.classes.find((c) => c.id === 'Class 8-A').subjects.find((s) => s.name === 'Mathematics');
check('parent sees own score, but class average stays hidden with only 2 scores', pz.classes[0].students[0].scores[q1.data.id] === 18 && mathCls.assessments[0].classAvg === null);
await put(teacher, [{ studentId: ids['Areeba Noor'], assessmentId: q1.data.id, score: 14 }]);
pz = (await api('GET', '/bootstrap', { token: tariq })).data;
mathCls = pz.classes.find((c) => c.id === 'Class 8-A').subjects.find((s) => s.name === 'Mathematics');
check('with 3 scores the real CLASS average appears (90+50+70 → 70%)', mathCls.assessments[0].classAvg === 70, String(mathCls.assessments[0].classAvg));
check('parent never receives other children’s scores', flat(pz).every((s) => ['Zoya Malik', 'Eman Malik'].includes(s.name)) && !JSON.stringify(pz).includes(String(ids['Hamza Butt'])));
const ps = (await api('GET', `/parent/children/${zoya.id}/scores`, { token: tariq })).data;
check('parent scores endpoint groups by subject', ps.subjects.length === 2 && ps.subjects[0].assessments[0].score !== undefined);
check('clearing a score (null) works', (await put(teacher, [{ studentId: ids['Areeba Noor'], assessmentId: q1.data.id, score: null }])).status === 200);

section('8. Comments need human approval');
check('teacher saves a DRAFT comment', (await api('PUT', `/comments/${ids['Zoya Malik']}`, { token: teacher, body: { status: 'review', text: 'DRAFT: doing well.' } })).status === 200);
pz = flat((await api('GET', '/bootstrap', { token: tariq })).data).find((s) => s.name === 'Zoya Malik');
check('parent does NOT receive the unapproved draft', pz.commentStatus === 'none' && pz.commentText === '');
await api('PUT', `/comments/${ids['Zoya Malik']}`, { token: teacher, body: { status: 'approved' } });
const pa = (await api('GET', '/bootstrap', { token: tariq })).data;
check('after approval the parent gets it, plus a notification', flat(pa).find((s) => s.name === 'Zoya Malik').commentText.includes('doing well') && pa.notifications.some((n) => n.type === 'result'));

section('9. Fees');
const bulk = await api('POST', '/fees/bulk', { token: adminA, body: { term: 'November 2026', amount: 20000, dueDate: '2020-01-10' } });
check('invoices generated for all 4 students; no duplicates on re-run', bulk.data.created === 4 && (await api('POST', '/fees/bulk', { token: adminA, body: { term: 'November 2026', amount: 20000, dueDate: '2020-01-10' } })).data.created === 0);
const inv = (await api('GET', '/bootstrap', { token: tariq })).data.invoices[0];
check('parent cannot mark paid (403); school B cannot (404)', (await api('PATCH', `/fees/${inv.dbId}/pay`, { token: tariq })).status === 403 && (await api('PATCH', `/fees/${inv.dbId}/pay`, { token: adminB })).status === 404);
check('admin marks it paid; parent sees it', (await api('PATCH', `/fees/${inv.dbId}/pay`, { token: adminA })).data.status === 'paid' && (await api('GET', '/bootstrap', { token: tariq })).data.invoices.find((i) => i.dbId === inv.dbId).status === 'paid');

section('10. Knowledge Base (documents)');
const d1 = await upload(adminA, '01_Student_Handbook_2026.pdf');
check('PDF uploads, text is read and split into chunks', d1.status === 201 && d1.data.status === 'ready' && d1.data.chunks >= 1 && d1.data.pages >= 1, JSON.stringify(d1.data));
check('document defaults to audience "parents"', d1.data.audience === 'parents');
const d2 = await upload(adminA, '06_Staff_Only_Salary_and_Disciplinary_Policy.pdf', 'staff');
check('staff-only document keeps its audience', d2.data.audience === 'staff');
check('changing the audience works', (await api('PATCH', `/documents/${d2.data.id}`, { token: adminA, body: { audience: 'teachers' } })).data.audience === 'teachers');
check('a non-PDF file is refused (400)', (await upload(adminA, '01_Student_Handbook_2026.pdf', 'parents', 'virus.exe')).status === 400);
check('teachers and parents cannot upload (403)', (await upload(teacher, '05_Parent_FAQ.pdf')).status === 403 && (await upload(tariq, '05_Parent_FAQ.pdf')).status === 403);
check('admin sees the list in the dashboard data', (await api('GET', '/bootstrap', { token: adminA })).data.documents.length === 2);
check('school B sees none of them, and cannot delete one (404)', (await api('GET', '/bootstrap', { token: adminB })).data.documents.length === 0 && (await api('DELETE', `/documents/${d1.data.id}`, { token: adminB })).status === 404);
await upload(adminA, '02_Fee_Policy_and_Late_Charges.pdf');
const d4 = await upload(adminA, '03_Winter_Timetable_2026.pdf');
check('trial plan allows 3 documents: the 4th is refused with a clear message (403)', d4.status === 403 && d4.data.details?.code === 'LIMIT_REACHED', JSON.stringify(d4.data));
check('deleting a document works', (await api('DELETE', `/documents/${d1.data.id}`, { token: adminA })).data.ok === true);

section('11. Plans, limits, suspension (platform owner)');
const schools = (await api('GET', '/platform/schools', { token: ownerToken })).data;
const A = schools.find((s) => s.name === 'Smoke School A' && s.admin?.email === email('adminA').toLowerCase());
check('owner sees the school with usage counts', !!A && A.counts.students === 4 && A.counts.teachers === 2);
check('owner lowers the student limit to 4 …', (await api('PATCH', `/platform/schools/${A.id}`, { token: ownerToken, body: { limits: { students: 4 } } })).status === 200);
const over = await api('POST', '/students', { token: adminA, body: { name: 'Extra Student', className: '8-A' } });
check('… and a 5th student is refused (403 LIMIT_REACHED)', over.status === 403 && over.data.details?.code === 'LIMIT_REACHED', JSON.stringify(over.data));
await api('PATCH', `/platform/schools/${A.id}`, { token: ownerToken, body: { plan: 'standard' } });
check('upgrading to Standard raises the limits → the student is accepted', (await api('POST', '/students', { token: adminA, body: { name: 'Extra Student', className: '8-A' } })).status === 201);
const v0 = (await api('GET', '/version', { token: adminA })).data.version;
await api('GET', '/bootstrap', { token: adminA });
check('GET requests do not change the data version', (await api('GET', '/version', { token: adminA })).data.version === v0);
await api('POST', '/subjects', { token: adminA, body: { name: 'Physics' } });
check('any change increases the version (so apps know to reload)', (await api('GET', '/version', { token: adminA })).data.version > v0);
check('owner suspends the school', (await api('PATCH', `/platform/schools/${A.id}`, { token: ownerToken, body: { status: 'suspended' } })).data.status === 'suspended');
const locked = await api('GET', '/students', { token: adminA });
check('suspended school is locked out of the API (403 SCHOOL_LOCKED)', locked.status === 403 && locked.data.details?.code === 'SCHOOL_LOCKED');
const lb = (await api('GET', '/bootstrap', { token: adminA })).data;
check('…but the app still gets a clear lock message to show', lb.locked?.reason === 'suspended' && lb.classes.length === 0);
check('parents of a suspended school are locked out too', (await api('GET', '/bootstrap', { token: tariq })).data.locked?.reason === 'suspended');
await api('PATCH', `/platform/schools/${A.id}`, { token: ownerToken, body: { status: 'active' } });
check('owner reinstates it → everything works again', (await api('GET', '/students', { token: adminA })).status === 200);
check('platform owner cannot read a school’s students (403)', (await api('GET', '/students', { token: ownerToken })).status === 403);
check('owner can delete an UNUSED invite, not a used one', (await api('DELETE', `/platform/invites/${inv2.code}`, { token: ownerToken })).status === 200 && (await api('DELETE', `/platform/invites/${invite.code}`, { token: ownerToken })).status === 409);

section('12. Tickets, notifications, audit');
const tk = await api('POST', '/tickets', { token: tariq, body: { studentId: zoya.id, question: 'Is there a bus service to the new campus?' } });
check('parent raises a ticket; admin sees it', tk.status === 201 && (await api('GET', '/bootstrap', { token: adminA })).data.tickets.some((x) => x.id === tk.data.id));
check('admin replies; parent is notified', (await api('POST', `/tickets/${tk.data.dbId}/reply`, { token: adminA, body: { text: 'Yes, routes next week.' } })).data.status === 'resolved' && (await api('GET', '/bootstrap', { token: tariq })).data.notifications.some((n) => n.title.includes(tk.data.id)));
await api('PATCH', '/notifications/read', { token: tariq });
check('"mark all read" works', (await api('GET', '/bootstrap', { token: tariq })).data.notifications.every((n) => !n.unread));
const audit = (await api('GET', '/audit', { token: adminA })).data;
check('audit log recorded teacher, admin and platform actions', ['Submitted attendance', 'Saved marks', 'Uploaded document', 'Account updated', 'Assigned subject'].every((a) => audit.some((x) => x.action === a)));
check('school B’s audit log does not include school A’s actions', !(await api('GET', '/audit', { token: adminB })).data.some((a) => a.action === 'Submitted attendance'));

console.log(`\n${failed === 0 ? '🎉' : '⚠️'}  ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
