# PCU Lab Portal – Desktop Application

Electron + React + TypeScript desktop shell for the PCU Lab Portal,
as described in the Agentic RPA thesis tech stack.

---

## Architecture

```
pcu-lab-portal/
├── electron/           ← Electron MAIN process (Node.js)
│   ├── main.ts         – Window creation, tray, IPC handlers, Python launcher
│   ├── preload.ts      – Safe contextBridge API exposed to renderer
│   └── db.ts           – better-sqlite3 schema + helpers
│
├── python-service/
│   └── service.py      – Flask microservice: ClamAV, USB, Groq AI
│
├── src/
│   ├── app/
│   │   ├── App.tsx                     – Root layout (TitleBar + Router)
│   │   ├── routes.ts                   – React Router config
│   │   ├── components/
│   │   │   ├── TitleBar.tsx            – Custom frameless window chrome
│   │   │   ├── LoginPage.tsx           – (unchanged from zip)
│   │   │   ├── Dashboard.tsx           – (unchanged)
│   │   │   └── ...                     – all other existing components
│   │   └── ipc/
│   │       └── useElectron.ts          – React hooks for window.electronAPI
│   └── types/
│       └── electron.d.ts               – Global TypeScript types for the API
│
├── vite.config.mjs         – Renderer build (base: "./"; adds a Content-Security-Policy to the packaged app)
├── tsconfig.json           – Renderer TypeScript
├── tsconfig.electron.json  – Main/preload TypeScript (CommonJS)
└── package.json            – All deps + electron-builder config
```

---

## Prerequisites

- **Node.js v22+** (bundled in Electron, but needed for build tools)
- **pnpm** (or npm/yarn – update scripts accordingly)
- **Python 3.12** with pip
- **ClamAV** installed (optional for dev; required for production)

---

## Setup

### 1. Install Node dependencies

```bash
pnpm install
# or: npm install
```

### 2. Install Python dependencies

```bash
cd python-service
pip install flask groq boto3 python-clamd watchdog requests pyusb
# For Windows USB scanning:
# pip install pywinusb
```

### 3. Configure AI Lambda URL

```bash
# Lambda Function URL (required for AI)
AI_LAMBDA_URL=https://<your-lambda-id>.lambda-url.<region>.on.aws/
```

---

## Development

```bash
# Terminal 1 – Vite dev server (renderer)
pnpm dev:vite

# Terminal 2 – Wait for Vite then launch Electron
pnpm electron-wait-vite

# Or use the combined command (requires concurrently):
pnpm dev
```

The app opens in a frameless Electron window pointing at `http://localhost:5173`.
Hot-reload works for React components; changes to `electron/main.ts` require
restarting Electron.

---

## Production Build

```bash
# 1. Bundle Python service to a standalone exe (Windows)
cd python-service
pip install pyinstaller
pyinstaller --onefile service.py
# Output: python-service/dist/service.exe

# 2. Build renderer + compile Electron main/preload
pnpm build

# 3. Package into installer
pnpm build:win
# Output: release/PCU Lab Portal Setup x.x.x.exe
```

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
await window.electronAPI.python.call('/scan-file', { path: 'C:/...' })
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

  const scanFile = async (path: string) => {
    const result = await call('/scan-file', { path })
    if (!result.ok || !result.data?.clean) {
      alert('Threat detected!')
    }
  }
}
```

---

## Python Service Endpoints

| Endpoint       | Method | Payload              | Returns                       |
|----------------|--------|----------------------|-------------------------------|
| `/health`      | GET    | —                    | `{ status, clamd, usb }`      |
| `/scan-file`   | POST   | `{ path }`           | `{ clean, threat, sha256 }`   |
| `/scan-usb`    | POST   | —                    | `{ devices[], count }`        |
| `/analyze-url` | POST   | `{ url }`            | `{ suspicious, score }`       |
| `/ai-task`     | POST   | `{ prompt, system?, role?, tools?, history?, maxTokens?, temperature? }` | `{ ok, response, source, model, inputTokens, outputTokens, totalTokens, updatedHistory }`  |

AI provider path uses **Lambda URL proxy only** for the desktop app.

For easiest local setup, copy root `.env.example` to `.env` (project root). Electron now auto-loads root `.env` on startup.

```bash
copy .env.example .env
npm run dev
```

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
Field testing: [docs/FIELD_TEST_PROTOCOL.md](docs/FIELD_TEST_PROTOCOL.md).

When the cloud is unreachable the app keeps working from a local cache for the blocklist, the audit log (hash-chained locally), approvals and attendance check-ins (which sync later). Sign-in, classes, rosters, station assignment and exam mode need the cloud; a PC keeps the last exam-mode state it saw, and it still expires at its end time.

---

## Thesis Development Timeline Mapping

| Phase | Weeks | Files to work on |
|-------|-------|-----------------|
| Month 1 – Core | 1-4 | `electron/main.ts`, `electron/db.ts`, `LoginPage.tsx`, `TitleBar.tsx` |
| Month 2 – Security | 5-8 | `python-service/service.py` (ClamAV, USB), AWS Cognito in `main.ts` |
| Month 3 – Agentic AI | 9-12 | `/ai-task` endpoint, AI chat UI components, `AppWindows.tsx` |
| Month 4 – Polish | 13-16 | `electron-builder` config, auto-start, QuickSight reports |
