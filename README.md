# PulseDial — Telnyx WebRTC Softphone & AI Call Intelligence

PulseDial is a mobile- and desktop-ready **Progressive Web App (PWA)** softphone powered by **Telnyx WebRTC (`@telnyx/webrtc`)**, **silent background call recording**, a **3-way Live AI Receptionist Demo Bridge**, and **Gemini Phase 1 Call Intelligence** — designed to run locally (with a Cloudflare HTTPS Tunnel for iPhone Safari testing) or deploy to **Google Cloud Run**.

---

## Architecture Overview

```text
iPhone 12 Safari / PWA ──┐
                         ├── HTTPS / WSS ──▶ PulseDial Server (Express + React SPA)
Desktop Browser        ──┘                      ├── /api/contacts         (Local JSON or Firestore)
                                                ├── /api/calls            (Logs, notes, AI reviews)
                                                ├── /api/recordings/*     (Date/phone files + HTTP 206)
                                                ├── /api/telnyx/token     (Short-lived WebRTC JWTs)
                                                ├── /api/demo-call/*      (3-way Telnyx Conference)
                                                ├── /api/telnyx/webhooks  (Bridge & CDR events)
                                                └── /api/ai/* + /playbook (Gemini API, server-only)
         │
         └── WebRTC Audio (SRTP / Opus / AAC) ──▶ Telnyx Network ──▶ PSTN / EnamelSoft AI Demo
```

---

## Key Features

### 1. Mobile + Desktop WebRTC Softphone
- **Installable PWA** — Add to Home Screen on iPhone 12 (Safari) or Android/Desktop Chrome.
- **Telnyx API Token Mode** — Backend mints short-lived JWT tokens (`POST /v2/telephony_credentials/{id}/token`) so API keys and SIP passwords never reach the browser.
- **Keypad & Speed Dial** — Touch-friendly circular dialpad, desktop keyboard dialing (`0–9`, `*`, `#`, `+`, `Backspace`, `Enter`), contact autocomplete, and Caller ID badge.
- **Demo Mode** — Built-in outbound and simulated incoming calls for UI testing without spending minutes.

### 2. Silent Background Call Recording (iPhone 12 Safari + PC)
- Passively mixes both sides of the WebRTC call (`localStream` + `remoteStream`, with `RTCPeerConnection` track fallback) into a **mono** stream with **no beep or announcement**.
- **Device-optimized codecs & low storage**:
  - **iPhone 12 Safari:** native **AAC-LC `.m4a` (`audio/mp4`)** at `32 kbps` balanced (~14 MB/hr)
  - **Desktop Chrome/Edge/Firefox:** **Opus `.webm`** at `24 kbps` balanced (~11 MB/hr)
  - Presets in **Settings**: `Ultra-Light` (~7–11 MB/hr), `Balanced Voice` (~11–14 MB/hr), `High Voice` (~22–29 MB/hr).
- **HTTP `206 Partial Content` byte-range streaming** so iPhone Safari can play and scrub recordings smoothly.
- **Organized local storage**:
  ```text
  data/recordings/YYYY-MM-DD/<phone-number>/<HH-mm-ss>_<direction>_<id>.<ext>
  ```
  On Windows, this resolves to `H:\Lead Gen Dialer\data\recordings`.
- Quick **`Auto-Rec On / Off`** toggle on the Keypad, live **`Rec On / Record`** toggle during active calls, and inline **Play / Download / Delete** in **Recents** (`List` or `By Date` folder view).

### 3. 3-Way Live AI Receptionist Demo Bridge
- Dedicated Telnyx **Call Control Application** creates a beep-free (`beep_enabled: "never"`) conference so you can:
  1. Call a dentist normally (`AI Demo Bridge` pill ON).
  2. Tap **`Bring in AI Receptionist (+1 (334) 378-0005)`** — PulseDial auto-mutes you and dials your EnamelSoft demo line into the room while you **listen live** (and the recorder captures the demo).
  3. Tap **`Drop AI & Unmute to Close`** — hangs up **only** the AI leg and unmutes you to close the deal.
- **Zero-SMS Demo Sharing** (avoids unregistered US 10DLC SMS filtering):
  - **`Email Demo`** — pre-filled `mailto:` with clickable `tel:+13343780005` link.
  - **`Share`** — native iPhone 12 Share Sheet / clipboard copy.
  - **`.vcf`** — downloadable **"EnamelSoft AI Receptionist"** contact card.
- Leaves your existing **`+1 (334) 378-0005` / `EnamelSoft Dental AI TeXML`** application completely untouched — direct outside calls work identically.

### 4. Gemini Phase 1 Call Intelligence (Server-Side Only)
- **Muse `.md` Call List Queue (`Queue` tab)**: Upload or paste your daily Markdown lead list. Gemini extracts names, E.164 phone numbers, practice, city, priority (`P1 Hot` / `P2 Warm` / `P3 Low`), and **all** research notes (`aiContext`), upserts into shared **Contacts**, and orders your **`Next Up`** queue.
- **EnamelSoft Sales Playbook (`Settings` tab)**: Editable product knowledge base used across `.md` parsing, script generation, and post-call audio reviews.
- **Tailored Teleprompter (`Script` / `Teleprompter`)**: Pre-call and live in-call drawer showing Caller Intel, Opener, Discovery Questions, Value Pitch, Live AI Demo Transition, and one-tap Objection Rebuttals. Falls back cleanly to a built-in template if `GEMINI_API_KEY` isn't set yet.
- **Post-Call Audio Coaching (`Recents` → `Analyze with Gemini`)**: Gemini listens directly to the saved `.m4a` or `.webm` recording and saves a structured review: Score (`/10`), Interest Level, Summary, Positives, Improve (Negatives), Objections + Stronger Responses, Next-Time Tips, Suggested Follow-Up, and a speaker-labeled Transcript.

---

## Quick Start (Local Development)

```powershell
# 1. Install dependencies (use npm.cmd on Windows if npm.ps1 is blocked)
npm.cmd install

# 2. Configure environment variables
Copy-Item .env.example .env

# 3. Build and run production server on http://localhost:8080
npm.cmd run build
npm.cmd start
```

For hot-reload development:
```powershell
npm.cmd run dev
```

*(Frontend: `http://localhost:5173`, Backend API: `http://localhost:8080`.)*

---

## Environment Variables (`.env` — Never Commit)

| Variable | Purpose | Required For |
| --- | --- | --- |
| `PORT` | Server port (default `8080`; Cloud Run injects `PORT`) | Server |
| `APP_PASSCODE` | Locks the UI & `/api/*` behind a passcode cookie | Public deployments |
| `SESSION_SECRET` | Random secret for HMAC session cookies | Persistent logins |
| `TELNYX_API_KEY` | Telnyx API v2 key (server-side only) | Calling, Demo Bridge |
| `TELNYX_CREDENTIAL_ID` | Telephony Credential UUID for WebRTC JWTs | API Token Mode |
| `TELNYX_CONNECTION_ID` | Parent SIP Credential Connection ID | Reference |
| `TELNYX_CALLER_ID` | Outbound Caller ID (`+12015028379`) | Outbound PSTN |
| `TELNYX_CALLER_NAME` | Caller display name (`PulseDial`) | Outbound |
| `TELNYX_CALL_CONTROL_APP_ID` | Dedicated Call Control App ID for conferences | 3-Way Demo Bridge |
| `TELNYX_WEBRTC_SIP_URI` | `sip:<gencred>@sip.telnyx.com` | 3-Way Demo Bridge |
| `DEMO_AI_NUMBER` | Live AI demo number (`+13343780005`) | Demo Bridge & Share |
| `DEMO_AI_NAME` | Demo label (`EnamelSoft AI Receptionist`) | Demo Bridge & Share |
| `DEFAULT_COUNTRY_CODE` | Prefix for 10-digit local numbers (`+1`) | Dialing |
| `GEMINI_API_KEY` | Google AI Studio / Gemini API key (server-side only) | AI Queue, Scripts, Reviews |
| `GEMINI_MODEL` | Model name (default `gemini-flash-latest`) | Gemini AI |
| `STORAGE_MODE` | `file` (local JSON) or `firestore` (Cloud Run) | Persistence |
| `DATA_FILE` | Path to JSON store (default `./data/store.json`) | File storage |
| `RECORDINGS_DIR` | Root folder for audio files (default `./data/recordings`) | Recordings |
| `GOOGLE_CLOUD_PROJECT` | Optional GCP project ID override | Firestore |

---

## Mobile Testing via Cloudflare Tunnel

iPhone Safari requires **HTTPS** for microphone access, WebRTC, and `MediaRecorder`:

```powershell
cloudflared tunnel --url http://127.0.0.1:8080 --no-autoupdate
```

1. Open the generated `https://*.trycloudflare.com` link in **iPhone 12 Safari**.
2. Set `APP_PASSCODE` in `.env` before sharing the link widely.
3. Update your Telnyx Call Control App webhook (`PulseDial Demo Bridge`) to `<tunnel-url>/api/telnyx/webhooks` if the tunnel URL changes.
4. Tap **Share → Add to Home Screen** on iOS to run PulseDial fullscreen.

---

## Deploying to Google Cloud Run

```bash
gcloud config set project YOUR_PROJECT_ID
gcloud services enable run.googleapis.com cloudbuild.googleapis.com firestore.googleapis.com
gcloud firestore databases create --location=us-central1

gcloud run deploy pulsedial \
  --source . \
  --region us-central1 \
  --allow-unauthenticated \
  --set-env-vars "NODE_ENV=production,STORAGE_MODE=firestore,APP_PASSCODE=YOUR_STRONG_PASSCODE,DEFAULT_COUNTRY_CODE=+1,TELNYX_CALLER_ID=+12015028379,TELNYX_CREDENTIAL_ID=YOUR_CRED_ID,DEMO_AI_NUMBER=+13343780005,GEMINI_MODEL=gemini-2.5-flash"
```

> **Production tips:**
> - Store `TELNYX_API_KEY`, `GEMINI_API_KEY`, `APP_PASSCODE`, and `SESSION_SECRET` in **Google Cloud Secret Manager** (`--set-secrets`).
> - Update the `PulseDial Demo Bridge` Telnyx webhook URL to `https://<your-cloud-run-url>/api/telnyx/webhooks`.
> - For durable audio recordings across Cloud Run restarts, mount a **Google Cloud Storage** bucket (Cloud Run volume mount) at `/app/data/recordings`.

---

## Project Structure

```text
server/
  index.ts         Express 5 API, auth gate, webhooks, static SPA host
  config.ts        Environment parsing & Telnyx mode detection
  auth.ts          Optional passcode gate & HMAC HttpOnly session cookies
  telnyx.ts        Telnyx API v2 token minting & connection verifier
  conference.ts    3-way Call Control Conference orchestrator (Demo Bridge)
  recordings.ts    Date/phone storage layout & HTTP 206 range streamer
  gemini.ts        Muse .md parser, teleprompter generator, audio call reviewer
  store.ts         Pluggable LocalFileStore & Google Cloud Firestore store
  types.ts         Shared backend types
src/
  App.tsx          Responsive shell (mobile tabs + desktop sidebar)
  hooks/
    useSoftphone.ts WebRTC client, auto-record lifecycle, 3-way bridge polling
  lib/
    api.ts         Typed REST client
    recorder.ts    Silent dual-stream mono MediaRecorder (iOS Safari AAC / PC Opus)
    phone.ts       E.164 normalization, formatting, contact matching
    audio.ts       Web Audio DTMF tones & ringtone synth
    demoShare.ts   mailto: link, iOS Share Sheet, and .vcf vCard generator
  components/
    DialerView.tsx        Keypad, status pills, speed dial, Auto-Rec & Bridge toggles
    QueueView.tsx         Muse .md upload/paste, Next Up hero, prioritized queue
    TeleprompterSheet.tsx Personalized script + one-tap objection rebuttals
    CallOverlay.tsx       In-call controls, REC toggle, AI Demo Bridge, Script/Share
    RecentsView.tsx       Timeline & By Date folder view, player, Gemini call review
    ContactsView.tsx      CRUD, starred favorites, tags, CSV import/export
    ContactModal.tsx      Add / edit contact drawer
    SettingsView.tsx      Telnyx verify, Playbook editor, Demo Bridge, Recording & Audio
    AuthGate.tsx          Passcode unlock screen
docs/
  SETUP_AND_WORKFLOW.md   Daily calling guide, API reference, troubleshooting & security
```

---

## Compliance & Security Notes

- **Secrets:** `.env` and `data/` are gitignored. Rotate any API key or SIP password that was ever shared in plain text before going live in production.
- **Call recording consent:** Silent recording emits no beep or announcement. Make sure you comply with all applicable one-party / two-party call recording consent laws in your jurisdiction and the callee's jurisdiction.
- **SMS / 10DLC:** `+12015028379` supports domestic US SMS, but US carriers block/filter unregistered A2P 10DLC messaging. Use the **Live AI Demo Bridge**, **`Email Demo`**, or **`Share / .vcf`** until a 10DLC Brand + Campaign (or Toll-Free Verification) is approved.
