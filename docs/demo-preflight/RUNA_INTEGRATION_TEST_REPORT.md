# RUNA integration test report: 1.0.1-rc.4

**For:** the research team, adviser and ICTC, to see exactly what has and has not been shown.

| Item | Value |
|---|---|
| Build | 1.0.1-rc.4 from commit `e2eb36a`. Runs on the deployed rc.2 cloud: Lambda sources unchanged |
| Date | 2026-11-09 |
| Machine | Development PC: Windows 10 Pro 19045, Node 22.19.0, Python 3.13.7. **Not a laboratory PC** |
| People | Synthetic identities only. No real student data was used |

## Evidence by kind

Kept apart on purpose. A pass in one row is not evidence for a row below it.

| Kind | What is real | What is stood in | Result |
|---|---|---|---|
| Unit tests | The logic under test | Cloud and OS | **57/57 suites**, 0 failed. New: export rows, CSV escaping, and R-20 in `records` |
| Mocked integration | Compiled `main.js`, every IPC handler | Electron shell, cloud | Included in the row above |
| Real handlers | The Lambda code, tokens, authorization | Database (`aws/lambda/local_cloud.py`) | **44/44** workflow tests, plus 189 handler tests. New: admin attendance export through the real handlers, **10/10** |
| Real Postgres | The migrations and indexes (PGlite) | Supabase hosting | **20/20** on real Postgres, including migration 012 |
| Real Electron | The binary, window, store, `main.js`, unpackaged | Cloud unreachable | **4/4** on Electron 44.7.2, rerun for rc.4 |
| Packaged, no cloud | Test build, sidecar, preload API | Cloud blocked at a proxy | **52/52** |
| Packaged, end to end | Test build, sidecar, sign-in, tokens, attendance, Lambda code | Database, AI provider | **58/58** |
| Packaged, attendance export | Test build: the admin clicks the real form, the real download is saved and read; professor view | Database | **29/29**. The CSVs then opened in **real Excel** (Microsoft 365, comma list separator): correct text, `ñ`, commas, quotes and line breaks; **0 formula cells** |
| Packaged, production | **The release itself**, installed and attacked | Cloud refuses a placeholder key | **35/35** |
| **Real cloud integration** | | | **None. Not run.** The rc.2 cloud is deployed, but no build has used it with test identities yet. The smoke test does that, including the export (check 19) |
| **Real laboratory PC** | | | **None. Not run.** No ICTC authorization or access |

The test build is the release's code with one marker added, because the release refuses the switches a test needs. Results on it are evidence about the shared code, not about the release's own guard, which the production run covers.

## Workflows

| Workflow | Handlers (`test_workflows.py`) | Packaged end to end | Live |
|---|---|---|---|
| 1 Administrator: sign in, both labs, stations, classes, roster | 1/1 pass | 4/4 pass | Not run |
| 1b Administrator: attendance export, filters and grouping | 10/10 pass | 29/29 pass, through the rendered screens | Not run |
| 2 Professor A: own class only, cross-lab refused | 5/5 pass, shared with workflow 3 | 5/5 pass | Not run |
| 3 Professor B: the same, independently and at once | Pass, including both at once | 5/5 pass, one after the other | Not run |
| 4 Student: sign in, station, assistant, check-in, second launch, sign out | 7/7 pass | 9/9 pass | Not run |
| 5 Recovery: 429, outage, database failure, sidecar stop, restart and replay | 7/7 pass | 13/13 pass | Not run |
| 6 Security: debugging, IPC, isolation, attendance, audit, policy, approvals, sessions | 5/5 pass, plus 8 throttling, 9 station and 2 audit retry tests | 15/15 pass; debugging is covered by the production run | Not run |

Not exercised in the packaged run: real browsers being closed by enforcement, real USB, the rendered admin screens other than CLASSES, Windows sign-in auto-start, a network timeout that hangs rather than fails at once, and two PCs at the same time (one PC played each role in turn; simultaneous professors were covered at handler level).

## Launch stress

| Run | Build | Launches | Crashes | Result |
|---|---|---|---|---|
| 30 rounds of 8 at the same instant, from nothing; clean exit and forced kill alternating | Test build | 240 | 0 | 210 exit 0, plus 30 that held the lock and were closed. One app per round |
| 3 rounds of 8 at the same instant, against a running app | Installed release | 24 | 0 | All exit 0; the primary process unchanged |
| Hostile and plain second launch | Installed release | 2 | 0 | Exit 1 and 0; primary unchanged |

Zero failures in 240 launches is not proof. It puts the rate below about 1.25% per launch on this PC at 95% confidence (rule of three), and launches in a round are not fully independent. No stress protocol has been agreed with ICTC; these runs are the protocol used here, and no lab PC was involved.

## Failures found while testing

Kept here so the passes above can be read fairly. All were resolved before the final run.

| Found by | Problem | Kind | Resolution |
|---|---|---|---|
| Workflow tests | A wrong code from an unassigned PC reported `unassigned_pc` and was never counted | **Product** | Station check moved after code validation |
| Own review | The offline class cache and `session:get` exposed more than they should | **Product** | Scoped; token removed |
| Trial package | The manifest gate crashed: `FuseState` is not exported by `@electron/fuses` | Tooling | Fixed before the release build, which is why a trial was run |
| Dry run | Validator: wrong log regex, PowerShell exit code, and an empty folder Chromium creates before `main.js` | Test | Fixed. The folder is harmless and the check now asks whether data was written |
| Dry run | "The window came back" failed | Test | The script gave the minimize no time to finish. Passed on the final run with an 800 ms wait, as the earlier validator had |
| `records` suite | A reused read answered an offline check within 3 s | Test | Correct behaviour for the same token; the test now waits past the window |
| First debug probe | All runs invalid: this shell sets `ELECTRON_RUN_AS_NODE` | Test | Removed from every child; the `runAsNode` fuse closes it in the release |
| `npm audit fix --omit=dev` | Pruned dev packages from `node_modules` | Tooling | `npm ci` before the final tests. The lockfile was not affected |
| rc.4 review | Formula text in CSV cells ran in Excel (R-21) | **Product** | Escaped in the shared CSV writer |
| rc.4 testing | A From date was sent as UTC midnight, 08:00 in the lab, so an early check-in on the first day was exported as absent | **Product** | Lab midnight is sent. Covered by the export tests |
| rc.4 testing | The no-match message was green, like a success | **Product** | Amber |
| rc.4 release | R-20 was still open in the first rc.4 candidate, rc.3 | **Product** | Fixed and rebuilt as rc.4. rc.3 is not distributed |

## Commands

All on the final artifacts, in this order. For rc.4, `npm ci` and `workload_sim.py` were not rerun: the lockfile differs from rc.2 only in the version, and nothing that affects cloud load changed. The rest were run on rc.4:

```
npm ci
npx tsc -p tsconfig.json --noEmit
npx tsc -p tsconfig.electron.json --noEmit
npm run build:win
node --no-warnings scripts/validate_production.mjs "release/rc-1.0.1-rc.4/PCU Lab Portal Setup 1.0.1-rc.4.exe"
node --no-warnings scripts/validate_packaged.mjs "release/harness-1.0.1-rc.4/win-unpacked/PCU Lab Portal.exe"
node --no-warnings scripts/validate_e2e.mjs "release/harness-1.0.1-rc.4/win-unpacked/PCU Lab Portal.exe" 30
node --no-warnings scripts/validate_export_ui.mjs "release/harness-1.0.1-rc.4/win-unpacked/PCU Lab Portal.exe"
npm test
npm run test:electron
python python-service/test_browser_history.py
python python-service/test_local_token.py
python scripts/workload_sim.py
```

The production run's ordinary launch sent requests to the live Lambdas with a placeholder key. They were refused at the key check (status 401), before any data access. This PC's Runa store was backed up and restored byte for byte. The no-cloud run refused 26 outbound attempts at a local proxy.
