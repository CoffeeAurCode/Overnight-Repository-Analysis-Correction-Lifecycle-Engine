Automated repair of SonarQube issue [`AaKMwhZvuEQoGrBC4rLj`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZvuEQoGrBC4rLj) by O.R.A.C.L.E, run `20261221-184612Z-leo9`.

> ✅ **Independently verified before this pull request was opened**: SonarQube no longer reports the issue, no new issues, no newly failing tests, and the diff stays within its planned bounds. The repair agent did not judge its own work. A person makes the merge decision.

## The issue

| | |
|---|---|
| Rule | `python:S7497`: Cancellation exceptions should be re-raised after cleanup |
| Message | Ensure that the asyncio.CancelledError exception is re-raised after your cleanup code. |
| Location | `bolna/synthesizer/synthesizer_pool.py:192` |
| Impact | reliability, maintainability · HIGH |
| Introduced | 2026-03-12T13:26:24+0000 (per SonarQube) |
| Baseline | `e1f2a5739511` "oracle-test: inject test bug 1 for O.R.A.C.L.E testing" · analysis `a8215d49-2da2-4485-a665-dbea583c6e4c` |

**Data path** (source → sink):

1. `bolna/synthesizer/synthesizer_pool.py:178`: This function is async.

## Why this issue

Ranked by a transparent formula, score = impact × verifiability ÷ risk = 4.8 × 1.312 ÷ 1.167 = **5.397**. Notes: lowest line coverage in scope 89%.

## The change

`bolna/synthesizer/synthesizer_pool.py`: +1 −0 lines (budget 80).

Made by [Tirion](https://tirioncode.com) (`claude-plan/claude-sonnet-5-6`) in an isolated worktree, session `sess_bc3b5204ed6f104f`, attempt 1.

Tirion's own account (recorded, **not** used to decide):

> Added `raise` after the log line in the `except asyncio.CancelledError` handler of SynthesizerPool._run_generate, so cancellation propagates instead of being swallowed (python:S7497). The callers that cancel and await this task (switch and cleanup) already catch CancelledError.

## Evidence

| Check | Result |
|---|---|
| Tests | 3417 run, 9 failing, all of them already failing before the change (10 known failures, from repeated baseline runs); **0 newly failing** |
| Diff bounds | inside the planned files and line budget |
| Targeted issue | `python:S7497` in `bolna/synthesizer/synthesizer_pool.py`: 4 before → **3 after** |
| New issues | **0** |
| How | the baseline (analysis [`fe5486fa`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) and this change (analysis [`ab197093`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) were analysed in the public project `CoffeeAurCode_bolna_oracle_verify` and their issues compared by rule and file |

## Acceptance criteria (fixed before the repair)

- ✅ SonarQube no longer reports issue AaKMwhZvuEQoGrBC4rLj (python:S7497) after the change
- ✅ the change introduces no new SonarQube issues
- ✅ every test that passed before the change still passes
- ✅ only these files change: bolna/synthesizer/synthesizer_pool.py
- ✅ at most 80 changed lines in total
- ✅ no existing test file is modified or deleted

**Decision:** accept: verified: SonarQube no longer reports the targeted issue, the change introduces no new issues, no test newly fails, and the diff stays within its bounds

<sub>Opened by O.R.A.C.L.E (Overnight Repository Analysis Correction Lifecycle Engine). The repair agent does not verify its own work: tests, the diff check and SonarQube do.</sub>