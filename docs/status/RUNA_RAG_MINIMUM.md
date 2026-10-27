# RUNA: smallest changes for defensible RAG grounding (T-14)

**Status:** analysis only. No code changed. The code items need the team's authorization to redeploy the `runa-ai-task` Lambda; the content items need sources the team is allowed to use.
**Date:** 2026-10-27

## 1. What the evidence shows today

| Finding | Evidence |
|---|---|
| Retrieval is lexical: each chunk is scored by the number of words it shares with the question, divided by the square root of the question's word count | `aws/lambda/runa_ai_task_handler.py:85-95` (`_kb_tokenize`, `_kb_score`) |
| Common words count ("what", "is", "the", "can"), and at least one chunk is always injected, even with a score of 0 | `_kb_select`, `runa_ai_task_handler.py:97-142` (the first chunk is taken before the `score <= 0` stop, and a fallback adds the top chunk when nothing was picked) |
| Policy questions retrieve the right section; off-topic questions ("capital of France", "explain recursion") still receive 3 unrelated policy excerpts | Audit check V9 (`docs/status/RUNA_PROGRESS_BASELINE.md`) |
| The knowledge base is two team-written files (about 876 words, 13 chunks): sign-in, vault, browsing, USB, integrity, exam mode, attendance, session behaviour. No academic material and no adopted PCU document | `knowledge/governance-overview.md`, `knowledge/lab-session-behavior.md` |
| Citations (`ragCitations`, `ragUsed`) come back from the Lambda but are neither shown to the student nor recorded | `src/app/components/agentic/ProductivityAssistant.tsx` (only `useKnowledgeBase: true` is sent); `src/app/ipc/useElectron.ts` types |
| There is no retrieval test | `scripts/run_tests.mjs` |

So today the system can claim **policy-grounded** answers for lab-rule questions. It cannot claim **academic** grounding: there is no academic content to retrieve, and no measurement of retrieval quality.

## 2. The smallest set of changes

| # | Change | Size | Owner | Needs |
|---|---|---|---|---|
| R-1 | **Relevance floor.** Ignore stopwords when scoring; require a minimum score (at least two shared content words); remove the forced first chunk and the fallback. When nothing matches, add one line telling the model that no knowledge-base excerpt matched, so it answers generally and says so | About 15 lines in `runa_ai_task_handler.py` plus Lambda tests (the audit's V9 questions become test cases) | Claude, on approval | Team redeploys `runa-ai-task` (`python scripts/package_lambdas.py`, then the printed `update-function-code` command) |
| R-2 | **Show sources.** Under an answer that used the knowledge base, list the source titles from `ragCitations` | About 15 lines in `ProductivityAssistant.tsx` | Claude, on approval | None (desktop only) |
| R-3 | **Record grounding, not content.** Add `ragUsed` and the chunk IDs (numbers only) to the `chat_response` audit row | About 3 lines in `ProductivityAssistant.tsx` | Claude, on approval | None. Keeps T-02 minimization: IDs, not text |
| R-4 | **Academic content.** Add a small set of curated files: (a) PCU lab rules or ICTC documents once the team has permission and the policy is adopted; (b) short study notes for the courses that use the labs, written by the team and citing openly licensed sources. Name each `topic.student.md` (or `.admin.md`) with the source and licence at the top | Content work | **Team** | Permission and licences; re-seed with `python scripts/seed_knowledge_base.py` (writes to the production database, so a team action) |
| R-5 | **Measure retrieval.** A small script that runs `_kb_select` over the local `knowledge/` chunks for a question list and reports how often the expected section is in the top 1 and top 3 | About 40 lines plus a test | Claude writes the script on approval | **The question list must be written by the team**, from real student questions or the course material, before looking at the results. Claude must not invent it, because it becomes Chapter 4 data |

Not proposed (scope freeze): embeddings or vector search, re-ranking, multi-step "agentic" retrieval, new infrastructure.

## 3. Acceptance criteria

1. The policy questions from audit check V9 still retrieve their section first.
2. "What is the capital of France?" and similar off-topic questions retrieve nothing, and the answer says the knowledge base had no matching entry.
3. An answer that used the knowledge base shows its source titles.
4. `chat_response` audit rows carry `ragUsed` and chunk IDs, never excerpt text.
5. Lambda tests and the full suite pass.
6. If R-4 and R-5 are done: Recall@1 and Recall@3 on the team's question list, reported as offline evidence with the question list in an appendix.

## 4. What Chapter 4 can claim in each case

| Done | Defensible claim |
|---|---|
| Nothing | "Answers about lab policy are grounded in a small policy knowledge base by lexical retrieval." Not "academic grounding". Off-topic retrieval noise is a stated limitation (L-07) |
| R-1 to R-3 | As above, plus: "retrieval is gated by relevance; sources are shown; the share of answers grounded in the knowledge base is measured from audit rows" (field data) |
| R-1 to R-5 | "Retrieval-augmented answers for lab policy and selected course topics; retrieval accuracy Recall@k on a team-authored question set" (offline) |

## 5. Recommendation

Do R-1 to R-3 before the Oct 31 freeze if the team authorizes the Lambda redeploy. They are small and close the transparency gap. Do R-4 and R-5 only if the team can supply permitted sources and write the question list by Oct 30. Otherwise narrow the manuscript's claim to policy grounding (Objective 4 and Algorithm 3) and keep academic grounding as a recommendation.
