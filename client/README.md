# ParentDesk – Frontend (Admin + Teacher + Parent + Platform Portals)

Stack: React 18 + Vite 5 · Tailwind CSS · React Router 6 · Recharts · Lucide Icons.

## Two modes
- **Live mode (recommended):** Create `.env` with `VITE_API_URL=http://localhost:5000/api` (see `.env.example`, or point to your deployed backend URL on Vercel). The app authenticates via JWT against `/server`, loads data from MongoDB Atlas, and persists every change. New schools can register at `/register`.
- **Demo mode:** Leave `VITE_API_URL` unset/empty to run standalone in the browser with sample data (`src/data/mock.js`) and no backend required.

## Install & Run
```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # outputs production bundle to dist/
```

## Routes
| Role | Path | Page |
|---|---|---|
| – | `/` | Interactive landing page (chat demo, absence scene, savings calculator, plans) |
| – | `/login`, `/register` | Sign in; register a school (requires invite code when `REGISTRATION_MODE=invite`) |
| Platform owner | `/platform` | All schools, plans, suspend/reinstate, Chatwoot connection, invite codes (live mode) |
| Admin | `/admin` | Dashboard (KPIs, fee + attendance charts, flagged students, automation logs) |
| Admin | `/admin/students` | Search, filter, add, edit (syncs linked parent contact & pending drafts), CSV import |
| Admin | `/admin/fees` | Invoices, status tabs, mark paid, void unpaid invoice |
| Admin | `/admin/reminders` | Approve / edit / reject AI-drafted fee reminders across WhatsApp, SMS, Email |
| Admin | `/admin/documents` | Knowledge Base: upload PDF/TXT/MD to Cloudinary, set audience, re-index, download, delete |
| Admin | `/admin/setup` | Plan usage, teachers, classes, subjects, teacher assignments, assessments, bulk invoices |
| Admin | `/admin/tickets` | **Live:** Conversations handled by AI, Chatwoot handoffs, and **Teach AI** approval queue. **Demo:** Escalated tickets |
| Admin | `/admin/assistant` | AI & Chatwoot status check + built-in console to test RAG answers without Chatwoot |
| Admin | `/admin/audit` | Audit log |
| Teacher | `/teacher` | Dashboard (class averages, flagged students, today's attendance status) |
| Teacher | `/teacher/attendance` | Mark Present/Absent/Late per class, submit (triggers parent notifications & n8n alerts) |
| Teacher | `/teacher/marks` | Pick class -> subject -> grid of assessments; teachers edit only assigned subjects |
| Teacher | `/teacher/comments` | Generate, edit, regenerate, approve, or reject AI student performance comments |
| Teacher | `/teacher/students` | Searchable roster and student detail modal |
| Parent | `/parent` | Child overview + alerts |
| Parent | `/parent/attendance` | Monthly attendance calendar |
| Parent | `/parent/fees` | Invoices and payment status |
| Parent | `/parent/progress` | Each subject vs. class average, assessment scores, approved teacher comment |
| Parent | `/parent/assistant` | **Live:** Opens the Chatwoot chat widget (`ChatWidget.jsx`). **Demo:** Built-in assistant preview |
| Parent | `/parent/notifications` | WhatsApp/SMS/email alert history |

## Architecture Notes
- API communication is centralized in `src/api.js` (attaches `Authorization: Bearer <token>` from `sessionStorage`).
- Shared state and live version polling (`GET /api/version`) live in `src/context/SchoolContext.jsx`; route guards live in `src/App.jsx` (`Protected`).
- Parents never see unapproved AI comment drafts — only comments explicitly approved by the class teacher are visible to parents.
- In Demo mode, use **Reset demo data** on the login page to restore sample state (`src/data/mock.js`).
