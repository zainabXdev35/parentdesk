# ParentDesk Server

The backend API for ParentDesk: **Node.js + Express 5 + Mongoose (MongoDB Atlas)** providing multi-tenant isolation (`schoolId`), JWT authentication, Knowledge Base RAG search (Gemini + offline mock), Cloudinary document storage, Chatwoot webhook integration + feedback learning, and n8n/WAHA/Nodemailer/Twilio automation.

```text
server/
├── .env.example              ← copy to ".env" and fill in (never commit ".env")
├── scripts/
│   ├── seed.js               ← seeds "Bright Future School" demo data + invite codes
│   ├── smoke-test.js         ← automated API checks against a running seeded server
│   ├── unit.test.js          ← unit tests (chunking, scoring, quotas, crypto, CRUD)
│   ├── ai.test.js            ← AI RAG, grounding, audience & Gemini provider tests
│   ├── chat.test.js          ← Chatwoot webhook security, handoff & Teach AI tests
│   ├── automation.test.js    ← n8n fee reminders, absence alerts & WAHA delivery tests
│   ├── ai-check.js           ← verifies Gemini API key & embeddings
│   ├── chatwoot-check.js     ← verifies Chatwoot connectivity & webhook checks
│   ├── index-documents.js    ← re-indexes Knowledge Base documents
│   ├── migrate-v2.js         ← upgrades v1 schema data to v2 subjects/plans
│   └── create-superadmin.js  ← creates a platform-owner account
└── src/
    ├── server.js             ← entry point (connectDB → listen → index pending docs)
    ├── app.js                ← Express app (helmet, cors, rate limits, routes, errors)
    ├── config/               ← env loader, MongoDB connection, subscription plan limits
    ├── models/index.js       ← Mongoose schemas (School, User, Student, Fee, Reminder, etc.)
    ├── middleware/           ← auth, role guards, Zod validation, change tracking, errors
    ├── routes/               ← REST routes + /api/webhooks/chatwoot + /api/automation/*
    ├── services/             ← business rules, Cloudinary storage, WAHA/SMTP/Twilio messaging
    └── ai/                   ← RAG pipeline (prompt, answer, Gemini & offline mock providers)
```

---

## Setup

Requires **Node.js `20.19.0` or newer** (`node -v`).

### 1. Create a MongoDB Atlas database
1. Sign in at **mongodb.com/atlas** → create a free **M0** cluster.
2. **Database Access** → add a database user (letters and numbers in the password avoid URL-encoding issues) with *Read and write to any database*.
3. **Network Access** → add your current IP (or `0.0.0.0/0` for cloud hosts like Render).
4. **Database → Connect → Drivers** → copy the connection string and add the database name (`parentdesk`) before `?`:
   `mongodb+srv://myuser:MyPass123@cluster0.abcde.mongodb.net/parentdesk?retryWrites=true&w=majority`

### 2. Configure and run
```bash
cd server
npm install
copy .env.example .env        # Mac/Linux: cp .env.example .env
```
Fill in `MONGODB_URI`, `JWT_SECRET`, and `CLIENT_URL` in `.env`, then start:
```bash
npm run dev
```
You should see `Connected to MongoDB` and `ParentDesk API running on http://localhost:5000`. Verify `http://localhost:5000/api/health` returns `{"status":"ok",...}`.

### 3. Seed demo data & run tests
In a second terminal:
```bash
cd server
npm run seed      # seeds "Bright Future School": students, subjects, fees, attendance, invite codes
npm test          # runs 59 automated tests (unit, AI RAG, Chatwoot, automation/WAHA)
npm run smoke     # end-to-end API checks against the running seeded server
```

Demo logins (password for all: **`Demo@12345`**):

| Role | Email | Sees |
|---|---|---|
| Platform owner | `owner@parentdesk.test` | All schools (`/platform`) |
| Admin | `admin@brightfuture.pk` | Whole school |
| Teacher | `teacher@brightfuture.pk` | Classes 8-A and 9-B · **Mathematics** |
| Teacher | `teacher2@brightfuture.pk` | Classes 8-A and 9-B · **English and Science** |
| Parent | `parent@brightfuture.pk` | Zoya Malik (8-A) and Eman Malik (9-B) |

> Demo accounts are for development only. Never run `npm run seed` against a production database containing real school data.

### 4. Connect the React frontend
In `client/`, create `.env` containing:
```env
VITE_API_URL=http://localhost:5000/api
```

---

## The AI Layer (RAG + Chatwoot + Teach AI)

```text
question ──► asked for a person?  ──yes──► hand off to Chatwoot staff
   │
   ├─► vector search school documents (filtered by AUDIENCE: parents / teachers / staff)
   ├─► verified parent? attach THEIR children's live record (fees, attendance, marks, approved comments)
   ├─► nothing relevant? ────────────────► hand off (no LLM call)
   ├─► monthly AI quota left? ───────────► otherwise hand off
   ├─► ask Gemini; MUST cite a source ───► otherwise hand off
   └─► any AI error ─────────────────────► polite handoff (conversation never breaks)
```

- **Two AI modes:** `LLM_PROVIDER=mock` runs offline for development/tests; `LLM_PROVIDER=gemini` uses Google Gemini Flash + `gemini-embedding-001`.
- **Reply language:** Set `AI_REPLY_LANGUAGE=auto` or `roman-urdu`.
- **Feedback Learning (`CHAT_AUTO_LEARN`):**
  - `false` (**Option A**, default): staff replies in Chatwoot are queued under **Admin → Conversations → Teach AI** for 1-click admin approval into the Knowledge Base.
  - `true` (**Option B**): staff replies are indexed into the Knowledge Base automatically.
- **Verification commands:**
  ```bash
  npm run ai:check       # tests Gemini API key, embeddings, and sample RAG answer
  npm run index          # re-indexes all Knowledge Base documents
  npm run chatwoot:check # verifies Chatwoot API & webhook signature checks
  ```

---

## Knowledge Base & Cloudinary Storage
Admins upload PDF, TXT, or MD files (up to `MAX_UPLOAD_MB`, default `8 MB`). Files are validated by extension and magic bytes, stored in **Cloudinary** (`services/storage.js`) when configured so original files remain downloadable via signed URLs, and split into ~800-character overlapping chunks for vector search (`services/vector.js`). Six sample PDFs are included in `../samples/` (one is `staff`-only to test audience isolation).

---

## Automation Layer (n8n + WAHA + Email/SMS)
- **Fee Reminders:** `GET /api/automation/overdue-fees` → `POST /api/automation/fee-reminders/draft` (Gemini drafts pending approval) → Admin approves in UI → `N8N_FEE_SEND_WEBHOOK_URL` → `POST /api/automation/deliver` (WAHA WhatsApp / Twilio SMS / Nodemailer Email) → `POST /api/automation/fee-reminders/status`.
- **Absence Alerts:** `POST /api/attendance/submit` records attendance and triggers `N8N_ABSENCE_WEBHOOK_URL`, logging parent alerts and flagging students with 3+ absences (`POST /api/automation/absence-alerts/flag-admin`).
- See [docs/AUTOMATION_SETUP.md](../docs/AUTOMATION_SETUP.md) for full n8n and WAHA configuration.

---

## Multi-Tenancy & Commercial Layer
1. Every school-owned record carries `schoolId`.
2. `schoolId` is read strictly from the verified JWT (`requireAuth`), never from request parameters.
3. Registration mode supports `REGISTRATION_MODE=invite` (invite codes created in `/platform`) or `open`.
4. Subscription plans (`src/config/plans.js`) enforce student/teacher/document limits and monthly AI reply / WhatsApp quotas (`src/services/usage.js`).
5. Change detection increments `school.dataVersion` on writes; the frontend polls `GET /api/version` to refresh only when data changes.

---

## API Cheat-Sheet
All endpoints start with `/api`. Protected routes require `Authorization: Bearer <token>`, while `/api/automation/*` requires `x-automation-secret`.

| Method + Path | Who | Purpose |
|---|---|---|
| `GET /health` | public | Server health check |
| `POST /auth/register-school`, `POST /auth/login` | public | School signup (with invite code) and JWT login |
| `GET /auth/me`, `POST /auth/change-password` | logged in | Profile and password update |
| `GET /bootstrap` | all roles | Role-scoped initial portal state |
| `GET /version` | logged in | Lightweight change counter poll |
| `POST /users`, `GET /users?role=teacher` | admin | Create and manage teachers |
| `GET/POST /classes`, `PATCH /classes/:id` | admin (+teacher read) | Classes and teacher assignments |
| `GET/POST/PATCH/DELETE /students`, `POST /students/import` | admin | Manage students, CSV import, sync linked parent contacts |
| `POST /attendance/submit` | teacher of class, admin | Submit attendance and trigger absence alerts |
| `GET/POST /fees`, `POST /fees/bulk`, `PATCH /fees/:id/pay` | admin | Generate and manage fee invoices |
| `GET /curriculum`, `POST/DELETE /subjects`, `PUT /class-subjects` | admin | Subjects and teacher mappings |
| `POST/PATCH/DELETE /assessments`, `PUT /scores/class/:classId/subject/:subjectId` | admin / assigned teacher | Assessments and marks |
| `GET/POST/PATCH/DELETE /documents`, `POST /documents/:id/reindex`, `GET /documents/:id/download` | admin | Knowledge Base documents & Cloudinary downloads |
| `POST /comments/draft`, `PUT /comments/:studentId` | teacher of class | AI performance comment drafts and approvals |
| `GET /chat/config`, `GET /chat/status`, `POST /chat/test` | portal / admin | Chatwoot widget config, diagnostics, and AI test console |
| `POST /chat/conversations/:id/learn` | admin | Approve Chatwoot staff reply into Knowledge Base (**Teach AI**) |
| `POST /webhooks/chatwoot?token=...` | Chatwoot | Incoming Chatwoot events & staff replies |
| `GET/POST /reminders`, `POST /reminders/:id/approve`, `POST /reminders/:id/reject` | admin | Review and send AI fee reminders |
| `GET/POST /automation/*` | n8n (`x-automation-secret`) | Overdue fee queries, AI draft creation, delivery, and logging |
| `GET/PATCH /platform/schools`, `PATCH /platform/schools/:id/chat`, `GET/POST/DELETE /platform/invites` | platform owner | Multi-school management, Chatwoot config, invite codes |

---

## Troubleshooting
| Message | Fix |
|---|---|
| `Missing setting "MONGODB_URI"` | Copy `.env.example` to `.env` and fill in values. |
| `querySrv ENOTFOUND` / `Server selection timed out` | Verify `MONGODB_URI` and allow your IP (`0.0.0.0/0`) in MongoDB Atlas **Network Access**. |
| Browser says `CORS` error / `Cannot reach the server` | Ensure `CLIENT_URL` in `.env` (or Render) matches the frontend origin exactly with no trailing `/`. |
| `WAHA error (401)` | Verify `WHATSAPP_API_TOKEN` matches `WAHA_API_KEY` in `infra/waha/.env` and `WHATSAPP_WEBHOOK_URL` ends with `/api/sendText`. |
| `SMTP` timeout on free cloud hosts (e.g., Render Free) | Free web services block outbound SMTP ports (`25`/`465`/`587`); use **WhatsApp (WAHA HTTPS)** or an HTTPS email API in production. |
