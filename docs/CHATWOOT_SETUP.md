# Setting up Chatwoot (the chat interface) on your own computer

**What you are building.** Parents chat with the school assistant in a bubble inside the ParentDesk portal. That chat window is
**Chatwoot's**, not ours. Chatwoot also gives your staff an inbox. When the assistant cannot answer, the same conversation is
handed to a person there.

```
Parent's browser ── chat bubble (Chatwoot widget) ──► CHATWOOT (Docker, http://localhost:3000)
                                                          │  ① new message: "webhook"
                                                          ▼
                                       PARENTDESK SERVER (http://localhost:5000)
                                       finds the answer (your documents + the parent's own record)
                                                          │  ② reply through Chatwoot's API
                                                          ▼
                                                    Parent sees the reply
                                       Not sure? → status "Open" → your staff take over in Chatwoot
```

> **Honest notes before you start**
>
> - This guide was written from Chatwoot's documentation. Menu names move between Chatwoot versions; if a label differs, look for the closest one.
> - Chatwoot is heavy. Chatwoot's own docs list **4 GB of RAM** as the minimum. On an 8 GB PC this works if you follow Step 1 (limit Docker's memory) and close other heavy programs.
> - Run `npm run chatwoot:check` (in `server/`) at any point: it tells you what is missing.
> - **Try the assistant first without any of this:** log in as the admin → **AI assistant** page → "Try the assistant". It works with no Chatwoot, so you can test your documents and answers before connecting a chat.

---

## Step 1. Install Docker Desktop and limit its memory (15 minutes)

1. Download **Docker Desktop for Windows** from docker.com and install it (accept the **WSL 2** option). Restart when asked.
2. Open Docker Desktop once, and wait until it says **Engine running**.
3. **Limit memory (important on an 8 GB PC).** Press `Win+R`, type `%UserProfile%` and press Enter. Create a file named `.wslconfig` there (note the dot, no `.txt`) containing:
   ```
   [wsl2]
   memory=4GB
   processors=2
   swap=2GB
   ```
4. Open Command Prompt and run `wsl --shutdown`, then start Docker Desktop again.
5. Check it works: `docker --version` and `docker compose version` should both print a version.

## Step 2. Start Chatwoot (10 minutes)

In Command Prompt:

```bash
cd path\to\parentdesk\infra\chatwoot
copy .env.example .env
```

Open `infra\chatwoot\.env` in VS Code and change the three values marked **CHANGE**:

- `SECRET_KEY_BASE`: run `node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"` and paste the output.
- `POSTGRES_PASSWORD`: make up a password (letters and numbers only).
- `REDIS_PASSWORD` **and** the same word inside `REDIS_URL`.

Then:

```bash
docker compose run --rm rails bundle exec rails db:chatwoot_prepare
docker compose up -d
docker compose ps
```

The first command prepares the database (a few minutes). After `up -d`, wait about two minutes, then open **http://localhost:3000**.
The first visit asks you to create the **super-admin** account and your first workspace (called an _account_). Do that now.

> If a container keeps restarting, run `docker compose logs rails --tail 50`. "Out of memory" means raise `memory=` in `.wslconfig` to 5GB (and close Chrome tabs).

## Step 3. Create the website chat bubble (the "inbox")

1. Look at your browser address: `.../app/accounts/1/...`. That number (`1`) is your **account number**. Write it down.
2. **Settings → Inboxes → Add Inbox → Website.**
   - Website name: `Bright Future School`
   - Website domain: `localhost:5173` (where the ParentDesk portal runs; use your real domain later)
   - Finish the wizard. On the last screen, Chatwoot shows a code snippet containing `websiteToken: '…'`. Copy that token: it is your **website inbox token**.
3. Open the inbox: **Settings → Inboxes → your inbox → Settings → Configuration**. Find **Identity validation**:
   - Copy the token shown there: it is your **HMAC token** (keep it secret).
   - Turn on **Enforce user identity validation** if you see it.

## Step 4. Create the assistant bot

1. **Settings → Agent Bots** (older versions: _Settings → Integrations → Agent Bots_) → **Add bot**.
   - Name: `ParentDesk assistant`
   - **Outgoing webhook URL**:
     `http://host.docker.internal:5000/api/webhooks/chatwoot?token=PUT-YOUR-LONG-RANDOM-WEBHOOK-TOKEN-HERE`
     (`host.docker.internal` means "your computer", seen from inside Docker. Make up the long random token yourself; you will paste the same one into `server/.env` in Step 5.)
2. Open the bot and copy its **access token** (and its **webhook secret** if shown).
3. Connect the bot to the inbox: **Inbox → Settings → Bot Configuration →** choose `ParentDesk assistant`.
   From now on, new conversations start as **Pending**: that means "the bot is in charge".

> **If Chatwoot rejects the webhook address.** A 2026 security advisory reports that older Chatwoot versions did not block private or local webhook addresses, so newer versions may refuse `host.docker.internal`. If that happens, give Chatwoot a **public** address for your server using a tunnel. Download **cloudflared** from Cloudflare's website, then run
> `cloudflared tunnel --url http://localhost:5000`
> It prints an address like `https://something.trycloudflare.com`. Use
> `https://something.trycloudflare.com/api/webhooks/chatwoot?token=…` as the webhook URL. (The address changes each time you restart the tunnel.)

## Step 5. Tell ParentDesk about Chatwoot

Edit `server/.env`:

```
CHATWOOT_BASE_URL=http://localhost:3000
CHATWOOT_PUBLIC_URL=http://localhost:3000
CHATWOOT_BOT_TOKEN=<the bot's access token>
CHATWOOT_WEBHOOK_TOKEN=<the same long random token you put in the webhook URL>
CHATWOOT_WEBHOOK_SECRET=<the bot's webhook secret, if Chatwoot showed one>
```

Restart the server (`npm run dev`), then run `npm run chatwoot:check`. Every line should show ✓.

Now connect **the school**: log in as the platform owner → **/platform** → the school's row → **Connect** → enter the
**account number**, **website inbox token** and **HMAC token** → Save. (These secrets are write-only: saved, never shown again.)
_Shortcut for the demo school:_ put `CHATWOOT_DEMO_ACCOUNT_ID`, `CHATWOOT_DEMO_WEBSITE_TOKEN`, `CHATWOOT_DEMO_HMAC_TOKEN` in `.env` and run `npm run seed`.

## Step 6. Test it

1. Log in as the parent (`parent@brightfuture.pk`). A chat bubble appears at the bottom right of the portal.
2. Ask **"Fee kab due hai?"** → an answer with _Source: Fee Policy…_.
3. Ask **"Has my fee been paid?"** → an answer about _your own child_, marked "From your child's school record".
4. Ask **"I want to speak to a real person"** → the bot says it passed the question on. In Chatwoot the conversation turns **Open** with a private note for staff, and the admin's **Conversations** page shows it under "Needs a person".
5. Reply as a staff member in Chatwoot. The bot stays silent while the conversation is Open.

## When something does not work

| Problem                                                         | Likely cause and fix                                                                                                                                                                                                      |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No chat bubble in the portal                                    | The school is not connected (Step 5), the website domain in Step 3 does not match where you opened the portal, or Chatwoot is not running (`docker compose ps`).                                                          |
| Bubble works but the bot never answers                          | The bot is not connected to the inbox (Step 4.3); Chatwoot cannot reach the webhook (see the tunnel note); or `CHATWOOT_WEBHOOK_TOKEN` differs from the one in the URL. Watch the server window while you send a message. |
| Server log says "Invalid webhook token / signature"             | The token in the URL, or the signing secret in `.env`, does not match Chatwoot's.                                                                                                                                         |
| Bot answers in the server log but nothing appears in Chatwoot   | Wrong `CHATWOOT_BOT_TOKEN`, or the account number saved for the school is wrong.                                                                                                                                          |
| Handoff message appears but the conversation does not turn Open | Your Chatwoot version rejected the status change. Set it manually in Chatwoot for now and tell me the version.                                                                                                            |
| Bot gives a handoff for everything                              | Documents are not indexed yet (admin → Knowledge base should say _Searchable by AI_), or with real Gemini the cut-off `AI_MIN_SCORE` is too strict. Use the **AI assistant** page to test.                                |
| Docker keeps restarting / PC freezes                            | Memory: lower other programs, or raise `memory=` in `.wslconfig`.                                                                                                                                                         |

## Later, for real schools

- **One workspace per school, created automatically.** Chatwoot's Platform API can create accounts, users and bots, but only on a self-hosted install: that is why we run Chatwoot ourselves. We will add this when the first real school is onboarded.
- **Hosting.** Chatwoot is several services. Put it on a small always-on server (or a Railway template), not on a laptop.
- **WhatsApp and the other channels** (Facebook, Instagram) are added as extra inboxes in the same Chatwoot; the assistant already treats a verified WhatsApp number as proof of identity. The WhatsApp connection (WAHA for the demo, the official API for real schools) is the next phase.
