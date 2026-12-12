# ParentDesk

```
parentdesk/
├── client/    React app: landing page, admin, teacher, parent and platform-owner portals
├── server/    Node + Express + MongoDB API (auth, multi-school, plans, subjects, knowledge base)
└── samples/   Six sample PDFs for testing the Knowledge Base (one is staff-only)
```

**Run both** (two terminals):
1. `cd server` → follow `server/README.md` (database, `.env`, `npm install`, `npm run dev`, `npm run seed`)
2. `cd client` → create `client/.env` with `VITE_API_URL=http://localhost:5000/api` → `npm install` → `npm run dev`

Without `VITE_API_URL` the client runs as the offline demo (sample data in the browser, no backend needed).

Already used the earlier version? Read "Upgrading from Day 1" in `server/README.md` (one command: `npm run migrate`).
