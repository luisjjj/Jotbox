# JotBox

**The notes are written while you listen.**

JotBox is a mobile-first notetaker for meetings, seminars, lectures, and voice notes. It listens through the microphone or a shared call tab, keeps a live transcript, lets you jot a line or two, and writes the summary, key points, actions, and sections when you stop. On a computer it can float above your other apps, and the Windows desktop app keeps a live hover island above every window.

Guest-first. Sign in when you want your notes on another device: sessions, jottings, and transcripts sync through a Neon Postgres database; audio stays on the device.

**Live:** [jotbox.online](https://jotbox.online) · **Repo:** [github.com/luisjjj/Jotbox](https://github.com/luisjjj/Jotbox)

![JotBox landing page](docs/screenshots/landing-desktop.png)

## The product

Most note-taking tools ask you to type while someone is talking, or they join a call as a bot. JotBox is built for the way sessions actually happen here: a phone on the table in a lecture hall, a laptop on a Meet or Zoom call, a voice memo in traffic. No meeting bot, no calendar permissions, and no cloud library you have to maintain.

Four session shapes set the tone of the notes: **Meeting**, **Seminar**, **Lecture**, and **Voice note**.

## What is built

- **Capture** from the microphone, from a shared call/tab with your mic mixed in, or by uploading an audio file.
- **Live studio** with two panes: your jottings and the live transcript. On a phone the panes become tabs.
- **Written notes** with a summary, key points, action items (checkboxes and owners), and topic sections.
- **Repair paths** when a recording fails: paste or edit a transcript, retry transcription from the saved audio, or rewrite the notes from what was captured.
- **Floating companion**: the Windows desktop app shows a transparent island above every window that expands on hover with the timer, latest words, pause, stop, and a way back into JotBox. In the browser, Document Picture-in-Picture does the same job on desktop Chrome/Edge.
- **Library** with full-text search, session-type filters, and date groups.
- **Exports**: copy as Markdown, download `.md`, print, or save as PDF.
- **Guest mode**: recording, local notes, and the full UI work without an account.
- **Accounts and sync**: email/password signup, httpOnly session cookies, hashed passwords (scrypt), database-backed rate limits, and note/transcript sync to Neon.
- **Email**: welcome, password reset, password changed, receipt, renewal reminder, cancellation, partner invite, and founder check-in emails through Sendly, with a console preview when no key is set.
- **Connected apps**: opt-in Google Calendar and Outlook "Next up" on the home screen, and one-click Jira tickets from session action items.
- **Enterprise**: a private, unlisted onboarding link per deal on `/enterprise/onboarding/:token`, with saved checklist steps and sign-in required to finish.
- **Local-first audio**: sessions live in `localStorage` as an offline cache, audio blobs in IndexedDB, and cloud writes are debounced and retried.
- **PWA**: installable on a phone, standalone window, offline shell.
- **Graceful draft mode** if no AI key is configured: browser captions and on-device draft notes still work.

<div align="center">
  <img src="docs/screenshots/studio-mobile.png" width="260" alt="Live studio on a phone" />
  <img src="docs/screenshots/notes-mobile.png" width="260" alt="Written notes on a phone" />
  <img src="docs/screenshots/library-mobile.png" width="260" alt="Library on a phone" />
</div>

## Run it

```bash
npm install
```

Create `.env` from `.env.example` and add your Neon **owner** URL:

```env
DATABASE_URL_OWNER=postgresql://neondb_owner:...@.../neondb?sslmode=require
```

Then create the least-privilege application role and apply the schema:

```bash
npm run db:role     # creates jotbox_app, writes DATABASE_URL + APP_DB_PASSWORD into .env
npm run db:migrate  # idempotent schema: users, auth_sessions, captures, auth_attempts
```

Start the app:

```bash
npm run dev:web
```

Open **http://localhost:3100** for the landing page, then **http://localhost:3100/app** for the dashboard. Add `?demo=1` to any URL to load two example sessions (for example `http://localhost:3100/app?demo=1`).

The runtime uses the `jotbox_app` role, not the owner connection. The owner URL is only used by the migration and role-setup scripts.

The public **landing page** lives at `/`; the authenticated/guest **dashboard** lives at `/app`. The PWA starts at `/app`.

### Database scripts

| Command | What it does |
| --- | --- |
| `npm run db:role` | Creates/updates `jotbox_app`, grants table and sequence access, writes the app URL to `.env` |
| `npm run db:migrate` | Applies [`db/schema.sql`](db/schema.sql) with the owner connection |
| `npm run db:check` | Connects with the app role and lists tables |
| `node db/cleanup-tests.mjs` | Removes `test.*`, `ui.test.*`, `api.test.*` accounts (development only) |

### Transcription and notes (free first)

JotBox ships with a provider chain that prefers free infrastructure and falls back from there:

| Step | Provider | Env |
| --- | --- | --- |
| Every recording and live captions | ElevenLabs Scribe v3 | `ELEVENLABS_API_KEY` |
| Fallback reader | Groq `whisper-large-v3`, then self-hosted Speaches / faster-whisper | `GROQ_API_KEY`, `WHISPER_BASE_URL` |
| Notes (free, first) | Groq `openai/gpt-oss-120b`, then `openai/gpt-oss-20b` | `GROQ_API_KEY` |
| Notes (free fallback) | OpenRouter free `google/gemma-4-31b-it:free`, then `openrouter/free` | `OPENROUTER_API_KEY` |
| Notes (premium fallback) | xAI | `XAI_API_KEY` |
| No keys at all | On-device notes from the spoken words and jottings | None |

The prompts are written for Nigerian Pidgin and code-switching: Pidgin lines survive as they were said, quoted inside otherwise clear English notes, and names, amounts, dates, and decisions stay exact. A report carries a two or three paragraph summary, 5 to 10 highlights, and 3 to 6 sections with specific bullets; a short voice note stays short. Scribe has no Nigerian Pidgin language token, so Pidgin requests keep auto-detect and Pidgin lines are protected by the note prompts. The Groq fallback gets Pidgin context through its prompt, using `language=en`.

Capture setup and Settings also expose two listening controls. **Session focus** (`Off`, `Balanced`, `Strict`) drops clear side talk such as wifi or lunch before the notes are written; `Strict` also drops lines that never touch the session title or the roster. **Pickup** (`Balanced`, `Far voices`) runs the recorded stream through a high-pass filter, compressor and makeup gain so close and distant speakers arrive at a similar level; `Far voices` also relaxes browser noise suppression and lifts quiet voices further. Roster names are sent with both the transcription request and the notes prompt, so JotBox spells people the way the room does.

```env
ELEVENLABS_API_KEY=...

# Fallback reader when Scribe is not configured
GROQ_API_KEY=gsk_...
GROQ_STT_MODEL=whisper-large-v3
GROQ_LIVE_STT_MODEL=whisper-large-v3-turbo
GROQ_NOTES_MODEL=openai/gpt-oss-120b

# Optional: self-hosted fallback reader
WHISPER_BASE_URL=https://your-worker.example.com/v1
WHISPER_API_KEY=choose-a-long-random-token
WHISPER_MODEL=Systran/faster-whisper-small

# Optional: free reports, notes and memory when Groq is busy
OPENROUTER_API_KEY=sk-or-v1-...
# Optional: pin a model instead of the free chain.
# OPENROUTER_NOTES_MODEL=google/gemma-4-31b-it:free
# OPENROUTER_MEMORY_MODEL=google/gemma-4-31b-it:free
XAI_API_KEY=...
```

Keys are read on the server only and never sent to the browser. Restart the dev server after changing `.env`.

With no provider configured, JotBox still records, keeps the spoken words from browser captions, and writes notes on the device. The UI also offers a paste-the-words path for recordings that could not be read automatically.

#### CLI checks

```bash
npm run ai:check   # shows which providers are configured
npm run ai:test    # transcribes a sample and writes notes against the configured provider
npm run ai:demo    # same flow with the local demo provider, no network or keys
npm run ai:sample  # writes .shots/ai-sample.wav for a local smoke test
```

`JOTBOX_AI_MOCK=1` runs the deterministic demo provider in development. It is ignored on Vercel deployments so a demo response can never reach production.

#### Golden set evaluation

The `eval/` suite runs the real reader and note writer over private Nigerian clips and public corpora, then scores word error rate, keyword recall, hallucinations on silence, and briefing fact retention. See [`eval/README.md`](eval/README.md) and [`eval/DATASETS.md`](eval/DATASETS.md).

```bash
npm run eval:setup   # creates eval/.venv and installs jiwer
npm run eval:test    # scorer self-test, no audio needed
npm run eval:demo    # sample report from fixtures
npm run eval:run     # baseline over eval/golden/manifest.json
npm run eval:check   # fails on a release gate regression
```

### Payments (Paystack)

Starter Pro is $7 a month and Power User is $16 a month on the site, and both are charged in Naira at checkout, because a Paystack plan is tied to one currency. JotBox creates and caches each monthly NGN plan on its first upgrade. Add the live secret key on the server (the public key is not used, because checkout is a server-created redirect):

```env
PAYSTACK_SECRET_KEY=sk_live_...
PAYSTACK_PRO_AMOUNT_NGN=9800
PAYSTACK_POWER_AMOUNT_NGN=22400
JOTBOX_USD_TO_NGN=1400
```

Set the Paystack webhook to `https://your-domain/api/billing`, then run `npm run db:migrate`. Checkout, verification, cancellation, and webhook handling live in [`server/api/billing.mjs`](server/api/billing.mjs); the account card is on `/account`. The full setup and test checklist is in [docs/billing.md](docs/billing.md).

Never put the secret key in a `VITE_` variable or commit `.env`.

### Email notifications (Sendly)

JotBox sends welcome, password reset, password changed, receipt, renewal reminder, cancellation, enterprise invite, referral partner, and founder check-in emails through [Sendly](https://sendlyai.com). Without a key every email is printed to the server log, so local development needs no account.

```env
SENDLY_API_KEY=...
EMAIL_FROM=JotBox <hello@jotbox.online>
FOUNDER_EMAIL=you@example.com
FOUNDER_NAME=Your name
JOTBOX_PUBLIC_URL=https://jotbox.online
```

`EMAIL_FROM` must use a domain verified in Sendly. `JOTBOX_PUBLIC_URL` is the origin used in email links; it defaults to the production deployment. Emails greet people by their full name and use the JotBox logo and the app's dark green theme.

API sends appear in the **Sendly API** console at [developer.sendlyai.com](https://developer.sendlyai.com), under message log. They do not appear in Sendly Mail or Sendly Workspace, which are separate products. To check deliveries from the terminal:

```bash
npm run email:log
npm run email:log -- --status bounced --limit 50
```

Renewal reminders run from the daily cron at `/api/billing?action=reconcile` and go to active Pro accounts up to three days before the next charge. Each reminder is claimed in `billing_reminders` by billing period, so a retried cron cannot send it twice.

Founder check-ins are opt-in and preview-first. `FOUNDER_NAME` becomes the signature and the From display name, and `FOUNDER_EMAIL` receives the replies:

```bash
npm run founder:mail -- --preview
npm run founder:mail -- --send --to you@example.com
npm run founder:mail -- --send --limit 20 --min-sessions 2 --call-url https://cal.com/you
```

Each account is claimed in `founder_outreach` before the email goes out, so a rerun cannot mail the same person twice.

Password recovery is live at `/forgot-password` and `/reset-password`. Tokens are 256-bit, stored SHA-256 hashed, expire after 60 minutes, are single use, and resetting a password signs out every existing session. Requests are rate limited per IP and per email, and the API always returns the same message so it cannot be used to probe which addresses have accounts.

Templates and the send helper live in [`server/api/email.mjs`](server/api/email.mjs). Auth wiring is in [`server/api/auth.mjs`](server/api/auth.mjs); billing receipts and cancellations are in [`server/api/billing.mjs`](server/api/billing.mjs).

### Sign in with Google

The sign-in and sign-up pages offer Google on the web app. Create an OAuth 2.0 web client in Google Cloud and add the deployment callback as an authorized redirect URI:

```env
GOOGLE_CLIENT_ID=...apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=...
```

```
https://your-domain/api/auth/google/callback
```

The flow is the OAuth authorization code flow with a single-use, ten-minute state cookie scoped to `/api/auth`. The callback exchanges the code, checks that Google verified the email, then signs in the matching account, links Google to an existing email account, or creates a new one. New accounts have no password until the person asks for a reset, and the welcome email still goes out. The `next` path and plan intent are carried through the round trip, so a checkout started from pricing finishes after Google sign-in.

Google sign-in is hidden in the Windows app because the OAuth window opens in the system browser and cannot share that session with the desktop shell. The desktop keeps email and password. If the same Google client also serves the calendar connection, keep both redirect URIs registered.

### Enterprise onboarding (private link)

Enterprise is $25 per seat per month and includes a guided onboarding that you walk through with the customer. Create a private link after the deal is agreed:

```bash
npm run enterprise:invite -- --company "Lagos Analytics" --email ops@lagos.example \
  --name "Ada" --seats 24 --notes "Kickoff Tuesday, Google Workspace"
npm run enterprise:invite -- --list
npm run enterprise:invite -- --revoke <invite-id>
```

The command stores only a hash of the token, prints the link once, and emails it when Sendly is configured. Pass `--no-email` to skip sending or `--days` to change the 30-day expiry.

The link opens `/enterprise/onboarding/:token`, a page that is not linked anywhere in the frontend and is marked `noindex` with `no-referrer`. It shows the agreed seats and price, six walkthrough steps with saved checklist state, and host talk tracks. It does not grant a session: the customer still signs in or creates an account before finishing, and the finished state records who accepted. Expired or revoked links return a generic 404.

### Connected apps (Google Calendar, Gmail, Outlook, Jira)

Pro accounts can connect a calendar, Gmail and Jira from `/account`. Calendar events show in the Next up card on the home screen, with a one-click start that prefills the capture title. With Gmail connected, the follow-up composer sends the email from the person's own inbox instead of opening a mail app. Session action items can be sent to a Jira project, one ticket per action, with an optional note and a link back to the session.

```env
# 32 bytes, base64 or hex. Encrypts stored OAuth tokens with AES-256-GCM.
INTEGRATIONS_ENCRYPTION_KEY=

GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=

MICROSOFT_CLIENT_ID=
MICROSOFT_CLIENT_SECRET=
MICROSOFT_TENANT_ID=common

ATLASSIAN_CLIENT_ID=
ATLASSIAN_CLIENT_SECRET=
```

Generate the encryption key with `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`. Without it, the connections card explains that setup is incomplete instead of storing tokens in the clear.

Register these redirect URIs with each provider, using your deployment origin:

- Google Calendar: `https://your-domain/api/integrations/google/callback`
- Gmail: `https://your-domain/api/integrations/gmail/callback`
- Microsoft: `https://your-domain/api/integrations/outlook/callback`
- Atlassian: `https://your-domain/api/integrations/jira/callback`

JotBox requests `calendar.readonly` for Google Calendar, `gmail.send` for Gmail, `Calendars.Read` and `offline_access` from Microsoft, and `read:jira-work write:jira-work read:me offline_access` from Atlassian. Connections use the OAuth authorization code flow with a single-use hashed state that expires after 10 minutes. Access and refresh tokens are encrypted before they reach Postgres, refresh happens shortly before expiry, and a failed refresh marks the row so the UI asks the user to reconnect. Disconnecting deletes the stored tokens.

### Getting Google keys

One Google Cloud OAuth client serves sign-in, Calendar and Gmail. Open [Google Cloud Console](https://console.cloud.google.com/) and:

1. Pick or create the project, then open **APIs & Services → Library** and enable **Google Calendar API** and **Gmail API**.
2. Open **APIs & Services → OAuth consent screen**. Choose **External**, fill the app name, support email and developer email. Under **Scopes**, add `.../auth/calendar.readonly` and `.../auth/gmail.send`. While the app is in **Testing**, add every Google address that may connect under **Test users** (100 limit).
3. Open **APIs & Services → Credentials → Create credentials → OAuth client ID → Web application**. Add these **Authorized redirect URIs** for each origin you use, for example `https://www.jotbox.online`:
   - `https://www.jotbox.online/api/auth/google/callback`
   - `https://www.jotbox.online/api/integrations/google/callback`
   - `https://www.jotbox.online/api/integrations/gmail/callback`
   - the same three on `http://localhost:5173` for local work
4. Copy the **Client ID** and **Client secret** into `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
5. Generate `INTEGRATIONS_ENCRYPTION_KEY` with `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` and keep it stable, because changing it makes every saved connection unreadable.
6. Add all three to Vercel for Production and Preview (`vercel env add GOOGLE_CLIENT_ID production`, and so on), then redeploy.

`gmail.send` is a **restricted** scope. In Testing mode only the listed test users can connect, and Google expires refresh tokens after 7 days for external apps. Shipping Gmail to the public needs Google verification plus a CASA security assessment; until that is approved, expect to reconnect weekly and keep the user list small. Calendar's `calendar.readonly` is sensitive but does not need CASA.

Handoffs are idempotent: `integration_handoffs` is unique on `(user_id, provider, session_id, action_id)`, so sending the same action twice returns the existing key instead of creating a duplicate ticket. A partial failure keeps the successful tickets and reports the rest.

Run `npm run db:migrate` to create the `integration_oauth_states`, `integration_connections`, `integration_handoffs` and `integration_messages` tables (migrations 009 and 019). The server code lives in [`server/api/integrations.mjs`](server/api/integrations.mjs).

### Product analytics (PostHog)

The browser app is already instrumented in [`apps/web/src/lib/posthog.ts`](apps/web/src/lib/posthog.ts). Events cover capture start and finish, audio imports, regenerated notes, deleted sessions, action toggles, share links, follow-up drafts and sends, and Jira handoffs. [`AuthProvider`](apps/web/src/auth/AuthProvider.tsx) identifies the signed-in user and resets on sign-out, and unhandled errors and rejections are captured. Analytics stays off until both variables below exist.

```bash
# Root .env. Public values, compiled into the bundle.
VITE_POSTHOG_KEY=phc_your_project_key
VITE_POSTHOG_HOST=https://us.i.posthog.com
```

Vite reads the root `.env` for these because [`vite.config.ts`](apps/web/vite.config.ts) sets `envDir`. Restart `npm run dev:web` after a change. On Vercel, add both to Production, Preview, and Development, then redeploy. Vite bakes `VITE_` values in at build time, so an existing deployment will not pick them up without a new build.

```bash
vercel env add VITE_POSTHOG_KEY production
vercel env add VITE_POSTHOG_HOST production
vercel --prod
```

To verify, open the app, record a short capture, then look for `capture_started` and `capture_completed` under Activity, and a deliberate thrown error under Error tracking.

The setup wizard is optional now that the code is wired. In an interactive terminal, `npx -y @posthog/wizard@latest` inspects the repo and fills gaps. Headless use needs a personal API key: `npx @posthog/wizard --ci --region us --api-key phx_...`. Do not use the `warehouse` subcommand for this; it connects data warehouse sources and does not instrument the app. Keep the `phx_` key out of the repo, `.env`, and chat.

### Production build

```bash
npm run build:web
npm run preview:web
```

Preview runs on **http://localhost:3101** and includes the API middleware. The built app is in `apps/web/dist`.

### Deploy

The repo includes [`vercel.json`](vercel.json) for the SPA build, route fallback, and static asset caching. The Vercel project is connected to this GitHub repository, so **pushes to `main` deploy automatically**.

```bash
vercel env add DATABASE_URL production --sensitive   # the jotbox_app URL
vercel env add SENDLY_API_KEY production --sensitive # transactional email
vercel env add EMAIL_FROM production                 # JotBox <hello@jotbox.online>
vercel --prod
```

Repeat the same three `vercel env add` commands with `preview` and `development`. `EMAIL_FROM` must stay on the verified `jotbox.online` domain; `/api/health` returns `"email": false` until `SENDLY_API_KEY` is present.

Deployed serverless routes live in [`api/`](api): auth (`register`, `login`, `logout`, `me`), `billing`, `captures`, `transcribe`, `enhance`, `assist`, `share`, and `orgs` (organisations, members, departments, sharing, audit, and memory; `/api/orgs/*` is rewritten to one shared handler to stay under the Hobby plan's 12-function limit). The smaller routes, health, Windows download, password recovery, and enterprise onboarding, share [`api/utility.mjs`](api/utility.mjs) and are reached through rewrites in [`vercel.json`](vercel.json). Set `DATABASE_URL` to the **app role** URL in Vercel Production, Preview, and Development. Never add `DATABASE_URL_OWNER` to Vercel. Add the provider keys you intend to use (`ELEVENLABS_API_KEY`, `GROQ_API_KEY`, `WHISPER_BASE_URL`, `OPENROUTER_API_KEY`, `XAI_API_KEY`, `PAYSTACK_SECRET_KEY`, `SENDLY_API_KEY`, `EMAIL_FROM`) as sensitive environment variables.

**Request size:** Vercel Functions cap a request body at roughly **4.5 MB**, so long recordings must go through the self-hosted worker directly or through object storage. Short clips work through `/api/transcribe` as-is. See [docs/ai-providers.md](docs/ai-providers.md) for the options. The bucket setup, CORS rule, and a round-trip check live in [docs/storage.md](docs/storage.md); `npm run storage:check` verifies the credentials before a deployment depends on them.

For the provider setup (Scribe for every recording and live captions, with Groq and a self-hosted Whisper worker as fallbacks), see **[docs/ai-providers.md](docs/ai-providers.md)**. It includes the Scribe and Groq key steps, a ready-to-run [`worker/docker-compose.yml`](worker/docker-compose.yml), deployment notes, and the Vercel size-limit caveat.

### Desktop app (Windows)

The Electron shell in [`apps/desktop`](apps/desktop) loads the deployed web app and adds the island: a transparent, always-on-top window that stays click-through until you hover the pill. It opens with a short splash, then a compact desktop sign-in card instead of the marketing site. Closing the main window hides it to the tray and keeps the capture running.

The landing page downloads the installer directly through `/api/download/windows`. That route asks GitHub for the latest release, picks the Windows `.exe` asset, and returns a 302 to it with a short cache, so visitors never land on the release page and the link keeps working after a new version ships.

```bash
npm run dev --workspace @jotbox/desktop   # loads http://localhost:5173 after npm run dev:web
npm run smoke --workspace @jotbox/desktop # island, splash, and desktop sign-in checks plus screenshots
npm run dist --workspace @jotbox/desktop  # signed installer in apps/desktop/release
npm run dist:unsigned --workspace @jotbox/desktop
```

Shortcuts: `Ctrl+Shift+J` opens JotBox, `Ctrl+Shift+L` starts or stops a microphone capture. Call audio goes through a built-in window picker with Windows loopback audio. `npm run dist` creates a local self-signed certificate and signs the app and installer; because Windows does not trust that root by default, SmartScreen still warns on other PCs. Trust it on this PC with the one-line command in **[docs/desktop.md](docs/desktop.md)**, which also covers the island state bridge and pointing the shell at a preview deployment.

Installed copies update themselves through `electron-updater`. The shell checks GitHub releases shortly after launch and every six hours, downloads in the background, then offers a restart. If a capture is recording, it waits and installs when the app quits. Version 0.2.0 is the first updater build, so an installed 0.1.0 needs one manual install; after that, releases arrive in place. Every release must upload `latest.yml` next to the installer, as described in [docs/desktop.md](docs/desktop.md#auto-updates).

## Screens

| Screen | What it does |
| --- | --- |
| Landing (`/`) | Public front door: the promise, Pidgin and tone, how it works, a finished-note preview, pricing, privacy, and CTAs |
| Auth (`/auth`) | Standalone sign in and create account. Signed-out visitors are sent here first; signed-in visitors continue to their destination |
| Recovery (`/forgot-password`, `/reset-password`) | Emailed 60-minute reset link, then a new password; every existing session is signed out |
| Enterprise onboarding (`/enterprise/onboarding/:token`) | Private, unlisted walkthrough for a signed-off enterprise deal; requires sign-in to finish |
| Dashboard (`/app`) | Greeting, quick capture, capture stats, recent notes |
| Capture (`/listen`) | Pick a session shape, name it, choose microphone / call tab / upload |
| Live capture | Timer, jottings pad, live words, pause/resume, float, stop and write |
| Notes (`/session/:id`) | The written document, audio + spoken-words panel, exports, rewrite |
| Library (`/library`) | Search, type filters, date groups |
| Account (`/account`) | Cloud status, profile, plan, sign out |
| Float mode (`/float`) | How the island works on desktop, plus what is possible on a phone |
| Desktop sign-in (`/auth`) | Compact desktop card inside the Electron shell; the web version keeps the marketing layout |
| Island (`/island`) | The desktop-only overlay route: transparent surface, hover to expand, pause/stop, open JotBox. Also renders a preview with `?preview=1` |
| Settings (`/settings`) | Account, appearance, local data usage, exports, privacy |

![Written notes on desktop](docs/screenshots/notes-desktop.png)
![Live studio on desktop](docs/screenshots/studio-desktop.png)
![Account](docs/screenshots/account-desktop.png)

## How it works

```text
microphone / tab audio / upload
        │
        ├─ MediaRecorder ──> IndexedDB (audio, local only)
        │
        ├─ Web Speech API ──> live words
        │
        └─ on stop ──> /api/transcribe (Scribe → Groq → self-hosted worker → xAI)
                        │
                        └─ /api/enhance (Groq GPT-OSS → OpenRouter free → xAI)
                              summary + key points + actions + sections
                              │
                              └─ Zustand persisted session
                                    │
                        signed in? ──┴──> /api/captures ──> Neon Postgres
```

If no provider is available, `buildNotes` falls back to `localNotes`: an on-device pass over the spoken words and jottings. Those notes are labelled **Quick notes · written on this device** so nobody mistakes them for notes written from the recording.

### Auth and sync

- Passwords are hashed with `scrypt` and a per-user salt.
- Google accounts are matched by Google's stable subject id and linked to an existing account only when Google confirms the email. The email and password form refuses an account that has no password and points the person to Google.
- Sessions are random 256-bit tokens; only a SHA-256 hash is stored in `auth_sessions`.
- Cookies are `HttpOnly`, `Secure` in production, `SameSite=Lax`, and last 30 days.
- Mutating requests are checked against the request origin; login and signup have database-backed rate limits.
- The browser never receives the database credentials.
- Signing in uploads local captures that the account does not have, then pulls the account's captures. After that, changes are debounced and synced; failed writes retry while signed in.
- Signing out flushes pending local edits, clears the local copy, and revokes the session.
- The app uses a least-privilege `jotbox_app` Postgres role (`select`, `insert`, `update`, `delete` only) instead of the owner role.

### Data model

Database tables (see [`db/schema.sql`](db/schema.sql)):

- `users`: email, name, password hash
- `auth_sessions`: hashed tokens, expiry, user agent, last seen
- `captures`: owner, title, kind, status, duration, jottings, transcript JSONB, notes JSONB, audio flag
- `auth_attempts`: rate-limit counters
- `schema_migrations`: applied migration versions

Client types:

- `Session`: title, kind, status, duration, scratch notes, transcript, notes, audio flag
- `TranscriptLine`: speaker (optional), text, timestamp
- `SessionNotes`: summary, highlights, action items, sections, source (`studio` or `browser`)
- `ActionItem`: text, owner, done

## Stack

- React 18, Vite 5, TypeScript strict
- Tailwind CSS with a small custom design-token layer
- Zustand + `persist` for session cache; IndexedDB for audio
- React Router
- Neon Postgres + `pg` (app role; server-side only)
- Vercel Functions for auth, captures, health, transcription, and notes
- Electron + electron-builder for the Windows desktop island
- ElevenLabs Scribe v3 for every recording and live caption, Groq Whisper and self-hosted Speaches/faster-whisper as fallbacks, Groq GPT-OSS then free OpenRouter models for reports and memory, xAI fallback
- `vite-plugin-pwa` (Workbox)
- Self-hosted SF Pro Display for the interface

### Project layout

```text
api/                        Vercel function entrypoints (auth, captures, health, transcribe, enhance, download, onboarding)
server/api/                 shared AI gateway, auth, email, billing, onboarding, download, captures, DB, password, HTTP handlers
worker/                     optional Speaches / faster-whisper Docker setup
scripts/                    AI checks, sample audio, smoke tests
db/                         schema, migrations, role setup, smoke tests
apps/web/
  server/apiPlugin.ts       Vite dev/preview middleware (shared handlers + AI)
  src/auth/                 auth context, RequireAuth guard
  src/components/           shell, words view, sync, account UI, scroll progress
  src/engine/               capture engine (mic/tab, MediaRecorder, Web Speech, desktop island publishing)
  src/lib/                  notes, API client, cloud sync, desktop bridge, formatting, exports
  src/pages/                Landing, Auth, ForgotPassword, ResetPassword, EnterpriseOnboarding, Home, Listen, Session, Library, Account, Float, Island, Settings
  public/fonts/             SF Pro Display WOFF files
apps/desktop/
  main.cjs                  Electron shell: windows, tray, shortcuts, overlay state, call picker
  preload.cjs               contextBridge for the island state and commands
  picker.html               window/screen picker for call audio
  assets/                   app and tray icons
docs/screenshots/
```

## Limits worth knowing

- **The island is desktop-only.** The Windows app keeps a transparent island above other windows; closing the main window hides it to the tray. In the browser, the fallback is Document Picture-in-Picture in Chrome/Edge 116+, which cannot draw over other websites or apps. iOS and Android do not let a browser window float over native apps. The phone experience is an installable PWA that keeps recording when you switch apps; live words need JotBox in view.
- **Live words are browser speech, not the recording pass.** They are provisional and can stop when the tab is backgrounded. The recording itself continues; the transcription provider cleans it up afterwards.
- **Audio does not sync.** Notes, jottings, and spoken words sync. Audio stays on the device that recorded it, so the spoken words are the cross-device source.
- **Long audio needs the worker or storage.** Vercel Functions cap requests near 4.5 MB. Short clips work through `/api/transcribe`; long lectures need the self-hosted worker or an upload-to-storage flow.
- **Nigerian Pidgin has no Whisper language token.** The request uses `language=en` plus a Pidgin prompt, so recognition quality varies. Names and amounts should still be checked before sending notes on.
- **Sync is last-write-wins.** Editing the same session on two devices at once can overwrite the older edit.
- **Account lifecycle is still partial.** Password reset and password-changed notifications work; email verification, delete-account, and active-session management are not built.
- **Browser storage is still a cache.** If you are signed in, notes are recoverable from the account. Guest notes are only on the device.

## Roadmap

1. **Long-audio uploads:** direct-to-worker or object-storage uploads so recordings over the Vercel request limit work in production.
2. **Account lifecycle:** email verification, delete-account, active-session management.
3. **Sharing:** read-only note links, WhatsApp/email share, PDF and DOCX exports.
4. **Capture depth:** system-audio guidance, calendar/meeting detection, persistent speaker names.
5. **Local languages:** stronger Yoruba, Igbo, and Hausa recognition, Pidgin-aware evaluation, and an offline Whisper path for low-connectivity rooms.
6. **Teams and billing:** shared spaces, seat management, and paid plans behind the landing-page pricing.

See [implementation-plan.md](implementation-plan.md) for the working plan and decision log.
