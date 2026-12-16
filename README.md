# ParentDesk

**ParentDesk** is a multi-tenant AI-powered School–Parent communication, academic tracking, and fee/attendance automation platform. It provides role-based portals for **Platform Owners**, **School Admins**, **Teachers**, and **Parents**, backed by a grounded Gemini RAG assistant, Chatwoot live handoff + admin feedback learning, and automated WhatsApp/Email/SMS alerts via n8n and WAHA.

---

## Key Features

- **Multi-Tenant School Portals:** Isolated per-school workspaces (`schoolId` scoping on every query), invite-code school onboarding, subscription plan limits, and monthly AI/WhatsApp usage quotas.
- **Role-Based Dashboards:**
  - **Admin:** Student management & CSV bulk import, fee invoice generation, reminder approvals, Knowledge Base PDF uploads (Cloudinary), Chatwoot conversation monitoring + **Teach AI**, and audit logs.
  - **Teacher:** Class attendance marking, assessment & score entry, and **AI-drafted student performance comments** (teacher reviews/approves before parents see them).
  - **Parent:** Child attendance calendar, fee status, subject progress vs. class averages, approved teacher comments, notifications, and live AI chat assistant.
  - **Platform Owner (`/platform`):** Manage schools, plans, suspensions, and invite codes.
- **Grounded AI Assistant (RAG) & Human Handoff:**
  - Indexes school PDF/TXT/MD documents in Gemini (`gemini-embedding-001`) with audience filtering (`parents`, `teachers`, `staff`).
  - Answers strictly from school documents and verified parent child records (supports English and **Roman Urdu**), citing document sources.
  - Automatically hands off unanswered or human-requested queries to school staff in **Chatwoot**; admins can approve staff answers into the Knowledge Base in one click (**Teach AI**).
- **Automated Reminders & Alerts (n8n + WAHA + Nodemailer/Twilio):**
  - **Automated Fee Reminders:** Scheduled daily check (`8:00 AM`) for overdue invoices → Gemini drafts polite reminders → Admin approves/edits in **Reminder Approvals** → delivers via **WhatsApp (WAHA / Meta / Twilio)**, **SMS (Twilio)**, or **Email (Nodemailer SMTP)**.
  - **Absence Alerts:** Marking a student absent triggers an n8n alert and flags students with **3+ absences** on the Admin dashboard.

---

## Technologies Used

| Layer | Technologies |
|---|---|
| **Frontend** | React 18, Vite 5, Tailwind CSS, React Router 6, Recharts, Lucide Icons |
| **Backend API** | Node.js (`>=20.19.0`), Express 5, Mongoose (MongoDB Atlas), Zod, JWT (`jsonwebtoken`), `bcryptjs`, Helmet, CORS, Express Rate Limit |
| **Document & Cloud Storage** | Cloudinary (`cloudinary`), `multer` (in-memory upload), `pdf-parse`, `csv-parse` |
| **AI & Embeddings** | Google Gemini API (Flash LLM + `gemini-embedding-001`), plus an offline `mock` provider for local testing |
| **Chat & Support Handoff** | Chatwoot (Docker: Rails, Sidekiq, PostgreSQL + `pgvector`, Redis) |
| **Workflow Automation & Messaging** | n8n (`n8n@1.76.1`), WAHA (WhatsApp HTTP API via Docker `devlikeapro/waha:noweb`), Nodemailer (SMTP), Twilio (SMS / WhatsApp) |
| **Deployment** | Vercel (Frontend), Render (Backend API), MongoDB Atlas, Cloudinary |

---

## Project Structure

```text
parentdesk/
├── client/                     # React + Vite frontend (Landing, Admin, Teacher, Parent, Platform)
│   ├── src/
│   │   ├── components/         # AppShell, ChatWidget (Chatwoot SDK), Credentials, UI primitives
│   │   ├── context/            # AuthContext, SchoolContext, TeacherUI
│   │   ├── pages/              # admin/, teacher/, parent/, platform/, Landing, Login, Register
│   │   └── utils/              # Weighted average scoring helpers
│   ├── vercel.json             # SPA rewrite rules for Vercel
│   └── package.json
├── server/                     # Node.js + Express REST API
│   ├── src/
│   │   ├── ai/                 # RAG pipeline (prompt, answer, Gemini & mock providers)
│   │   ├── config/             # env loader, MongoDB connection, subscription plan limits
│   │   ├── middleware/         # JWT auth, role checks, Zod validation, error handling
│   │   ├── models/             # Mongoose schemas (School, User, Student, Fee, Reminder, etc.)
│   │   ├── routes/             # REST endpoints + Chatwoot webhook + n8n automation routes
│   │   ├── services/           # Business logic, Cloudinary storage, WAHA/SMTP/Twilio messaging
│   │   └── utils/              # Chunking, token crypto, dates, password helpers
│   ├── scripts/                # seed, smoke-test, unit/AI/chat/automation tests, checks
│   └── package.json
├── infra/
│   ├── chatwoot/               # Docker Compose & .env.example for self-hosted Chatwoot
│   └── waha/                   # Docker Compose & .env.example for WAHA WhatsApp API
├── n8n/
│   ├── start-n8n.ps1           # Windows launcher for n8n@1.76.1 (portable Node 22 if needed)
│   └── workflows/              # automated-fee-reminders.json & absence-alerts.json
├── docs/
│   ├── CHATWOOT_SETUP.md       # Chatwoot Docker + widget + Agent Bot setup guide
│   └── AUTOMATION_SETUP.md     # n8n, WAHA, Nodemailer, and Twilio setup guide
├── samples/                    # Six sample school PDFs (including one staff-only policy doc)
├── HOW_TO_RUN.md               # Step-by-step full local startup & testing guide
└── README.md
```

---

## System Flow

1. **Portal & API:** Users sign in on the React frontend (`client/`), which calls the Express REST API (`server/`) using JWT tokens. All school records are isolated by `schoolId` in MongoDB Atlas, and uploaded Knowledge Base PDFs are stored in Cloudinary and indexed into vector chunks.
2. **AI Chat & Teach AI:** Parents/staff chat in the Chatwoot widget (`localhost:3000`). Chatwoot forwards messages via webhook to `server/` (`/api/webhooks/chatwoot`), which retrieves relevant document chunks + verified child records and replies via Gemini. Unanswered queries hand off to staff in Chatwoot, and staff replies can be approved into the Knowledge Base from **Admin → Conversations**.
3. **Automation (n8n + WAHA / Email):** Daily at 8:00 AM (or when triggered in n8n), `automated-fee-reminders.json` fetches overdue fees from `server/`, generates Gemini drafts, and queues them under **Admin → Reminder Approvals**. Once Admin clicks **Approve & send**, `server/` triggers n8n's approval webhook, which delivers through **WAHA** (`WhatsApp`), **Nodemailer** (`Email`), or **Twilio** (`SMS`). Absence marking triggers `absence-alerts.json` immediately and flags 3+ absences for Admin.

---

## Prerequisites & Dependencies

If you clone this repository, install these prerequisites on your machine:

1. **Node.js `>=20.19.0`** (LTS recommended) and `npm`
2. **MongoDB Atlas** free M0 cluster (or a MongoDB connection URI)
3. **Optional external services** (all core portal features + offline mock AI work without them):
   - **Google Gemini API key** (from Google AI Studio) for real LLM answers, embeddings, and comment/reminder drafting (`LLM_PROVIDER=mock` works offline without a key)
   - **Cloudinary account** for persistent PDF file storage/downloads
   - **Docker Desktop** (for self-hosted **Chatwoot** on port `3000` and **WAHA** WhatsApp API on port `3001`)
   - **n8n** (launched automatically via `n8n/start-n8n.ps1` with no Docker required)

---

## Quick Start (Local Development)

### 1. Clone & install npm dependencies
```bash
git clone https://github.com/zainabXdev35/parentdesk.git
cd parentdesk

cd server
npm install

cd ../client
npm install
```

### 2. Configure environment files
- **Backend (`server/.env`):** Copy `server/.env.example` to `server/.env` and set `MONGODB_URI`, `JWT_SECRET`, and `CLIENT_URL=http://localhost:5173`. (Set `LLM_PROVIDER=gemini` and `GEMINI_API_KEY` for real Gemini AI, or keep `mock` for offline testing.)
- **Frontend (`client/.env`):** Copy `client/.env.example` to `client/.env` with `VITE_API_URL=http://localhost:5000/api`.
  *(If `VITE_API_URL` is omitted, the frontend runs in standalone browser Demo mode with sample data.)*

### 3. Seed demo data & start the app
```bash
# Terminal 1 — Backend (http://localhost:5000/api/health)
cd server
npm run seed      # First time on an empty dev database only
npm run dev

# Terminal 2 — Frontend (http://localhost:5173)
cd client
npm run dev
```

### 4. Demo Login Credentials (from `npm run seed`)
Password for all seeded accounts: **`Demo@12345`**

| Role | Email | Access |
|---|---|---|
| Platform Owner | `owner@parentdesk.test` | All schools & plans (`/platform`) |
| Admin | `admin@brightfuture.pk` | Bright Future School admin portal |
| Teacher | `teacher@brightfuture.pk` | Classes 8-A & 9-B (Mathematics) |
| Parent | `parent@brightfuture.pk` | Zoya Malik (8-A) & Eman Malik (9-B) |

### 5. Optional Services & Guides
- **Full Run Guide:** [HOW_TO_RUN.md](HOW_TO_RUN.md)
- **Chatwoot (Live Chat Widget & Handoff):** [docs/CHATWOOT_SETUP.md](docs/CHATWOOT_SETUP.md)
- **n8n, WAHA WhatsApp, Email & SMS Automation:** [docs/AUTOMATION_SETUP.md](docs/AUTOMATION_SETUP.md)
- **Server & Client Details:** [server/README.md](server/README.md) · [client/README.md](client/README.md)

---

## Running Tests

From `server/`:
```bash
npm test          # 59 automated tests (unit, AI RAG, Chatwoot webhook/learning, n8n/WAHA automation)
npm run ai:check  # Verify Gemini API key & embeddings (when LLM_PROVIDER=gemini)
npm run smoke     # End-to-end API smoke suite against a running seeded server
```
