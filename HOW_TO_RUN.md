# How to Run ParentDesk Locally (Full Stack)

Open the cloned **`parentdesk`** repository folder in VS Code (`File -> Open Folder... -> parentdesk`).

---

## Prerequisites
- **Node.js `>=20.19.0`** and **npm**
- **MongoDB Atlas** cluster (allow your IP / `0.0.0.0/0` under Network Access)
- **Docker Desktop** *(required only if running Chatwoot on port `3000` or WAHA WhatsApp on port `3001`)*

---

## 1. Install Dependencies (One-Time Setup)

From the repository root folder (`parentdesk/`):
```powershell
cd server
npm install
cd ..\client
npm install
cd ..
```

---

## 2. Configure `.env` Files (One-Time Setup)

### Backend (`server/.env`)
1. Copy `server/.env.example` to `server/.env`.
2. Fill in your values in `server/.env`:
   ```env
   PORT=5000
   MONGODB_URI=mongodb+srv://<username>:<password>@<cluster>.mongodb.net/parentdesk?retryWrites=true&w=majority
   JWT_SECRET=replace-with-a-long-random-secret-at-least-16-chars
   CLIENT_URL=http://localhost:5173

   # AI: use "mock" offline, or "gemini" with your key from aistudio.google.com
   LLM_PROVIDER=mock
   GEMINI_API_KEY=
   AI_REPLY_LANGUAGE=auto         # or "roman-urdu"
   CHAT_AUTO_LEARN=false          # false = Admin approval ("Teach AI"), true = auto-learn

   # Automation Layer (n8n)
   AUTOMATION_WEBHOOK_SECRET=change-this-to-a-long-random-automation-secret
   N8N_ABSENCE_WEBHOOK_URL=http://localhost:5678/webhook/parentdesk-absence-alert
   N8N_FEE_SEND_WEBHOOK_URL=http://localhost:5678/webhook/parentdesk-fee-reminder-send
   N8N_TIMEOUT_MS=8000
   ```
3. *(Optional for live Email, WhatsApp, SMS, and file downloads)* Configure in `server/.env`:
   - **Cloudinary (PDF storage):** `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`
   - **Email (Nodemailer / Ethereal):** `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`
   - **WhatsApp (WAHA):** `WHATSAPP_PROVIDER=waha`, `WHATSAPP_WEBHOOK_URL=http://localhost:3001/api/sendText`, `WHATSAPP_API_TOKEN`, `WHATSAPP_SESSION=default`
   - **SMS / Twilio WhatsApp:** `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_SMS_FROM`, `TWILIO_WHATSAPP_FROM`

### Frontend (`client/.env`)
Copy `client/.env.example` to `client/.env`:
```env
VITE_API_URL=http://localhost:5000/api
```

---

## 3. Seed Demo Data (First Time Only)
On a fresh empty development database:
```powershell
cd server
npm run seed
cd ..
```
*(Demo password for all seeded accounts: `Demo@12345`.)*

---

## 4. Start the Core Services

### Terminal 1 — Backend API (`http://localhost:5000/api/health`)
```powershell
cd server
npm run dev
```
Wait for `Connected to MongoDB` and `ParentDesk API running on http://localhost:5000`.
*(Note: opening `http://localhost:5000/` returns "Route not found" because all routes begin with `/api` — check `http://localhost:5000/api/health`.)*

### Terminal 2 — React Frontend (`http://localhost:5173`)
```powershell
cd client
npm run dev
```
Open **http://localhost:5173** in your browser.

---

## 5. Optional: Automation & Chat Services

### n8n Automation Engine (`http://localhost:5678`)
From the repository root folder:
```powershell
powershell -ExecutionPolicy Bypass -File .\n8n\start-n8n.ps1
```
*(Automatically downloads/uses portable Node v22 LTS for `n8n@1.76.1` if your system runs Node 24/26.)*

In n8n (`http://localhost:5678`):
1. Import **`n8n/workflows/automated-fee-reminders.json`** and **`n8n/workflows/absence-alerts.json`**.
2. In each workflow, check **Set ParentDesk Config** (and **Set Send Config**) so `apiBaseUrl` is `http://localhost:5000/api` and `automationSecret` matches `AUTOMATION_WEBHOOK_SECRET` in `server/.env`.
3. Click **Save** and toggle **Active** ON (top right) for both workflows.

### WAHA WhatsApp API (`http://localhost:3001/dashboard/`, Docker)
```powershell
cd infra/waha
copy .env.example .env    # set WAHA_API_KEY and dashboard password
docker compose up -d
```
Connect the worker in the WAHA dashboard with your `WAHA_API_KEY`, create & start the `default` session, and scan the QR code under **WhatsApp -> Linked Devices**.

### Chatwoot Chat Interface (`http://localhost:3000`, Docker)
See [docs/CHATWOOT_SETUP.md](docs/CHATWOOT_SETUP.md) for preparing Postgres/Redis, starting `infra/chatwoot`, and linking the Agent Bot webhook.

---

## 6. Verify & Test

### Automated Test Suite
From `server/`:
```powershell
npm test
```
Runs 59 tests covering unit logic, Gemini/RAG grounding, Chatwoot webhooks & Teach AI learning, and n8n/WAHA/Twilio automation.

### Live Browser & Automation Checks
- **Workflow A (Automated Fee Reminders):**
  1. Generate an overdue invoice under **Admin -> School setup** (set a past due date).
  2. In n8n (`ParentDesk - Automated Fee Reminders`), double-click **AI Draft Reminder for Admin Approval** and click **Test step** to run the overdue check immediately (otherwise it runs daily at 8:00 AM).
  3. In ParentDesk (**Admin -> Reminder approvals**), choose `WhatsApp` / `Email` / `SMS` and click **Approve & send**.
- **Workflow B (Absence Alerts + 3-Absence Flag):**
  1. Log in as Teacher (`teacher@brightfuture.pk`).
  2. Open **Attendance -> Class 8-A** -> mark **Zoya Malik** as **Absent** -> click **Submit attendance**.
  3. Check n8n **Executions**, Admin **Dashboard -> Flagged students (3+ absences)**, and Parent (`parent@brightfuture.pk`) **Notifications**.
