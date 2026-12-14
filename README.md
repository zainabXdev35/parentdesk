# ParentDesk

```
parentdesk/
├── client/    React app: landing page, admin, teacher, parent and platform-owner portals
├── server/    Node + Express + MongoDB API (auth, multi-school, plans, subjects, knowledge base, AI assistant)
├── infra/     Docker files (Chatwoot, the chat interface)
├── n8n/       Importable n8n workflows (Automated Fee Reminders & Absence Alerts)
├── docs/      CHATWOOT_SETUP.md and AUTOMATION_SETUP.md: step-by-step guides
└── samples/   Six sample PDFs for the Knowledge Base (one is staff-only, to test audiences)
```

**Run it** (two terminals):
1. `cd server` → follow `server/README.md` (database, `.env`, `npm install`, `npm run dev`, `npm run seed`)
2. `cd client` → create `client/.env` with `VITE_API_URL=http://localhost:5000/api` → `npm install` → `npm run dev`

The AI works **offline by default** (`LLM_PROVIDER=mock`): try it at *Admin → AI assistant* with no keys and no Docker.
For real Gemini answers see "The AI layer" in `server/README.md`; for the chat bubble and staff inbox see `docs/CHATWOOT_SETUP.md`; for n8n automation workflows see `docs/AUTOMATION_SETUP.md`.

Without `VITE_API_URL` the client runs as the offline demo (sample data in the browser, no backend needed).
Already used an earlier version? Read "Upgrading" in `server/README.md` (`npm run migrate`).
