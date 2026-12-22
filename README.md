# Bakery Loyalty — QR Check-in, Owner Dashboard & WhatsApp Automation

A mobile-friendly website for a bakery counter:

- **Customer side** — one QR code at the counter. New customers sign up (name, WhatsApp number, birth date, **unticked** consent checkbox) and get a WhatsApp welcome. Returning customers enter only their phone number to log a visit (one visit per day).
- **Owner dashboard** — password-protected stats, customer list with search/filters/Excel export, editable message/offer text and day thresholds, and message delivery history.
- **WhatsApp automation** — official WhatsApp Business Cloud API with approved templates; a daily check sends birthday wishes, 10-day inactive offers, and 20-day "We miss you" messages, once per period, only with consent, and stops on `STOP`.

---

## 1. Low-cost tech stack & hosting

| Layer | Choice | Why |
| --- | --- | --- |
| Runtime | **Node.js 22+ / 24** | Single process for web + scheduler |
| Web server | **Express** (2 runtime packages total: `express`, `qrcode`) | Small, familiar, no build step |
| Database | **SQLite** via Node's built-in `node:sqlite` | Zero DB server, zero native compilation, file-based, ACID, WAL mode |
| Frontend | Plain HTML + CSS + vanilla JS | No framework toolchain, fast on mobile data |
| Excel export | Built-in minimal `.xlsx` writer | Real `.xlsx` file, no heavy dependency |
| HTTPS | **Caddy** (automatic free Let's Encrypt certs) | One-line reverse proxy |
| Scheduler | In-process timer **or** free external cron | No paid queue/worker |
| Hosting | **Small VPS: Hetzner CX22 (~€4–5/mo)** or **Render Starter (~$7/mo with persistent disk)** | One server, one SQLite file, backups included |

**Recommended:** Hetzner CX22 (2 vCPU / 4 GB RAM) + Ubuntu + Caddy + systemd. Total ~€5/month plus any Meta WhatsApp conversation charges. If you prefer zero server admin, use Render with a persistent disk (or Railway/Fly.io with a volume) — just make sure the disk persists across deploys, otherwise SQLite data is lost.

> **Important:** Run **one** app instance against one SQLite file. For multiple instances, switch to Postgres and disable the in-app scheduler (`ENABLE_SCHEDULER=false`) and call `POST /api/cron/daily` from a single external cron job.

---

## 2. Build step by step

### Stage 1 — Form + database (done first)

Files: `src/db.js`, `src/visits.js`, `src/phone.js`, `src/routes/public.js`, `public/index.html`, `public/css/style.css`, `public/js/checkin.js`, `src/qr.js`, `public/qr.html`.

```bash
npm install
npm run setup          # creates .env with owner password hash + secrets
npm start
# Open http://localhost:3000 and http://localhost:3000/qr
```

What works at this stage:
- Sign-up saves `name`, E.164-normalised `phone`, `birth_date`, `consent` (default `0`), and logs the customer's first visit.
- Returning check-in accepts a phone number only; `UNIQUE(customer_id, visit_date)` guarantees one visit per day.
- Phone numbers are normalised so `98765 43210`, `+919876543210`, and `00919876543210` all match the same customer (default country code from `DEFAULT_COUNTRY_CODE`).
- Sign-up with consent calls `sendWelcome()`; before Meta credentials are configured it runs in **simulated mode** (logged, not sent).

### Stage 2 — Private owner dashboard

Files: `src/auth.js`, `src/settings.js`, `src/xlsx.js`, `src/routes/admin.js`, `public/admin.html`, `public/js/admin.js`.

- `/admin` login uses a scrypt-hashed password and a signed `HttpOnly`, `SameSite=Lax` session cookie (12 hours), plus login rate limiting and JSON/Origin CSRF checks.
- Overview shows today's, this month's and total visits with **new vs returning** breakdowns (a visit counts as "new" if it is that customer's first visit ever).
- Customer list: name, WhatsApp number, birth date, first visit, last visit, visit count, status badges, search, sort, filters (**Inactive**, **Upcoming birthdays**, **No consent**, **Stopped**), opt-out toggle, delete, and **Excel `.xlsx` export** of the current view.
- Message history with status filters (sent/delivered/failed) and error details.
- Settings page edits message text, offer details, "days without a visit" thresholds, birthday window, bakery name and time zone. Shows the approved template names in use.

### Stage 3 — WhatsApp Cloud API automation

Files: `src/whatsapp.js`, `src/routes/webhook.js`, `src/scheduler.js`, `src/run-daily.js`, `src/backup.js`.

- `sendTemplate()` calls Meta's `/messages` endpoint with an approved template + body parameters and stores a `message_log` row with a unique `dedupe_key` before calling the API.
- Webhook `GET /webhook/whatsapp` verifies the challenge token; `POST /webhook/whatsapp` validates `X-Hub-Signature-256` (HMAC-SHA256), deduplicates payloads, updates `sent → delivered/read/failed`, and marks customers who reply `STOP` as permanently opted out.
- Daily check runs in-process at `DAILY_CHECK_HOUR` (shop time zone) **and** can be triggered by `POST /api/cron/daily` with header `x-cron-secret: <CRON_SECRET>` (for cron-job.org / GitHub Actions / system cron). You can also run it manually from the dashboard or `node src/run-daily.js`.

---

## 3. Daily automation rules

The daily check evaluates customers with `consent = 1` and `opted_out_at IS NULL`:

| Condition | Message | Dedupe key (once per period) |
| --- | --- | --- |
| Today is their birth date (shop time zone) | Birthday wish + birthday offer | `birthday:<id>:<year>` |
| No visit for ≥ `inactive_days_1` (default 10) and < `inactive_days_2` | Offer | `inactive10:<id>:<last_visit_date>` |
| No visit for ≥ `inactive_days_2` (default 20) | "We miss you" | `inactive20:<id>:<last_visit_date>` |

- **Once per inactive period:** because the key includes `last_visit_date`, checking in resets the period automatically and the sequence can start again after 10/20 days of new inactivity.
- **Birthday wins** over an inactive nudge on the same day, so nobody gets two messages on their birthday.
- **Consent & STOP:** no message is sent unless the customer ticked the consent box; an inbound `STOP` (or `unsubscribe`, `opt out`, `cancel`) permanently stops all automated messages. Meta errors `131026`/`131049` also mark the customer as opted out.
- **Retries:** failed API calls retry on the next daily run up to 3 attempts, then stop.
- **Simulated mode:** when Meta credentials are missing or `WHATSAPP_SIMULATE=true`, messages are recorded in history with a `simulated` badge so you can test the full flow safely.

---

## 4. Accounts & keys you need

### A. Hosting (for live use)
1. **Hetzner Cloud** account + one CX22 Ubuntu VM (~€4–5/mo), **or** Render/Railway account with a persistent volume.
2. **Domain name** (e.g. `bakery.example.com`) with an A record pointing to the server. Caddy obtains a free HTTPS certificate automatically.

### B. Meta WhatsApp Business Cloud API
1. **Facebook / Meta account** and a **Meta Business Suite** account for the bakery.
2. **Business verification** in Business Manager (required for higher messaging limits; start with Tier 1 = 1,000 unique customers/24h, then verify to raise limits).
3. A **dedicated business phone number** for WhatsApp (a SIM or landline you can verify by SMS/voice; it must not be in use by the normal WhatsApp Business app — or migrate that number to the Cloud API).
4. Create an app at **[developers.facebook.com](https://developers.facebook.com/)** → **My Apps → Create App → "Connect with customers through WhatsApp"**. (Official step-by-step guide: https://developers.facebook.com/docs/whatsapp/cloud-api/get-started — start from that page or the homepage, as Meta's deep links like `/apps` can redirect.)
5. In **WhatsApp → API Setup**, link your Business Manager and phone number. Copy:
   - **Phone Number ID** → `WHATSAPP_PHONE_NUMBER_ID`
   - **WhatsApp Business Account ID** (for reference in Business Manager)
6. **System User Access Token** (long-lived; Meta currently issues 60-day tokens, or non-expiring for some Business portfolios): open **https://business.facebook.com/** → select your Business → **Business settings** → **System Users** → **Add** → **Assign Assets** (App: *Manage app / Full control*; WhatsApp account: *Manage WhatsApp Business accounts / Full control*) → **Generate token** → tick `business_management`, `whatsapp_business_messaging` and `whatsapp_business_management` → copy once → `WHATSAPP_ACCESS_TOKEN`. For a quick first test, the temporary **"Generate access token"** button in **API Setup** also works (short-lived).
7. **App Secret**: App Settings → Basic → App Secret → `WHATSAPP_APP_SECRET`.
8. **Webhook** (App Dashboard → WhatsApp → Configuration):
   - Callback URL: `https://bakery.example.com/webhook/whatsapp`
   - Verify token: any random string you choose → `WHATSAPP_VERIFY_TOKEN`
   - Subscribe to fields: **`messages`** (delivery statuses + inbound `STOP` replies). Click **Verify and save**.
9. **Create and submit 4 approved message templates** in Business Manager → **Message Templates** (English, `en`). Use the exact variable layout below.

### C. Suggested approved templates

Create these with a **body** containing the variables shown. The fixed wording is what Meta approves; the dashboard edits the *variable values* (message text, offer details, bakery name, customer name) so you can change offers without re-approval. Changing the fixed wording requires submitting a new/updated template to Meta.

| Template name (put in `.env`) | Category | Approved body text |
| --- | --- | --- |
| `welcome_message` | Utility or Marketing | `Hi {{1}}, welcome to {{2}}! 🎉 {{3}}` |
| `birthday_offer` | Marketing | `Happy Birthday {{1}}! 🎂 {{2}} — {{3}} Love, {{4}}` |
| `inactive_offer` | Marketing | `Hi {{1}}, we haven't seen you at {{2}} lately. {{3}} {{4}}` |
| `we_miss_you` | Marketing | `Hi {{1}}, we miss you at {{2}}! {{3}}` |

Variable mapping: `{{1}}` = customer first name, `{{2}}` / `{{4}}` = bakery name or offer (see `buildCampaigns()` in `src/whatsapp.js`), remaining variables = editable text/offer from the dashboard. Add a footer/CTA button in Meta only if you wish — body parameters remain the same. Keep each variable value under 400 characters (enforced by the settings form) to stay within Meta's limits.

> **Cost note:** Meta's WhatsApp pricing changes by country and over time; service conversations inside the 24-hour window are typically free, while approved marketing template conversations may be billed. Check current rates in Meta Business Manager → **Billing** before launching campaigns.

### D. App secrets generated locally
Run `npm run setup` — it creates `.env` with:
- `OWNER_PASSWORD_HASH` (scrypt hash of your dashboard password; never stored in plain text)
- `SESSION_SECRET` (signs session cookies)
- `CRON_SECRET` (protects the external cron endpoint)
- `WHATSAPP_VERIFY_TOKEN` (webhook verification)

---

## 5. Configuration

Copy `.env.example` to `.env` and fill in the keys above, or run `npm run setup` first (it creates `.env` and prompts for URL, country code, time zone and owner password).

| Variable | Meaning |
| --- | --- |
| `PUBLIC_BASE_URL` | Exact URL encoded in the printable QR (e.g. `https://bakery.example.com`) |
| `DEFAULT_COUNTRY_CODE` | Digits only, e.g. `91` for India, `1` for US/Canada; lets customers type 10-digit local numbers |
| `SHOP_TIMEZONE` | IANA name, e.g. `Asia/Kolkata` (can also be changed in the dashboard) |
| `COOKIE_SECURE` | `true` behind HTTPS |
| `WHATSAPP_SIMULATE` | `true` to log messages without sending |
| `ENABLE_SCHEDULER` / `DAILY_CHECK_HOUR` | In-app daily check (default 09:00 shop time) |

---

## 6. Printable QR code

1. Set `PUBLIC_BASE_URL` to your real HTTPS domain.
2. Open `/qr` while signed in (or directly — it contains no customer data).
3. Click **Print QR card**. It prints a clean A4 card with a high-resolution SVG QR, title, instructions and the URL. Print at actual size and place at the counter.

The same QR serves both flows: the page has **"New here? Join"** and **"Returning · Check in"** tabs.

---

## 7. Security & privacy

- Passwords hashed with `scrypt` + random salt; comparisons use `crypto.timingSafeEqual`.
- Signed, `HttpOnly`, `SameSite=Lax` session cookies (`Secure` in production); login rate limiting; JSON-only mutations with Origin check.
- All SQL uses parameterised statements; SQLite WAL mode with foreign keys enabled.
- Webhook requests verified by HMAC-SHA256 signature; cron endpoint verified by `CRON_SECRET`; both use constant-time comparison.
- Consent is **unticked by default** and recorded with a timestamp; `STOP` sets a permanent opt-out flag; no customer data is sent to WhatsApp without consent.
- Owner can mark/opt-out or delete any customer (deleting cascades to visit history; message log keeps the phone but drops the customer link).
- Keep `.env` and `data/` private and excluded from git. Run `npm run backup` daily (creates `data/backups/bakery-YYYY-MM-DD.sqlite`, keeps 14 days).
- For GDPR/DPDP-style requests, use the Excel export to provide a customer's data and the Delete button to erase it.

---

## 8. Deploying on a Hetzner VPS (example)

```bash
# On the server
sudo apt update && sudo apt install -y nodejs npm caddy
# Install Node 24 if apt gives an older version: https://nodejs.org/en/download
sudo mkdir -p /opt/bakery && sudo chown $USER:$USER /opt/bakery
cd /opt/bakery
git clone <your-repo> .
npm ci
cp .env.example .env && npm run setup   # fill in Meta keys too
sudo caddy reverse-proxy --from bakery.example.com --to :3000
# Or in /etc/caddy/Caddyfile:
# bakery.example.com {
#   reverse_proxy localhost:3000
# }
# sudo systemctl reload caddy

# Run as a systemd service
sudo tee /etc/systemd/system/bakery.service >/dev/null <<'EOF'
[Unit]
Description=Bakery Loyalty App
After=network.target
[Service]
Type=simple
WorkingDirectory=/opt/bakery
ExecStart=/usr/bin/node src/server.js
Restart=always
Environment=NODE_ENV=production
[Install]
WantedBy=multi-user.target
EOF
sudo systemctl enable --now bakery

# Daily backup at 23:30
(crontab -l 2>/dev/null; echo "30 23 * * * cd /opt/bakery && node src/backup.js") | crontab -
```

If you disable the in-app scheduler (`ENABLE_SCHEDULER=false`), add a daily cron call instead:

```bash
0 9 * * * curl -fsS -X POST -H "x-cron-secret: <CRON_SECRET>" https://bakery.example.com/api/cron/daily
```

---

## 9. Tests & verification

```bash
npm test
```

Tests cover: phone normalisation, sign-up (consent on/off), duplicate sign-up, one-visit-per-day check-in, stats, filters, Excel export validity, campaigns/dedupe/reset/STOP, webhook signature verification and delivery status updates.

Quick live test without waiting for template approval: add your own number under **API Setup → To**, set `WHATSAPP_TEMPLATE_WELCOME=hello_world` (Meta's pre-approved variable-free test template) and put your token + Phone Number ID in `.env`, then restart — registering with consent ticked sends a real "Hello World" message to your WhatsApp. Switch back to `welcome_message` once your custom template is approved.

Manual smoke test without Meta approval:
1. `npm run setup` → `npm start`
2. Sign up with consent ticked → dashboard → **Message history** shows a `sent` (simulated) welcome.
3. Edit `inactive_days_1` to `1` and `inactive_days_2` to `2` in **Messages & offers**.
4. Insert a test customer with an old `last_visit` date or run `node src/run-daily.js --date=YYYY-MM-DD`, then press **Run daily check now** and check that each message appears only once.
5. Tick consent, check in, run again → new inactive period starts.
