# How to Run ParentDesk (With Automation Layer) Without Errors

> **Important:** Make sure you open the **`parentdesk-automation`** folder itself in VS Code (`File -> Open Folder... -> parentdesk-automation`), **not** a parent folder above it.

---

## 1. Configure `.env` Files (One-Time Setup)

### Backend (`server/.env`)
1. Copy `server/.env.example` to `server/.env`.
2. Fill in your values in `server/.env`:
   ```env
   PORT=5000
   MONGODB_URI=mongodb+srv://<username>:<password>@<cluster>.mongodb.net/parentdesk?retryWrites=true&w=majority
   JWT_SECRET=replace-with-a-long-random-secret-at-least-16-chars
   CLIENT_URL=http://localhost:5173
   LLM_PROVIDER=mock

   # Automation Layer (n8n)
   AUTOMATION_WEBHOOK_SECRET=change-this-to-a-long-random-automation-secret
   N8N_ABSENCE_WEBHOOK_URL=http://localhost:5678/webhook/parentdesk-absence-alert
   N8N_FEE_SEND_WEBHOOK_URL=http://localhost:5678/webhook/parentdesk-fee-reminder-send
   N8N_TIMEOUT_MS=8000
   ```
3. *(Optional for live external sending)* Add **one** delivery channel to `server/.env`:
   - **Email (Nodemailer)** — easiest free test inbox at https://ethereal.email:
     ```env
     SMTP_HOST=smtp.ethereal.email
     SMTP_PORT=587
     SMTP_SECURE=false
     SMTP_USER=<ethereal_user>
     SMTP_PASS=<ethereal_pass>
     SMTP_FROM=ParentDesk <noreply@brightfuture.pk>
     ```
   - **SMS / WhatsApp (Twilio):** fill in `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_SMS_FROM`, `WHATSAPP_PROVIDER=twilio`, `TWILIO_WHATSAPP_FROM`.

### Frontend (`client/.env`)
Create `client/.env` with:
```env
VITE_API_URL=http://localhost:5000/api
```

---

## 2. Install Dependencies (One-Time Setup)

In a VS Code terminal (`Ctrl + ~`), from the `parentdesk-automation` root folder:
```powershell
cd server
npm install
cd ..\client
npm install
cd ..
```

*(Only on a fresh empty dev database, seed demo accounts once:)*
```powershell
cd server
npm run seed
cd ..
```

---

## 3. Start All 3 Services (3 Separate VS Code Terminals)

Click the **`+`** button in the VS Code terminal to open 3 terminals:

### Terminal 1 — Backend API (`http://localhost:5000/api/health`)
```powershell
cd server
npm run dev
```
Wait for `✅ Connected to MongoDB` and `🚀 ParentDesk API running on http://localhost:5000`.
*(Note: visiting `http://localhost:5000/` shows "Route not found" because routes start with `/api` — check `http://localhost:5000/api/health`.)*

### Terminal 2 — React Frontend (`http://localhost:5173`)
```powershell
cd client
npm run dev
```
Open **http://localhost:5173** in your browser.

### Terminal 3 — n8n Automation Engine (`http://localhost:5678`, No Docker Needed)
Run from the `parentdesk-automation` root folder:
```powershell
powershell -ExecutionPolicy Bypass -File .\n8n\start-n8n.ps1
```
*(This script automatically uses portable Node v22 LTS for `n8n@1.76.1` if your PC has Node 24/26, preventing the `Unsupported Node version` and `kafka-javascript` build errors.)*  
Open **http://localhost:5678** when it prints `Editor is now accessible via: http://localhost:5678`.

*(Chatwoot on port 3000 is NOT required for the Automation Layer.)*

---

## 4. Import & Activate Both n8n Workflows

In n8n (**http://localhost:5678**):
1. **Workflows → Add workflow → `⋮` → Import from File...** → `n8n/workflows/automated-fee-reminders.json`
   - Click **Save**, then toggle **Active** ON (top right).
2. Import **`n8n/workflows/absence-alerts.json`**
   - Click **Save**, then toggle **Active** ON (top right).
3. *(Only if you changed `AUTOMATION_WEBHOOK_SECRET` in `server/.env` from `change-this-to-a-long-random-automation-secret`, update `automationSecret` inside each workflow's **Set ParentDesk Config** and **Set Send Config** nodes to match.)*

---

## 5. Test Both Workflows

### Automated Integration Test (Fastest Verification)
From `server/`:
```powershell
node --test scripts/automation.test.js
```

### Live Browser + n8n Test
- **Demo password for all accounts:** `Demo@12345`
- **Workflow A (Automated Fee Reminders):**
  1. In n8n, open **ParentDesk - Automated Fee Reminders** and click **Test workflow**.
  2. Log in at `http://localhost:5173` as Admin (`admin@brightfuture.pk`).
  3. Open **Reminder Approvals** → edit/pick channel → click **Approve & send**.
- **Workflow B (Absence Alerts + 3-Absence Flag):**
  1. Log in at `http://localhost:5173` as Teacher (`teacher@brightfuture.pk`).
  2. Open **Attendance → Class 8-A** → mark **Zoya Malik** as **Absent** (she has 2 prior seeded absences, so today is #3) → click **Submit attendance**.
  3. Check n8n **Executions**, Admin **Dashboard → Flagged students (3+ absences)**, and Parent (`parent@brightfuture.pk`) **Notifications**.
