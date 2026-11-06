# RUNA AWS capacity report: 1.0.1-rc.2

**For:** the research team and adviser, deciding how many PCs to start with.

## Bottom line

- **The real concurrency quota is 400**, read from AWS on 2026-11-06, with nothing reserved. The earlier figure of 10 is out of date. Lambda concurrency is no longer the expected limit; the open question is how fast the database answers.
- **No AWS measurement exists for any build from this branch.** Every number below is a simulation on this PC.
- **The highest tested endpoint count on AWS is zero.** The highest simulated count is 20 student PCs plus 3 staff clients.
- **Recommended safe initial count: 1–2 student PCs per lab**, as planned. This is a choice of caution, not a measured limit.
- **Do not treat 20 PCs as supported yet.** The quota now leaves plenty of room, but nothing has been measured on AWS. Real call times and Supabase limits can still stop it, so the staged gates stay in place.

## Verified versus unverified

| Fact | State |
|---|---|
| Account quota (`L-B99A9384`) | **400**, adjustable. Read 2026-11-06 |
| Reserved concurrency | **None:** all 400 unreserved. Read 2026-11-06 |
| Deployed versions | **rc.2**, deployed 2026-11-06. Hashes checked by `scripts/check_live_readiness.mjs` |
| CloudWatch throttles, errors, durations, concurrency | **Not read** |
| Supabase plan, connection limits, RLS | **Not verified** |
| Real database call time from Lambda | **Unknown.** The simulation assumes it, and it decides the outcome |

## Request patterns (rc.2)

From the code, per client, with its screen open and visible. A hidden dashboard stops polling.

| Client | Calls | Per minute, about |
|---|---|---|
| Student PC | Exam mode 20 s, dispatch 30 s, blocklist 60 s, station 120 s, own requests 30 s, own panel 30 s; heartbeat and attendance touch 5 min | 11 |
| Professor | Attendance, roster, exam, risk 15 s; codes 30 s | 18 |
| Administrator | Monitoring and command reads 15–30 s | 36 |
| Sign-in | 1 Lambda call and about 5 database calls; check-in is 1 call and 2 database calls | Burst |
| Assistant | 1 Lambda call held for several seconds | Modelled: a quarter of students, about every 7 minutes |

The assistant is the heaviest per request: one question holds a concurrency slot for as long as about 10–15 ordinary reads.

## Optimizations made

1. Polling jitter at start and on each cycle.
2. Single-flight: identical reads in flight share one request, and renderer polls never overlap.
3. Obsolete work skipped: hidden pages do not poll, and overlapping polls are dropped.
4. Bounded 429 backoff: reads pause 15–120 s, growing and jittered.
5. Idempotent write retries, using `client_op_id`.
6. Fewer duplicate reads: answers reused for 3 s and forgotten on any write.
7. At most 3 concurrent reads per PC, so a dashboard refresh is not one burst.
8. Background traffic reduced: exam poll 15→20 s, dispatch 20→30 s, approvals 10→15 s, COMMAND audit 15→30 s.
9. Assistant "server busy" separated from AI provider failure.
10. Sign-in: one throttle query instead of one per bucket. Check-in: 2 database calls instead of 3.

No SQS or redesign was added, and nothing here shows one is needed for the pilot.

## Simulated workload

`python scripts/workload_sim.py`, results in [workload-simulation.json](workload-simulation.json). **This is a simulation, not an AWS measurement.**

**Real in it:** the Lambda handlers, their authorization, the attendance rows, and the number of database calls per operation.

**Assumed in it:** 60 ms per database call unless stated, 25 ms Lambda overhead, 3% cold starts at +900 ms, 2.5 s per assistant answer, one lab's students all signing in within 2 seconds, every dashboard open and visible for 30 minutes. Fixed seed 7, so a run repeats exactly. The rc.1 rows use rc.1's client schedule and retry rules; the server side is rc.2's for both.

Each row: 2 professors and 1 administrator are additional clients. A request that finds the limit full gets a 429, as Lambda does.

| Build | Limit | DB call | Student PCs | Req/s | Peak conc. | Mean conc. | p95 ms | 429 % | Retries | Reads given up | 5xx | Signed in | Attendance missing / duplicated / wrong place |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| rc.1 | 10 | 60 ms | 2 | 1.66 | 10 | 0.23 | 205 | 0.33 | 10 | 0 | 0 | 2 | 0 / 0 / 0 |
| rc.1 | 10 | 60 ms | 4 | 2.09 | 10 | 0.28 | 205 | 0.27 | 10 | 0 | 0 | 4 | 0 / 0 / 0 |
| rc.1 | 10 | 60 ms | 10 | 3.41 | 10 | 0.45 | 205 | 0.73 | 45 | 0 | 0 | 10 | 0 / 0 / 0 |
| rc.1 | 10 | 60 ms | 20 | 5.61 | 10 | 0.72 | 205 | 1.38 | 139 | 0 | 0 | 20 | 0 / 0 / 0 |
| rc.2 | 10 | 60 ms | 2 | 1.55 | 4 | 0.21 | 205 | 0.0 | 0 | 0 | 0 | 2 | 0 / 0 / 0 |
| rc.2 | 10 | 60 ms | 4 | 1.89 | 4 | 0.25 | 205 | 0.0 | 0 | 0 | 0 | 4 | 0 / 0 / 0 |
| rc.2 | 10 | 60 ms | 10 | 2.93 | 6 | 0.4 | 205 | 0.0 | 0 | 0 | 0 | 10 | 0 / 0 / 0 |
| rc.2 | 10 | 60 ms | 20 | 4.73 | 9 | 0.6 | 205 | 0.0 | 0 | 0 | 0 | 20 | 0 / 0 / 0 |
| rc.2 | 10 | 150 ms | 10 | 2.9 | 7 | 0.73 | 475 | 0.0 | 0 | 0 | 0 | 10 | 0 / 0 / 0 |
| rc.2 | 10 | 150 ms | 20 | 4.67 | 10 | 1.12 | 475 | 0.13 | 11 | 0 | 0 | 20 | 0 / 0 / 0 |
| rc.2 | 10 | 300 ms | 10 | 2.88 | 10 | 1.25 | 925 | 0.0 | 0 | 0 | 0 | 10 | 0 / 0 / 0 |
| rc.2 | 10 | 300 ms | 20 | 4.6 | 10 | 1.89 | 925 | 0.37 | 28 | 3 | 0 | 20 | 0 / 0 / 0 |
| rc.2 | 4 | 60 ms | 10 | 2.96 | 4 | 0.38 | 205 | 0.21 | 11 | 0 | 0 | 10 | 0 / 0 / 0 |
| rc.2 | 4 | 60 ms | 20 | 4.7 | 4 | 0.6 | 205 | 0.73 | 59 | 3 | 0 | 20 | 0 / 0 / 0 |
| rc.2 | 2 | 150 ms | 20 | 4.75 | 2 | 0.89 | 475 | 24.44 | 1663 | 425 | 0 | 20 | 0 / 0 / 0 |

### What this shows

- **The bursts, not the average, are the risk.** Mean concurrency stays near 1 even at 20 PCs. The peak comes from sign-in and from assistant answers overlapping.
- **rc.2 removes the simulated throttling at the planned sizes** at the assumed database speed, where rc.1's schedule produced 429s at every size.
- **20 PCs has almost no margin.** Peak 9 of 10 at 60 ms. At 150 ms it reaches the limit, and at 300 ms some reads give up. The real database speed is the number to find.
- **Attendance held in every run**, including an extreme case of a limit of 2 with about a quarter of requests refused: nothing missing, duplicated or in the wrong place. Sign-in retries, the queue and operation ids absorbed it. That supports the design; it is not field evidence.
- **Session recovery is not measured here,** because no session was lost in any run. The recovery paths were exercised on the packaged build instead ([RUNA_INTEGRATION_TEST_REPORT.md](RUNA_INTEGRATION_TEST_REPORT.md)).

### What this does not model

Network latency from campus, Lambda's own scaling behaviour, Supabase connection limits, the AI provider's limits, a real class's sign-in pattern, or other uses of the account.

## What to measure, and when

| When | Owner action | Decision it feeds |
|---|---|---|
| Before Stage 0 | `aws service-quotas get-service-quota --service-code lambda --quota-code L-B99A9384 --profile Marika --region ap-southeast-1`; `aws lambda get-account-settings --profile Marika --region ap-southeast-1` | Confirm it is still 400 |
| After the smoke test | CloudWatch `Duration` p50 and p95 per function | **Put the real figure into `CALL_MS` and rerun the simulation** |
| Each stage | `ConcurrentExecutions` max, `Throttles`, `Errors`, `Duration` | Stage gates in the runbook |
| Before Stage 3 | Compare the Stage 2 peak with the quota | Attempt about 20 only if the Stage 2 peak is well under the quota, with Throttles at 0 |

If the quota is lower than 10, reduce the initial count, and keep assistant use staggered.
