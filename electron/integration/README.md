# Integration tests

These run the **real compiled main process** (`dist-electron/electron/main.js`) and drive its real IPC handlers.

| Test | Command | Runs in `npm test` | What is real | What is simulated |
|---|---|---|---|---|
| `lifecycle.test.mjs` | `node --no-warnings electron/integration/lifecycle.test.mjs` | Yes | main.js, session and attendance logic, separate second process over the same store file | Electron shell, windows, cloud |
| `records.test.mjs` | `node --no-warnings electron/integration/records.test.mjs` | Yes | IPC handlers and stored records | Electron shell, cloud (refuses what the Lambdas refuse) |
| `audit.test.mjs` | `node --no-warnings electron/integration/audit.test.mjs` | Yes | Log writing, migration, retention, verify handler | Electron shell, cloud |
| `attendanceExport.test.mjs` | `node --no-warnings electron/integration/attendanceExport.test.mjs` | Yes | The renderer's export code (bundled with esbuild), IPC handlers, and the real Lambda handlers via `aws/lambda/local_cloud.py` | Electron shell, the React form, the database (in-memory stand-in) |
| `behaviour.test.mjs` | `node --no-warnings electron/integration/behaviour.test.mjs` | Yes | As above, plus the real Python sidecar for H6 and H8 | Electron shell, cloud, browsers (a fake history file), `taskkill` |
| `realElectron.test.mjs` | `npm run test:electron` | **No**: opens a window for about 10 s | The Electron binary, a real window, electron-store, main.js, a real second process | Cloud (unreachable); sidecar disabled |

Run `npm run build:electron` first.

Three scripts test a **built release**. Each opens windows for a few minutes, and none is part of `npm test`:

- `scripts/validate_packaged.mjs "release/harness-<version>/win-unpacked/PCU Lab Portal.exe"`: the test build with the cloud blocked at a local proxy.
- `scripts/validate_e2e.mjs "release/harness-<version>/win-unpacked/PCU Lab Portal.exe"`: the test build against the real Lambda handlers on this PC (`aws/lambda/local_cloud.py`), then launch stress.
- `scripts/validate_production.mjs "release/rc-<version>/PCU Lab Portal Setup <version>.exe"`: the release itself, installed, attacked and uninstalled. It backs up and restores this PC's real Runa store.

The release refuses every command-line switch, so the first two use the test build: the same code with `runaTestHarness` set inside its `app.asar`. `scripts/release_manifest.mjs` refuses to pass that build as a release.

## What these are not

**None of these is an end-to-end test.** Nothing here touches AWS, Supabase, a packaged exe, real browsers or a laboratory PC. Those are covered by the release smoke test in `docs/demo-preflight/RUNA_RELEASE_GATE_REPORT.md`.

## Safety

- `fakeShell.cjs` refuses every non-loopback socket and replaces `child_process`, so nothing is really killed.
- The only process really started is the sidecar, against a throwaway profile.
- `realElectronEntry.cjs` replaces `net.fetch` before `main.js` loads and uses a placeholder key.
- Each run uses its own temporary folder, including the user-data folder that the single-instance lock is keyed on, so a real Runa on the same PC is not affected.
- Endpoint URLs are read from `electron/main.ts` at run time and never printed.

## Sidecar tests

H6 and H8 use `python-service/.venv-sidecar` if it exists, otherwise `python`; set `PCU_TEST_PYTHON` to choose another. If the sidecar cannot start, H6 reports SKIP. A skip is not a pass.

App timers of 5 s or more run 10 times faster, so results here say nothing about real timing.
