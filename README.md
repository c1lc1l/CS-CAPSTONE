# Runa – PCU Lab Portal

Electron + React + TypeScript desktop app for PCU-Dasmariñas computer labs: class attendance by sign-in, exam-mode copy-paste lock, USB and blocked-site enforcement, a behavioural risk model, a bounded AI assistant, and a human-approval queue for containment actions. Shared state lives in Supabase behind AWS Lambdas.

---

## Architecture

```
electron/              Main process: window, tray, IPC, sign-in, session watchdog, enforcement, cloud calls
  main.ts              Everything that talks to the cloud or the OS
  preload.ts           The only API the renderer gets (window.electronAPI)
  packagedConfig.ts    Settings built into the exe (shared key, AI URL) from runa.config.json
  auth/                Session policy (expiry, idle sign-out, sign-in gate) and the dormant Google flow
  enforcement/         Exam mode, clipboard history, station designation, dispatch targets, browser/USB probes
python-service/
  service.py           Local sidecar (Flask): USB and file scans, URL and session models, AI proxy
  enforcement/         Browser-history probe (Chrome, Edge, Brave, Firefox), USB mount scan
src/app/               Renderer (React): login, student / faculty / admin dashboards, attendance logic
aws/lambda/            Cloud: audit, policy (sign-in), approvals, AI task. Tests in test_lambdas.py
aws/supabase/          Migrations 001-011 and the one-file bundle ALL_MIGRATIONS.sql
ml/                    Behavioural and URL models, training, field evaluation
docs/                  DEPLOYMENT_CHECKLIST.md, FIELD_TEST_PROTOCOL.md, LAB_TESTING_GUIDEBOOK.md, KNOWLEDGE_BASE_SETUP.md
scripts/               Test runner, SQL bundle, Lambda packaging, build-config check
```

---

## Prerequisites

- **Node.js 22+** and npm
- **Python 3.12** with pip (for the sidecar and the Lambda tests)
- Windows 10/11 for the lab PCs (the enforcement features are Windows-oriented)

---

## Development

```bash
npm install
pip install -r python-service/requirements-sidecar.txt
copy .env.example .env      # development only: RUNA_API_KEY and AI_LAMBDA_URL for your test server
npm run dev                 # Vite + Electron with hot reload for the renderer
```

Changes to `electron/*.ts` need an Electron restart. `npm test` runs every suite (see **Tests**).

---

## Production build

```bash
copy runa.config.example.json runa.config.json   # put the server's RUNA_API_KEY and the AI URL in it (git-ignored)
npm run build:sidecar                            # bundles the Python sidecar
npm test
npm run build:win                                # checks runa.config.json, then builds release/PCU Lab Portal <version>.exe
```

The exe is self-contained: lab PCs need nothing else (no `.env`). Deployment, server settings and first-run steps: [docs/DEPLOYMENT_CHECKLIST.md](docs/DEPLOYMENT_CHECKLIST.md).

---

## IPC API Reference

All renderer ↔ main communication goes through `window.electronAPI`.

```typescript
// Session (read-only from the renderer: the main process starts sessions)
await window.electronAPI.session.get()          // → ElectronSession | null
await window.electronAPI.session.clear()        // → boolean

// Authentication (the main process asks the cloud and starts the session itself; the renderer
// never sees a token and cannot claim a role)
await window.electronAPI.auth.classLogin({ code, identity })   // student code + student number/email, or a faculty code
await window.electronAPI.auth.adminLogin({ email, passphrase }) // administrator
await window.electronAPI.auth.codeLogin(code)   // visitor code (6 hex digits, issued by staff for one lab)
await window.electronAPI.auth.googleLogin()     // only when the server has Google turned on
await window.electronAPI.auth.config()          // which of the above the server offers

// Settings
await window.electronAPI.settings.get()         // → ElectronSettings
await window.electronAPI.settings.set({ kioskMode: true })

// Window controls
window.electronAPI.window.minimize()
window.electronAPI.window.maximize()
window.electronAPI.window.close()

// Python microservice
await window.electronAPI.python.call('/ai-task', { prompt: 'Summarize sessions' })
await window.electronAPI.python.call('/scan-usb')

// File dialog
const filePath = await window.electronAPI.dialog.openFile()

// Tray notification
window.electronAPI.tray.notify('Alert', 'Suspicious USB detected')
```

Use the `useElectron()` hook in React components for full TypeScript support:

```tsx
import { useElectron, usePython } from '@/app/ipc/useElectron'

function MyComponent() {
  const { session, window: win } = useElectron()
  const { call } = usePython()

  const logout = async () => {
    await session.clear()
    win.close()
  }

  const checkUrl = async (url: string) => {
    const result = await call('/analyze-url', { url })
    if (result.ok && result.data?.suspicious) {
      alert('This site looks suspicious.')
    }
  }
}
```

---

## Python Service Endpoints

| Endpoint       | Method | Payload              | Returns                       |
|----------------|--------|----------------------|-------------------------------|
| `/health`      | GET    | —                    | `{ status, clamd, usb }`      |
| `/scan-usb`    | POST   | —                    | `{ devices[], count }`        |
| `/analyze-url` | POST   | `{ url }`            | `{ suspicious, score }`       |
| `/ai-task`     | POST   | `{ prompt, system?, role?, tools?, history?, maxTokens?, temperature? }` | `{ ok, response, source, model, inputTokens, outputTokens, totalTokens, updatedHistory }`  |

The sidecar reaches the AI only through the AI Lambda, sending the shared key; the Groq key never leaves AWS.

For development, a `.env` in the project root overrides the built-in settings (see **Development**).

## AI Provider Setup

Set `AI_LAMBDA_URL` to your deployed Lambda Function URL.
Groq credentials are stored in Lambda environment variables (server-side only).

## Supabase Backend Setup

Runa keeps shared state (audit log, approvals, blocklist, attendance, classes, rosters, stations, exam mode, accounts, consent) in
Supabase, reached only through the Lambdas in `aws/lambda/`. The desktop never holds the service key.

1. Run **`aws/supabase/ALL_MIGRATIONS.sql`** once in the Supabase SQL editor (migrations 001-010, safe to re-run).
2. Deploy the Lambdas with `RUNA_API_KEY`, `RUNA_TOKEN_SECRET`, `RUNA_ADMIN_PASSPHRASE` and `RUNA_BOOTSTRAP_ADMINS` (the secrets live there). Copy `runa.config.example.json` to `runa.config.json` and put the same `RUNA_API_KEY` (and the AI URL) in it: `npm run build:win` builds it into the exe, so lab PCs need no `.env` (`.env.example` lists everything).
3. Open the admin dashboard **SETUP** tab to confirm nothing is missing.

## Who can do what

Sign-in is by **class code** while Google sign-in is not available. Each class has a *student code* (shown to the class) and a *faculty code* (for the professor only); administrators sign in with their email and a passphrase held on the server. The cloud checks the code, the lab and the schedule, and issues a signed session token; every role decision is made from that token, never from what a PC says about itself. A student's identity (student number or email) is self-asserted; Google sign-in is built in and turns on from the server if the university approves it. Details and limits: [docs/DEPLOYMENT_CHECKLIST.md](docs/DEPLOYMENT_CHECKLIST.md).

- **Student**: sees their own dashboard and audit trail; attendance is recorded against the PC's lab and the class whose code they used. Signed out after 30 idle minutes, and shortly after the class ends.
- **Professor**: their own classes (roster CSV import, live attendance, corrections with a reason, holidays and make-ups, records export), exam mode for the lab where they are teaching now, visitor codes, and "Ask IT to review". They see a risk band per rostered student, not raw activity, and cannot lock or sign out machines.
- **Administrator**: monitoring, stations (PC designation and per-PC settings), policy adoption, approvals, audit trail, classes and their codes, accounts, visitor codes, privacy requests (export / erase / retention).

Sign-in also asks each person to accept a versioned data-privacy notice once; the answer is stored in the cloud against their account, so it follows them to any PC.

## Tests

```bash
npm test      # compiles the main process, then runs every suite (about 25) and prints one summary
```

The suites include real Postgres (an in-process WASM Postgres runs the migrations), the Lambda handlers with the database mocked, a fake Google for the sign-in flow, the attendance rules shared by the app and the cloud, and contract tests between the desktop and the Lambdas.

Full steps: [docs/DEPLOYMENT_CHECKLIST.md](docs/DEPLOYMENT_CHECKLIST.md) and [aws/lambda/README.md](aws/lambda/README.md).
Field testing: [docs/FIELD_TEST_PROTOCOL.md](docs/FIELD_TEST_PROTOCOL.md). Guide for the testers in the lab (download, sign-in, troubleshooting): [docs/LAB_TESTING_GUIDEBOOK.md](docs/LAB_TESTING_GUIDEBOOK.md). The tested build is on the repo's **Releases** page (Latest).

When the cloud is unreachable the app keeps working from a local cache for the blocklist, the audit log (hash-chained locally), approvals and attendance check-ins (which sync later). Sign-in, classes, rosters, station assignment and exam mode need the cloud; a PC keeps the last exam-mode state it saw, and it still expires at its end time.
