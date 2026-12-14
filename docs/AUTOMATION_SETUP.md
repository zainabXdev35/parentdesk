# ParentDesk Automation Layer Setup (n8n + WhatsApp / Twilio SMS / Nodemailer)

This guide walks you through running the updated ParentDesk project in VS Code and connecting the two n8n workflows from the proposal:
1. **Automated Fee Reminders** (`n8n/workflows/automated-fee-reminders.json`)
2. **Absence Alerts** (`n8n/workflows/absence-alerts.json`)

Docker is **not required** — you can run n8n directly with `npx n8n` (Node.js) or use Docker if you prefer.

---

## 1. Extract & Open in VS Code

1. Extract the ZIP file to a folder on your computer (for example, `parentdesk-automation`).
2. Open **VS Code** → **File → Open Folder...** → select `parentdesk-automation`.

---

## 2. Configure & Start the Backend (`server/`)

1. Open a terminal in VS Code (`Ctrl + ~`) and go to `server`:
   ```bash
   cd server
   npm install
   ```
2. Copy `.env.example` to `.env` (if `.env` does not already exist) and fill in your values:
   - **Required existing settings**: `MONGODB_URI`, `JWT_SECRET`, `CLIENT_URL=http://localhost:5173`.
   - **AI settings**: Keep `LLM_PROVIDER=mock` to test offline, or set `LLM_PROVIDER=gemini` and `GEMINI_API_KEY=...` for real Gemini drafts.
   - **Automation shared secret**:
     ```env
     AUTOMATION_WEBHOOK_SECRET=replace-with-a-long-random-secret
     N8N_ABSENCE_WEBHOOK_URL=http://localhost:5678/webhook/parentdesk-absence-alert
     N8N_FEE_SEND_WEBHOOK_URL=http://localhost:5678/webhook/parentdesk-fee-reminder-send
     ```
   - **Delivery channels** (configure whichever channels you want live delivery on; unconfigured channels will return a clear error instead of pretending messages were sent):
     - **Email (Nodemailer)**: set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`
     - **SMS (Twilio)**: set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_SMS_FROM`
     - **WhatsApp**: set `WHATSAPP_PROVIDER` (`twilio`, `meta`, or `waha`) plus the matching credentials in `server/.env.example`
3. Start the backend (and optionally seed demo data once on an empty test database):
   ```bash
   npm run seed   # optional: only for a fresh dev/demo database
   npm run dev
   ```

---

## 3. Configure & Start the Frontend (`client/`)

1. Open a **second terminal** in VS Code:
   ```bash
   cd client
   npm install
   ```
2. Create `client/.env` containing:
   ```env
   VITE_API_URL=http://localhost:5000/api
   ```
3. Start Vite:
   ```bash
   npm run dev
   ```
4. Open `http://localhost:5173` in your browser.

---

## 4. Start n8n & Import Both Workflows (No Docker Needed)

1. Open a **third terminal** in VS Code (from the `parentdesk-automation` root folder) and run:
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\n8n\start-n8n.ps1
   ```
   *(This automatically handles Windows PCs running Node 24/26 by using a portable Node v22 LTS copy for `n8n@1.76.1`, since n8n requires Node 18–22.)*
   Open `http://localhost:5678` in your browser and finish the local n8n owner setup.
2. Import both workflow JSON files:
   - Click **Workflows → Add workflow → ⋮ (menu) → Import from File...**
   - Import `n8n/workflows/automated-fee-reminders.json`
   - Import `n8n/workflows/absence-alerts.json`
3. In **each** imported workflow, click the **Set ParentDesk Config** (and **Set Send Config** in Fee Reminders) node and verify:
   - `apiBaseUrl`: `http://localhost:5000/api`
   - `automationSecret`: must match `AUTOMATION_WEBHOOK_SECRET` in `server/.env`
4. Toggle **Active** ON (top-right switch) for both workflows in n8n.

> Note: When n8n is active, its production webhook URLs use `/webhook/...`. While testing inside the n8n editor with **Listen for test event**, n8n uses `/webhook-test/...`.

---

## 5. How Both Workflows Run

- **Automated Fee Reminders**:
  1. Runs daily at 8:00 AM (or click **Test workflow** in n8n to run immediately).
  2. Queries MongoDB (`GET /api/automation/overdue-fees`) for unpaid invoices past `dueDate`.
  3. Calls ParentDesk's AI (`POST /api/automation/fee-reminders/draft`) to generate a personalized reminder and saves it as `pending`.
  4. Admin opens **Admin → Reminder Approvals** in ParentDesk, edits/picks channel (`WhatsApp`, `SMS`, `Email`), and clicks **Approve & send**.
  5. Express calls the n8n send webhook → n8n routes by channel → delivers via WhatsApp / Twilio / Nodemailer → logs & updates status to `sent`.
- **Absence Alerts**:
  1. Teacher submits attendance with a student marked `Absent` (`POST /api/attendance/submit`).
  2. Express saves attendance, creates the in-app notification, and triggers `N8N_ABSENCE_WEBHOOK_URL`.
  3. n8n looks up the linked parent (`GET /api/automation/students/:id/parent-contact`), sends an instant notification, logs the run, and flags the student for Admin attention when `totalAbsences >= 3` (`POST /api/automation/absence-alerts/flag-admin`).
