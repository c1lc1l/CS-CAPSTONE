# Field evidence

**No field data has been collected.** This folder stays empty until lab testing is authorized by ICTC and the university and participants have signed consent forms.

When field testing happens (`docs/FIELD_TEST_PROTOCOL.md`), each day adds:

- the build checksum the PCs ran (must match a file in `../build/`);
- the scenario log (pass, fail or not tested per scenario, with times);
- the pseudonymous field export with `ground_truth` filled in blind, and the evaluator output (`python ml/behavioral/evaluate_field.py ... --json`);
- latency (stopwatch) and resource-usage readings (Task Manager) per PC;
- the attendance reconciliation sheet totals.

Survey data (SUS and any approved quality questionnaire) goes here as score sheets without respondent names.
