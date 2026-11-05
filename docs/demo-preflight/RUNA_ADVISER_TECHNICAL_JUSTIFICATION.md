# Proposed adjustment to RUNA's live evaluation: technical justification

**For:** the thesis adviser
**From:** the RUNA team
**Status:** proposal for approval. Nothing below has been approved.

The original requirement is a live test across **four computer laboratories with about 20 PCs each**. We propose to begin with a **controlled two-laboratory pilot**, with a **one-laboratory contingency**, and we explain the technical reasons below. The system's intended scope (institution-wide use across PCU-D laboratories) is unchanged. Only the evaluation sample is smaller.

## 1. Why two laboratories first

- **It still exercises every multi-laboratory function:**
  - one administrator monitoring two labs;
  - two professors working at the same time in different labs, each limited to their own class;
  - students in both labs, with attendance kept apart by lab and class;
  - station identity and assignment across labs.
- **It fits the measured constraint.** RUNA's backend runs on AWS Lambda. Our request to raise the account's concurrency limit (last recorded as 10 simultaneous executions) was denied.
  - The system already spreads its background traffic out: staggered polling, retries with randomised waits, offline queues.
  - Our source-code analysis estimates an *average* of only 1–2.5 simultaneous executions at 10–20 active PCs (assumed call durations; not yet measured).
  - The risk is *bursts*: many students signing in at the same moment, the administrator's dashboard refreshing several views at once, and assistant questions that hold a slot for seconds. A staged two-lab pilot lets us measure those bursts safely.
- **It allows staged growth with stop rules.**
  1. 1–2 PCs per lab;
  2. about 10 PCs in total;
  3. up to about 20, only if the previous stage shows no sustained throttling, no incorrect attendance and no loss of administrator visibility.
  - This produces evidence at each step rather than one large test that could fail without telling us why.
- **It reduces risk to participants.**
  - Sign-in protection counts failed attempts per public network address.
  - If the labs share one campus address, a burst of mistyped codes in one lab could briefly block sign-in for everyone.
  - Smaller, staggered groups keep that risk low while we measure it.

## 2. Why one laboratory is a reasonable contingency

- If two labs cannot be run safely (room availability, network or capacity), a single lab with 1 administrator, 1 professor and 5–10 students still tests the complete **student–professor–administrator workflow**: sign-in, attendance, monitoring, approvals, the assistant and audit.
- It would be reported as a **functional evaluation**. It would not support claims about separation between laboratories.

## 3. Adviser-required workflows that remain covered

| Workflow | Two labs | One lab |
|---|---|---|
| Administrator oversees laboratories, stations, approvals, audit | Yes (two labs) | Yes (one lab) |
| Professor distributes the class code and monitors attendance | Yes (two professors, concurrently) | Yes (one) |
| Students sign in to the correct class and lab, use the assistant, generate attendance | Yes | Yes |
| Separation of labs and of professors' records | Yes | No |
| Station registration and assignment across labs | Yes | Single lab only |

## 4. What can and cannot be claimed

**Can be claimed (if observed):**
- the workflows work for the observed number of PCs in two labs;
- the measured latencies;
- the highest stable PC count reached;
- whether throttling occurred and how the system recovered;
- attendance accuracy against a manual roster.

**Cannot be claimed from this pilot:**
- capacity for 80 endpoints or four labs;
- preventive website blocking (RUNA detects visits from browser history and closes the browser afterwards);
- OS-level lockdown (none exists; full-screen mode is an application window only);
- independent student identity verification (students enter their own student number, checked only against the roster);
- malware scanning with signatures;
- long-term reliability.

## 5. How the AWS limit shapes the procedure

- The limit is shared by every PC and every function. It counts executions running *at the same moment*, not total requests. Twenty PCs therefore do **not** need twenty simultaneous executions.
- The procedure staggers launches (about 15 s apart) and sign-ins (groups of 3–5, about 30 s apart).
- The administrator keeps the busiest dashboard views closed between observations, and assistant use is supervised.
- The account owner reads the actual limit and the AWS throttling metrics before and after each stage. **The current limit has not yet been re-verified.** Until it is, the pilot stops at about 10 PCs.

## 6. How results will be reported in the thesis

- The **original four-laboratory requirement and the adjustment** will both be stated, with this justification and the adviser's decision.
- The **actual sample** will be reported separately from the system's intended scope:
  - labs, PCs available and PCs active;
  - students, professors and administrators;
  - build checksum.
- **Each measure** is reported with its sample size:
  - median and 95th percentile only where there are enough observations;
  - otherwise the individual values.
- **Failures and stopped stages** are reported as results, not omitted.
- **Known limitations** are listed explicitly:
  - those in section 4;
  - fixes that were not deployed at test time;
  - the use of mocked-cloud automated tests as supporting, not field, evidence.
- **Usability** results appear only if collected with the approved Chapter III instruments. The Chapter III methodology is not changed without approval.

**Requested decision:** approve the two-laboratory staged pilot as the initial live evaluation, with the one-laboratory contingency, or advise otherwise.
