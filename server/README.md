# ParentDesk Server (Day 1)

The backend: **Node.js + Express** (the web server) talking to **MongoDB Atlas** (the database).
It provides real login, real storage, keeps every school's data separate, and (since Foundation v2) runs the
**commercial layer**: invite-only registration, plans with enforced limits, a platform-owner console,
custom subjects and the Knowledge Base for the chatbot.

```
server/
├── .env.example          ← copy to ".env" and fill in (secrets live here, never on GitHub)
├── scripts/
│   ├── seed.js           ← fills the database with a ready-made demo school
│   ├── smoke-test.js     ← 80 automatic checks against the running API
│   ├── unit.test.js      ← 8 unit tests (chunking, averages, quotas, migration)
│   ├── migrate-v2.js     ← upgrades version-1 data (run once if you already used Day 1)
│   └── create-superadmin.js  ← creates the platform-owner login
└── src/
    ├── server.js         ← starts the program (connect database → listen for requests)
    ├── app.js            ← builds the app: security, then all the routes
    ├── config/           ← reads .env, connects to MongoDB, plans.js = what each plan allows
    ├── models/index.js   ← WHAT we store (schools, users, students, attendance, fees, …)
    ├── middleware/       ← checkpoints every request passes through (login? role? valid data? errors)
    ├── routes/           ← the URLs the frontend calls, one file per topic
    ├── services/         ← business rules (who may see what, building the dashboard data)
    └── utils/            ← small helpers (dates, passwords, errors)
```

## Setup (about 20 minutes)

You need **Node 20.19 or newer**. Check with `node -v` (install the current LTS from nodejs.org if lower).

### 1. Create your free database (MongoDB Atlas)
1. Sign in at **mongodb.com/atlas** → **Create** a free **M0** cluster (any region near you).
2. **Database Access** → *Add New Database User*: pick a username and password → *Read and write to any database*.
   - Tip: use only letters and numbers in the password. Symbols like `@` or `#` must be URL-encoded in step 4.
3. **Network Access** → *Add IP Address* → *Allow access from anywhere* (`0.0.0.0/0`). Fine for development; tighten before real launch.
4. **Database → Connect → Drivers** → copy the connection string. It looks like:
   `mongodb+srv://myuser:<password>@cluster0.abcde.mongodb.net/?retryWrites=true&w=majority`
   Replace `<password>` with your password and add the database name `parentdesk` before the `?`:
   `mongodb+srv://myuser:MyPass123@cluster0.abcde.mongodb.net/parentdesk?retryWrites=true&w=majority`

### 2. Configure and run
```bash
cd server
npm install
copy .env.example .env        # Mac/Linux: cp .env.example .env
```
Open `.env` and paste your connection string into `MONGODB_URI`. Set `JWT_SECRET` to any long random text.
```bash
npm run dev
```
You should see `✅ Connected to MongoDB` and `🚀 ParentDesk API running on http://localhost:5000`.
Open **http://localhost:5000/api/health** in the browser. It should show `{"status":"ok",...}`.

### 3. Load demo data and prove it works
In a **second terminal** (leave the server running):
```bash
cd server
npm run seed      # creates "Bright Future School": 16 students, 4 subjects, fees, attendance, invite codes
npm run smoke     # 80 checks against the live API (needs the seed, because it logs in as the platform owner)
npm test          # 8 unit tests
```
Demo logins (password for all: `Demo@12345`):

| Role | Email | Sees |
|---|---|---|
| Platform owner | `owner@parentdesk.test` | every school, at `/platform` |
| Admin | `admin@brightfuture.pk` | whole school |
| Teacher | `teacher@brightfuture.pk` | Classes 8-A and 9-B · teaches **Mathematics** |
| Teacher | `teacher2@brightfuture.pk` | same classes · teaches **English and Science** |
| Parent | `parent@brightfuture.pk` | Zoya Malik (8-A) and Eman Malik (9-B) |

`npm run seed` also prints two invite codes (`PD-DEMO-1111`, `PD-DEMO-2222`) so you can register a brand-new school at `/register`.

> The demo accounts are for development only. **Never run `npm run seed` against a database that holds a real school's data**, and delete the demo platform owner before going live (see "Going live" below).

### 4. Connect the React app
In `client/`, create a file named `.env` containing:
```
VITE_API_URL=http://localhost:5000/api
```
Restart `npm run dev` in `client/`. The app is now in **live mode**: real login, real database.
Delete that line (or the file) to go back to the offline demo with sample data.

## The AI layer (the assistant)

```
question ──► asked for a person?  ──yes──► hand off
   │
   ├─► search the school's documents (only those this person's AUDIENCE allows)
   ├─► verified parent? add THEIR children's record (fees, attendance, marks, approved comment)
   ├─► nothing relevant at all? ──────────► hand off (no AI call, no cost)
   ├─► monthly AI allowance left? ────────► otherwise hand off
   ├─► ask the model; it MUST cite a source ► otherwise hand off
   └─► any AI error ──────────────────────► hand off politely (the chat never just breaks)
```
Everything lives in `src/ai/` (prompt, providers, the answering pipeline) and `src/services/` (search, indexing, identity, child record).

**Two engines, one setting.** `LLM_PROVIDER=mock` (default) runs fully offline with simple sentence matching: perfect for development and tests.
`LLM_PROVIDER=gemini` uses Google's Gemini: put a key from aistudio.google.com in `GEMINI_API_KEY`, leave `LLM_MODEL=auto` (it picks the newest Flash model your key can use; Google renames models often), then check it:
```bash
npm run ai:check      # tests the key, embeddings and a sample answer, and says what to fix
npm run index         # (re)builds the searchable numbers for all documents (after switching engine)
```
Uploads are indexed automatically in the background. If you change engine or `EMBEDDING_DIMS`, run `npm run index`.

> **Free tier is for development only.** On Gemini's free tier, prompts may be used by Google to improve its products; the paid tier does not do this. Use sample data only until you are on a paid plan, and before any real school's data goes in.

**Who is chatting?** A person is *verified* only if (a) their chat identifier carries a signature made by this server (portal users), or (b) they write on a WhatsApp-type channel from exactly one parent's phone number. A website visitor typing a phone number is never trusted. Unverified people get school information only, never a child's record.

**Handoff.** The assistant hands over when it is asked for a person, finds nothing relevant, has no AI allowance left, is unsure, or fails. In Chatwoot the conversation is set to *Open* with a private note for staff; the assistant stays silent until it is back to *Pending*.

**Chatwoot connection.** `docs/CHATWOOT_SETUP.md` has the full step-by-step. `npm run chatwoot:check` verifies it.

### Testing
```bash
npm test          # 50 tests: pure logic, the AI building blocks, and the full chat flow through a fake Chatwoot
npm run smoke     # 80 checks against the running API (needs npm run seed first)
```
The tests use a **fake Gemini** and a **fake Chatwoot** (`scripts/mock-gemini.js`, `scripts/mock-chatwoot.js`), so they need no internet, key or Docker. They cannot prove the real services behave identically: the first real connection is on your machine, which is what `ai:check` and `chatwoot:check` are for.

## Upgrading from Day 1
If your Atlas database already contains Day 1 data (schools, students, the old single-subject marks):
```bash
cd server
npm install              # new package: pdf-parse
npm run migrate          # converts old marks into subjects; upgrades Day 1 schools to the Standard plan
```
It is safe to run twice. Without it, version-1 schools have an unknown plan and no subjects.

## The commercial layer (what is new)

**Registration is invite-only by default** (`REGISTRATION_MODE=invite` in `.env`). A new school needs a one-time code from you.

1. Create your platform-owner login (once): `npm run create-superadmin -- you@company.com "A long password" "Your Name"`
2. Log in to the app and open **/platform**. Create an invite code (choose a plan and trial length). Send it to the school.
3. The school registers at `/register` with that code, gets a 14-day trial, and an admin account.
4. In the console you can change a school's plan, extend its trial, suspend it (everyone is locked out with a clear message) and reinstate it.

`REGISTRATION_MODE=open` lets anyone start a trial (limits still apply), which is useful for a public demo.

**Plans and limits** live in `src/config/plans.js` (placeholder numbers: set your own). The server enforces them:
adding a student, teacher or document beyond the plan is refused with a clear message.
`src/services/usage.js` counts AI replies and WhatsApp messages per school per month. The AI and messaging phases call `consume()` before each one, so a school can never exceed its cap.

**Change detection.** Every successful change increments the school's `dataVersion`. The React app polls the tiny `GET /api/version` (every 10 s) and reloads everything only when the number changed. This replaced "reload everything every 20 seconds".

## Subjects, assessments and scores
Each school defines its own subjects. The model has four parts, all scoped by `schoolId`:

| Record | Meaning | Who manages it |
|---|---|---|
| Subject | "Mathematics" | admin |
| ClassSubject | "Mathematics is taught in Class 8-A by Ms. Ayesha" | admin |
| Assessment | "Quiz 1, out of 20" in that class and subject | admin or that subject's teacher |
| Score | one student's mark for one assessment (no record = not entered) | admin or that subject's teacher |

- A teacher can enter marks **only** for subjects assigned to them. Assigning a subject also gives the teacher the class (attendance and comments).
- A student's average = weighted mean of each score as a percentage of its maximum (`services/scoring.js`, mirrored in `client/src/utils/scoring.js`).
- **Class averages** are computed over the whole class but shown only when 3 or more students have a score, so a parent can never work out another child's mark.

## Knowledge Base (documents)
Admins upload PDF, TXT or MD files (max `MAX_UPLOAD_MB`, default 8). Each is checked by extension **and** real file signature, read, split into ~800-character chunks and stored with the school's id. Every document has an **audience**: `parents` (anyone), `teachers` (staff and teachers), `staff` (admins only). The chatbot, when built, may only quote documents whose audience matches the person asking.
Embeddings and search arrive in the AI phase (`indexed` stays `false` until then). Sample PDFs are in `../samples/` (one is deliberately staff-only, to test audiences).

## Going live (checklist)
- [ ] Delete the demo platform owner and create your own: `npm run create-superadmin`
- [ ] Do not seed the production database. Delete the "Bright Future" demo school if it exists.
- [ ] Set a long random `JWT_SECRET`, and `NODE_ENV=production`
- [ ] Set `CLIENT_URL` to your real website address only
- [ ] Keep `REGISTRATION_MODE=invite` until email verification (Brevo) is connected
- [ ] Review the plan numbers in `config/plans.js`

## How a request flows (the one idea to understand)
`Browser → app.js (helmet, cors, rate-limit) → requireAuth (who are you?) → requireRole (are you allowed?) → validate (is the data sane?) → route code (filters by YOUR schoolId) → MongoDB → JSON back`

## Why one school can never see another school's data
1. Every record (except the school itself) has a `schoolId`.
2. `schoolId` is read from the **login token** by `requireAuth`, never from what the browser sends.
3. Every query includes it (`{ schoolId: req.user.schoolId, … }`), so a record from another school simply isn't found (404).
`npm run smoke` tests this directly (section 6).

## API cheat-sheet
All routes start with `/api`. Everything except `/health` and `/auth/*` needs the header `Authorization: Bearer <token>`.

| Method + path | Who | What |
|---|---|---|
| `POST /auth/register-school` | anyone with an invite code | new school + its first admin |
| `POST /auth/login` | anyone | returns `{ token, user }` |
| `GET /auth/me`, `POST /auth/change-password` | logged in | profile, change own password |
| `GET /bootstrap` | all roles | everything the user's screens need (filtered by role) |
| `POST /users`, `GET /users?role=teacher` | admin | create / list teachers |
| `GET/POST /classes`, `PATCH /classes/:id` | admin (+teacher read) | classes, assign teachers |
| `GET/POST /students`, `POST /students/import` | admin | add one / import CSV (creates parent accounts) |
| `POST /attendance/submit` | teacher of class, admin | submit today's attendance; alerts parents |
| `POST /fees/bulk`, `GET /fees`, `PATCH /fees/:id/pay` | admin | invoices |
| `GET /curriculum`, `POST /subjects`, `DELETE /subjects/:id` | admin | subjects of the school |
| `PUT /class-subjects`, `DELETE /class-subjects/:id` | admin | who teaches which subject in which class |
| `POST/PATCH/DELETE /assessments` | admin or the subject's teacher | tests inside a subject |
| `PUT /scores/class/:classId/subject/:subjectId` | admin or the subject's teacher | save scores (null clears one) |
| `GET/POST/PATCH/DELETE /documents` | admin | the Knowledge Base |
| `GET /version` | any user | tiny "has anything changed?" check |
| `POST /webhooks/chatwoot?token=…` | Chatwoot only (token + signature) | incoming chat events |
| `GET /chat/config` | parent, teacher, admin | what the browser needs to open the chat bubble, with a signed identity |
| `GET /chat/status`, `POST /chat/test` | admin | what is connected; try the assistant as a visitor, parent, teacher or admin |
| `POST /comments/draft` | teacher of the class | AI drafts (saved for review; approved comments are never overwritten) |
| `POST /documents/:id/reindex` | admin | rebuild a document's searchable numbers |
| `PATCH /platform/schools/:id/chat` | platform owner | connect a school to its Chatwoot (secrets are write-only) |
| `GET/PATCH /platform/schools`, `GET/POST/DELETE /platform/invites` | platform owner | manage schools and invite codes |
| `GET /auth/config` | anyone | tells the sign-up page whether an invite code is needed |
| `PUT /comments/:studentId` | teacher of class | save/approve a comment (parents see only approved) |
| `POST /tickets`, `POST /tickets/:id/reply` | parent / admin | questions the chatbot couldn't answer |
| `PATCH /notifications/read` | parent | mark all read |
| `GET /parent/children[/:id/attendance\|fees\|scores]` | parent | only their own children |
| `GET /audit` | admin | who did what |

CSV import columns: `name, class, parent, phone, email` (a parent account is created from `email`; a family with several children shares one account).

## Troubleshooting
| Message | Fix |
|---|---|
| `Missing setting "MONGODB_URI"` | You didn't create `.env` (copy `.env.example`). |
| `querySrv ENOTFOUND` / `ECONNREFUSED` | Wrong connection string, or no internet. Re-copy it from Atlas. |
| `bad auth : Authentication failed` | Wrong DB username/password. URL-encode symbols (`@` → `%40`, `#` → `%23`). |
| `Server selection timed out` | Atlas **Network Access** doesn't allow your IP (add `0.0.0.0/0`). |
| `EADDRINUSE` | Port 5000 is taken: change `PORT` in `.env` (and `VITE_API_URL` to match). |
| Browser says `CORS` error | `CLIENT_URL` in `.env` must match the frontend address exactly (`http://localhost:5173`). Restart the server after editing. |
| `Too many attempts` | Login rate limit (20 per 15 min). Wait, or raise `AUTH_RATE_MAX` for local testing. |
| Sign-up says "Registration is by invitation" | Create an invite code in `/platform`, or set `REGISTRATION_MODE=open` for local testing. |
| `403 … plan allows up to N …` | The school reached a plan limit. Change its plan or limits in `/platform`. |
| Smoke test fails at step 1 | Run `npm run seed` first (it creates the platform owner the test logs in as). |

## Where the next phase plugs in
Search the code for `AUTOMATION PHASE`:
- **Automation phase:** n8n webhooks and the WhatsApp/email channel providers (`routes/attendance.js`, `services/helpers.js`), daily fee-reminder drafts (`reminders` in `services/bootstrap.js`), calling `consume(schoolId, 'whatsapp')`.

## Known limits
- Alerts are **in-app notifications** for now; real WhatsApp/email arrives in the automation phase. The assistant already understands verified WhatsApp senders, but the WhatsApp connection itself (WAHA) is not built yet.
- Scanned (image-only) PDFs cannot be read yet. Passage search compares numbers in plain JavaScript (fine for a school's documents); for very large collections swap `services/vector.js` for MongoDB Atlas Vector Search.
- The "3 or more absences" flag counts total absences; the *consecutive-days* rule comes with automation.
- The dashboard payload is still one call per change (not paged). For a 1,000-student school it measured about 0.6 MB; per-screen paging is planned for later.
- Parents get a temporary password shown once to the admin; emailing it (Brevo) is in the automation phase.
