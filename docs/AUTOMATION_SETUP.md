# ParentDesk Automation Layer Setup (n8n + WAHA WhatsApp / Twilio SMS / Nodemailer)

This guide covers setting up and running the two n8n automation workflows along with **WAHA** (WhatsApp HTTP API), **Nodemailer** (Email), and optional **Twilio** (SMS/WhatsApp):
1. **Automated Fee Reminders** (`n8n/workflows/automated-fee-reminders.json`)
2. **Absence Alerts** (`n8n/workflows/absence-alerts.json`)

n8n runs directly on Node.js via `n8n/start-n8n.ps1` (no Docker required for n8n). **WAHA** runs via Docker using `infra/waha/docker-compose.yml`.

---

## 1. Clone the Repository

```bash
git clone https://github.com/zainabXdev35/parentdesk.git
cd parentdesk
```

---

## 2. Configure & Start the Backend (`server/`)

1. Open a terminal in `server/` and install dependencies:
   ```bash
   cd server
   npm install
   ```
2. Copy `server/.env.example` to `server/.env` and configure:
   - **Core settings:** `MONGODB_URI`, `JWT_SECRET`, `CLIENT_URL=http://localhost:5173`.
   - **AI settings:** Set `LLM_PROVIDER=gemini` and `GEMINI_API_KEY=...` for real Gemini drafts (or `LLM_PROVIDER=mock` offline).
   - **Automation shared secret & webhooks:**
     ```env
     AUTOMATION_WEBHOOK_SECRET=change-this-to-a-long-random-automation-secret
     N8N_ABSENCE_WEBHOOK_URL=http://localhost:5678/webhook/parentdesk-absence-alert
     N8N_FEE_SEND_WEBHOOK_URL=http://localhost:5678/webhook/parentdesk-fee-reminder-send
     N8N_TIMEOUT_MS=15000
     ```
   - **Messaging delivery channels** (configure the channels you need):
     - **WhatsApp via WAHA (Docker):**
       ```env
       WHATSAPP_PROVIDER=waha
       WHATSAPP_WEBHOOK_URL=http://localhost:3001/api/sendText
       WHATSAPP_API_TOKEN=<same-key-as-WAHA_API_KEY>
       WHATSAPP_SESSION=default
       ```
     - **Email via Nodemailer (e.g. Ethereal test SMTP):** `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`
     - **SMS / WhatsApp via Twilio (optional):** `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_SMS_FROM`, `TWILIO_WHATSAPP_FROM`
3. Start the backend (and seed once on a fresh dev database if needed):
   ```bash
   npm run seed   # optional: first-time dev database only
   npm run dev
   ```

---

## 3. Configure & Start the Frontend (`client/`)

```bash
cd client
npm install
copy .env.example .env   # contains VITE_API_URL=http://localhost:5000/api
npm run dev
```
Open `http://localhost:5173` in your browser.

---

## 4. Start WAHA (WhatsApp HTTP API in Docker)

1. From `infra/waha/`:
   ```powershell
   cd infra/waha
   copy .env.example .env
   ```
2. Edit `infra/waha/.env` and set `WAHA_API_KEY` (matching `WHATSAPP_API_TOKEN` in `server/.env`), `WAHA_DASHBOARD_PASSWORD`, and `WHATSAPP_SWAGGER_PASSWORD`.
3. Start the container:
   ```powershell
   docker compose up -d
   ```
4. Open **`http://localhost:3001/dashboard/`**:
   - Sign in with your dashboard username/password (`admin` + password from `infra/waha/.env`).
   - In **Workers**, click the Key/Edit icon on `WAHA`, keep `http://localhost:3001`, enter your `WAHA_API_KEY`, and save/connect.
   - Open **Sessions → Start New**, name it **`default`**, click **Create & Start**, then click the **Login (`->]` icon)** and scan the QR code from **WhatsApp → Linked Devices → Link a Device** until status turns **`WORKING`**.

---

## 5. Start n8n & Import Both Workflows

1. From the repository root folder, run:
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\n8n\start-n8n.ps1
   ```
   *(Handles Windows machines on Node 24/26 by using portable Node v22 LTS for `n8n@1.76.1`.)*
   Open **`http://localhost:5678`** and finish local owner account setup.
2. Import both workflow JSON files:
   - **Workflows → Add workflow → `⋮` → Import from File...**
   - Import `n8n/workflows/automated-fee-reminders.json`
   - Import `n8n/workflows/absence-alerts.json`
3. In **both** workflows, check the **`Set ParentDesk Config`** (and **`Set Send Config`** in Fee Reminders) nodes:
   - `apiBaseUrl`: `http://localhost:5000/api`
   - `automationSecret`: must match `AUTOMATION_WEBHOOK_SECRET` in `server/.env`
4. Click **Save** and toggle **Active** ON (top right) for both workflows.

---

## 6. How Both Workflows Run

- **Automated Fee Reminders:**
  1. Runs daily at **8:00 AM** via `Daily 8 AM Schedule`. To trigger manually while testing, double-click **`AI Draft Reminder for Admin Approval`** and click **Test step** (avoid clicking *Test workflow* at the bottom, which waits for `Admin Approved Webhook`).
  2. Queries `GET /api/automation/overdue-fees` for unpaid invoices past `dueDate`.
  3. Calls Gemini (`POST /api/automation/fee-reminders/draft`) to draft a personalized reminder and saves it as `pending`.
  4. Admin opens **Admin → Reminder approvals**, chooses `WhatsApp`, `SMS`, or `Email`, edits if needed, and clicks **Approve & send**.
  5. Express calls `N8N_FEE_SEND_WEBHOOK_URL` → n8n routes by channel → calls `/api/automation/deliver` (WAHA / Twilio / Nodemailer) → updates reminder status to `sent`.
- **Absence Alerts:**
  1. Teacher submits attendance with a student marked `Absent` (`POST /api/attendance/submit`).
  2. Express saves attendance, creates an in-app notification, and fires `N8N_ABSENCE_WEBHOOK_URL`.
  3. n8n fetches parent contact details (`GET /api/automation/students/:id/parent-contact`), sends an alert, logs the run, and flags students with **3+ absences** for Admin attention (`POST /api/automation/absence-alerts/flag-admin`).
