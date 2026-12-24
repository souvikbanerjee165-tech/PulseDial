# PulseDial Setup, Daily Workflow & API Reference

Companion guide to [README.md](../README.md) covering the end-to-end dentist outreach workflow, REST endpoints, troubleshooting, and security checklist.

---

## Daily Sales Workflow

1. **Prep your EnamelSoft Playbook (one time)**
   - Open **Settings → Gemini Call Intelligence & Sales Playbook**.
   - Keep `Product Name` (`EnamelSoft Dental AI Receptionist`), `Live Demo Line` (`+13343780005`), pricing, integrations, and objection notes up to date.
   - Click **Save Playbook**.

2. **Load today's Muse `.md` list**
   - Open **Queue** → click **Upload .md** (or **Paste List**).
   - Click **Organize & Save Queue with Gemini**.
   - Gemini extracts phone numbers (normalized to E.164), ranks leads `P1 Hot` → `P2 Warm` → `P3 Low`, preserves all clinic notes in `aiContext`, and updates your shared **Contacts**.

3. **Run calls from PC or iPhone 12 Safari**
   - Confirm the top status shows **`Telnyx Live`**.
   - Verify pills on **Keypad**:
     - **`Auto-Rec On`** — silently records every connected call.
     - **`AI Demo Bridge`** — routes outbound calls through a beep-free Telnyx conference so you can bring in your AI receptionist live.
   - From **Queue → Next Up**, tap **Teleprompter** to review the personalized opener/objections, then tap **Call Next**.

4. **Demo EnamelSoft live on the call**
   - Tap **`Script`** anytime during the call for your tailored Teleprompter & one-tap objection rebuttals.
   - When the dentist wants to try it, tap **`Bring in AI Receptionist (+1 (334) 378-0005)`**:
     - PulseDial **auto-mutes your mic** and joins your AI line into the room.
     - Listen silently while the dentist speaks to EnamelSoft.
   - Tap **`Drop AI & Unmute to Close`** when they finish — only the AI leg hangs up and you're back 1-on-1.
   - If they ask you to send the number instead, tap **`Email Demo`**, **`Share`**, or **`.vcf`**.

5. **Review recordings & improve**
   - Open **Recents** → switch to **`Recorded`** or **`By Date`** to inspect calls organized as `YYYY-MM-DD/<phone-number>/`.
   - Play audio inline or download files from `H:\Lead Gen Dialer\data\recordings`.
   - Tap **`Analyze with Gemini`** on any recorded call to get a `/10` score, interest level, positives, negatives, objection upgrades, next-time tips, follow-up line, and transcript.

---

## REST API Reference

All `/api/*` routes (except `/api/health`, `/api/auth/*`, and `/api/telnyx/webhooks`) require a valid session cookie when `APP_PASSCODE` is set.

### Health & Auth
- `GET /api/health` — server health, storage mode, Telnyx mode
- `GET /api/auth/status` — `{ authRequired, authenticated }`
- `POST /api/auth/login` — `{ passcode }` → sets `HttpOnly` session cookie
- `POST /api/auth/logout` — clears session cookie

### Telnyx & WebRTC
- `GET /api/telnyx/status` — flags for Telnyx mode, Demo Bridge, Gemini, storage
- `POST /api/telnyx/token` — mints short-lived WebRTC `login_token` (or returns SIP/demo mode)
- `GET /api/telnyx/verify` — verifies API key & lists owned phone numbers and credentials
- `POST /api/telnyx/webhooks` — receives Telnyx Call Control events for 3-way Demo Bridge & CDR logging

### 3-Way AI Demo Bridge
- `POST /api/demo-call/start` — `{ toNumber, callerId?, demoNumber?, demoName? }`
- `GET /api/demo-call/:sessionId` — current session state (`status`, `aiState`, `agentMuted`)
- `POST /api/demo-call/:sessionId/invite-ai` — auto-mutes agent & dials demo line into conference
- `POST /api/demo-call/:sessionId/drop-ai` — hangs up AI leg & unmutes agent
- `POST /api/demo-call/:sessionId/mute-agent` — `{ muted: boolean }`
- `POST /api/demo-call/:sessionId/end` — hangs up all conference legs

### Contacts & Queue
- `GET /api/contacts` — list contacts
- `POST /api/contacts` — create contact
- `POST /api/contacts/import` — bulk CSV import (deduped by phone)
- `PATCH /api/contacts/:id` — update contact, tags, `aiContext`, `priority`, `queueStatus`
- `DELETE /api/contacts/:id` — delete contact

### Calls & Recordings
- `GET /api/calls` — list calls (newest first)
- `POST /api/calls` — create call record
- `PATCH /api/calls/:id` — update disposition / notes
- `DELETE /api/calls/:id` — delete call + linked recording file
- `DELETE /api/calls` — clear all calls + recording files
- `POST /api/calls/:id/recording` — upload raw audio body (`?mimeType=&durationSec=&bitrateBps=&codecLabel=`)
- `GET /api/recordings` — recordings grouped by `dateFolder → phoneFolder`
- `GET /api/recordings/:callId/audio` — inline audio stream (HTTP `206` byte-range enabled)
- `GET /api/recordings/:callId/download` — attachment download
- `DELETE /api/recordings/:callId` — remove recording file & clear metadata

### Gemini Call Intelligence
- `GET /api/playbook` — load EnamelSoft sales playbook & Gemini config status
- `PUT /api/playbook` — `{ productName?, demoNumber?, details? }`
- `POST /api/ai/parse-list` — `{ markdown }` → Gemini parses, prioritizes & upserts queue contacts
- `POST /api/ai/script` — `{ contactId?, phone?, name?, company?, customNote? }` → tailored teleprompter script (falls back to Playbook template if no `GEMINI_API_KEY`)
- `POST /api/calls/:id/analyze` — Gemini listens to the call recording & saves structured `aiReview`

---

## Troubleshooting

- **`Connection Error` / `Authentication failed` right after restart:**
  - Click **Settings → Reconnect** (or verify `TELNYX_API_KEY` + `TELNYX_CREDENTIAL_ID` are set in `.env` and that you are using a **Telephony Credential** ID, not the parent SIP trunk username/password).
- **Recording silent or fails on iPhone 12 Safari:**
  - Confirm you are accessing via **HTTPS** (Cloudflare Tunnel or Cloud Run — iOS blocks mic/`MediaRecorder` on plain HTTP).
  - Keep the Safari tab open while calling; the app automatically selects native `audio/mp4` (`AAC-LC`) on iOS.
- **`AI Demo Bridge` dials your browser but doesn't connect the dentist:**
  - Confirm the Telnyx Call Control App webhook (`PulseDial Demo Bridge`) points to your **current** public HTTPS URL + `/api/telnyx/webhooks`.
  - Confirm `Lead Gen Call NJ` has `sip_uri_calling_preference` set to `unrestricted`.
- **Gemini returns `GEMINI_API_KEY is not set`:**
  - Add `GEMINI_API_KEY=...` to `H:\Lead Gen Dialer\.env` and restart `node dist-server/index.js`.
- **PowerShell says `npm.ps1 cannot be loaded`:**
  - Run `npm.cmd` instead of `npm` (e.g., `npm.cmd run build`, `npm.cmd start`).

---

## Pre-Production Security Checklist

- [ ] Set a strong `APP_PASSCODE` and random `SESSION_SECRET` in `.env` / Cloud Run.
- [ ] Rotate any Telnyx API key or SIP password that was pasted into chat during setup.
- [ ] Keep `.env` and `data/` out of Git (verify with `git status`).
- [ ] Store secrets in **Google Cloud Secret Manager** when deploying to Cloud Run.
- [ ] Check applicable call recording consent laws for every state/country you call.
