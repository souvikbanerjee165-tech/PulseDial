# PulseDial — Telnyx WebRTC Softphone (Mobile + Desktop + Cloud Run)

A responsive, installable **Progressive Web App (PWA)** softphone powered by **Telnyx WebRTC (`@telnyx/webrtc`)** and designed to deploy cleanly to **Google Cloud Run**.

Works identically from **mobile browsers** (iPhone Safari / Android Chrome) and **desktop browsers** (Chrome / Edge / Firefox), with **shared contacts and recent call history** synced via the backend API (local JSON file out of the box, or **Google Cloud Firestore** in production).

---

## Architecture Overview

```
Mobile Browser / PWA  ──┐
                        ├── HTTPS / WSS ──▶  Google Cloud Run (Express + React PWA)
Desktop Browser       ──┘                      ├── /api/contacts   (Local JSON or Firestore)
                                               ├── /api/calls      (Call log + notes/dispositions)
                                               ├── /api/telnyx/token (Mints short-lived JWTs)
                                               └── /api/telnyx/webhooks (Optional CDR webhook)
         │
         └── WebRTC Audio (SRTP/Opus over Telnyx SIP-over-WSS) ──▶ Telnyx Network ──▶ PSTN
```

**Why Telnyx WebRTC instead of raw UDP SIP in the browser?**
Browsers cannot open raw UDP/TCP SIP sockets directly. Telnyx WebRTC is Telnyx's native SIP-over-WSS gateway: it connects directly to your Telnyx **SIP Credential Connection** and handles NAT traversal, Opus audio, and inbound/outbound PSTN routing without needing you to run an Asterisk/FreeSWITCH VM.

---

## Features

- **Keypad / Dialer**: Touch-friendly mobile dialpad, desktop keyboard dialing (`0-9`, `*`, `#`, `+`, `Backspace`, `Enter`), live contact autocomplete, speed dial favorites, Caller ID badge, DTMF tones, and **Demo Mode** (with simulated incoming calls) so you can test before adding keys.
- **In-Call Controls**: Answer / Decline, Mute, Hold/Resume, live in-call DTMF keypad, call duration timer, and a **minimizable floating call bar** so you can browse Contacts or Recents mid-call.
- **Contacts**: Shared create/edit/delete, starred favorites, company/email/tags/notes, search, **CSV import** for lead lists, and CSV export.
- **Recent Calls**: Shared inbound/outbound/missed history, filter tabs, one-tap redial, quick "Save to contacts" for unknown numbers, and expandable **disposition + call notes**.
- **Security**: Optional `APP_PASSCODE` lock screen so your public Cloud Run URL is protected with a signed `HttpOnly` session cookie.
- **Installable PWA**: Add to Home Screen on iOS/Android or install from Chrome desktop.

---

## Quick Start (Local Development)

```bash
npm install
cp .env.example .env   # optional — works in Demo Mode without editing .env
npm run dev
```

- Frontend: `http://localhost:5173`
- Backend API: `http://localhost:8080`

On Windows PowerShell if `npm.ps1` is blocked by execution policy, use `npm.cmd`:

```powershell
npm.cmd install
Copy-Item .env.example .env
npm.cmd run dev
```

---

## Connecting Your Purchased Telnyx Number

### Recommended Method: API Token Mode (Best for Cloud Run)

This keeps your Telnyx API key and SIP passwords strictly on the server. The browser only receives short-lived JWT tokens.

1. Log in to **Telnyx Mission Control** (`portal.telnyx.com`).
2. **Create an Outbound Voice Profile** (`Voice -> Outbound Voice Profiles`) and enable the countries you want to dial.
3. **Create a SIP Credential Connection** (`Voice -> SIP Trunking -> Create Connection -> Credential Connection`).
   - Attach your **Outbound Voice Profile** under the Outbound tab.
   - Under Inbound, make sure SIP/WebRTC routing is enabled.
4. **Assign your purchased Telnyx phone number** to that Credential Connection (`Numbers -> My Numbers -> Connection`).
5. **Create a Telephony Credential** linked to that Credential Connection (`Voice -> Telephony Credentials` or via API `POST /v2/telephony_credentials`). Copy its **Credential ID**.
6. **Generate a Telnyx API v2 Key** (`Account Settings -> Keys & Credentials`).
7. Set these variables in `.env` (locally) or Cloud Run env vars / Secret Manager:

```env
TELNYX_API_KEY=KEY...
TELNYX_CREDENTIAL_ID=...
TELNYX_CALLER_ID=+1XXXXXXXXXX
TELNYX_CALLER_NAME=PulseDial
DEFAULT_COUNTRY_CODE=+1
APP_PASSCODE=your-strong-passcode
```

Restart the app and open **Settings -> Verify API** to confirm your number is detected and status turns **Telnyx Live**.

### Alternative Method: Direct SIP Username & Password

If you just want a fast test, you can either set `TELNYX_SIP_USERNAME` + `TELNYX_SIP_PASSWORD` in `.env`, or enter them temporarily inside the app's **Settings -> Quick SIP Login Override**.

---

## Deploying to Google Cloud Run

Google Cloud Run automatically provides **HTTPS** (required for mobile microphone access & WebRTC).

### 1. Enable APIs & create Firestore (for persistent mobile + PC sync)

```bash
gcloud config set project YOUR_PROJECT_ID
gcloud services enable run.googleapis.com cloudbuild.googleapis.com firestore.googleapis.com
gcloud firestore databases create --location=us-central1
```

*(You can skip Firestore while testing, in which case data lives in the container filesystem and resets on redeploy.)*

### 2. Deploy from source using the included `Dockerfile`

```bash
gcloud run deploy pulsedial \
  --source . \
  --region us-central1 \
  --allow-unauthenticated \
  --set-env-vars "NODE_ENV=production,STORAGE_MODE=firestore,TELNYX_CREDENTIAL_ID=YOUR_CRED_ID,TELNYX_CALLER_ID=+1XXXXXXXXXX,DEFAULT_COUNTRY_CODE=+1,APP_PASSCODE=YOUR_STRONG_PASSCODE,SESSION_SECRET=$(openssl rand -hex 32)" \
  --set-env-vars "TELNYX_API_KEY=YOUR_API_KEY"
```

> **Tip for production security**: Store `TELNYX_API_KEY`, `APP_PASSCODE`, and `SESSION_SECRET` in **Google Cloud Secret Manager** and mount them via `--set-secrets`.

### 3. Install on Your Phone

1. Open the `https://pulsedial-xxxxx.run.app` URL on your phone.
2. Enter your `APP_PASSCODE`.
3. **iPhone (Safari)**: Share icon -> **Add to Home Screen**.
4. **Android (Chrome)**: Menu -> **Install app** / **Add to Home screen**.
5. Allow microphone permission on your first call.

---

## Project Structure

```
server/
  index.ts      Express server, REST API, webhook receiver, static SPA host
  config.ts     Environment config & mode detection (token / sip / demo)
  auth.ts       Optional passcode gate with HMAC-signed HttpOnly session cookies
  telnyx.ts     Telnyx API v2 token minting & connection verification
  store.ts      Pluggable storage (LocalFileStore & Google Cloud Firestore)
src/
  hooks/useSoftphone.ts  TelnyxRTC WebRTC client + Demo simulator + call logger
  components/            DialerView, CallOverlay, RecentsView, ContactsView, SettingsView
  lib/                   api.ts, phone.ts (E.164/format), audio.ts (DTMF & ringtones)
```
