Automated repair of SonarQube issue [`AaKMwhZzuEQoGrBC4rLo`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZzuEQoGrBC4rLo) by O.R.A.C.L.E, run `20261221-184612Z-leo9`.

> ✅ **Independently verified before this pull request was opened**: SonarQube no longer reports the issue, no new issues, no newly failing tests, and the diff stays within its planned bounds. The repair agent did not judge its own work. A person makes the merge decision.

## The issue

| | |
|---|---|
| Rule | `python:S7497`: Cancellation exceptions should be re-raised after cleanup |
| Message | Ensure that the asyncio.CancelledError exception is re-raised after your cleanup code. |
| Location | `bolna/synthesizer/openai_synthesizer.py:310` |
| Impact | reliability, maintainability · HIGH |
| Introduced | 2026-11-27T03:27:32+0000 (per SonarQube) |
| Baseline | `e1f2a5739511` "oracle-test: inject test bug 1 for O.R.A.C.L.E testing" · analysis `a8215d49-2da2-4485-a665-dbea583c6e4c` |

**Data path** (source → sink):

1. `bolna/synthesizer/openai_synthesizer.py:294`: This function is async.

## Why this issue

Ranked by a transparent formula, score = impact × verifiability ÷ risk = 4.8 × 1.368 ÷ 1.167 = **5.6287**. Notes: lowest line coverage in scope 96%.

## The change

`bolna/synthesizer/openai_synthesizer.py`: +17 −15 lines (budget 80).

Made by [Tirion](https://tirioncode.com) (`claude-plan/claude-sonnet-5-5`) in an isolated worktree, session `sess_76d40e1c934aec2f`, attempt 1.

Tirion's own account (recorded, **not** used to decide):

> Refactored _next_audio in openai_synthesizer.py: read-stopping cleanup moved into a local stop_read() helper; the CancelledError handler now awaits it and re-raises directly (bare raise) instead of setting a flag and raising later. Behavior preserved: the read is always stopped before the stream is closed, and cancellation still propagates.

## Evidence

| Check | Result |
|---|---|
| Tests | 3417 run, 10 failing, all of them already failing before the change (10 known failures, from repeated baseline runs); **0 newly failing** |
| Diff bounds | inside the planned files and line budget |
| Targeted issue | `python:S7497` in `bolna/synthesizer/openai_synthesizer.py`: 2 before → **1 after** |
| New issues | **0** |
| How | the baseline (analysis [`fe5486fa`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) and this change (analysis [`3cec94e7`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) were analysed in the public project `CoffeeAurCode_bolna_oracle_verify` and their issues compared by rule and file |

## Acceptance criteria (fixed before the repair)

- ✅ SonarQube no longer reports issue AaKMwhZzuEQoGrBC4rLo (python:S7497) after the change
- ✅ the change introduces no new SonarQube issues
- ✅ every test that passed before the change still passes
- ✅ only these files change: bolna/synthesizer/openai_synthesizer.py
- ✅ at most 80 changed lines in total
- ✅ no existing test file is modified or deleted

**Decision:** accept: verified: SonarQube no longer reports the targeted issue, the change introduces no new issues, no test newly fails, and the diff stays within its bounds

<sub>Opened by O.R.A.C.L.E (Overnight Repository Analysis Correction Lifecycle Engine). The repair agent does not verify its own work: tests, the diff check and SonarQube do.</sub>