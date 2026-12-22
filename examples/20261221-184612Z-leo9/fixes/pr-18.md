Automated repair of SonarQube issue [`AaKMwhXquEQoGrBC4rLE`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhXquEQoGrBC4rLE) by O.R.A.C.L.E, run `20261221-184612Z-leo9`.

> ✅ **Independently verified before this pull request was opened**: SonarQube no longer reports the issue, no new issues, no newly failing tests, and the diff stays within its planned bounds. The repair agent did not judge its own work. A person makes the merge decision.

## The issue

| | |
|---|---|
| Rule | `python:S7497`: Cancellation exceptions should be re-raised after cleanup |
| Message | Ensure that the asyncio.CancelledError exception is re-raised after your cleanup code. |
| Location | `bolna/transcriber/transcriber_pool.py:330` |
| Impact | reliability, maintainability · HIGH |
| Introduced | 2026-11-30T04:56:16+0000 (per SonarQube) |
| Baseline | `bce666d23561` "oracle-test: inject test bug 3 for O.R.A.C.L.E testing" · analysis `27471e9e-4e54-403d-8ad3-c964fad8850c` |

**Data path** (source → sink):

1. `bolna/transcriber/transcriber_pool.py:303`: This function is async.

## Why this issue

Ranked by a transparent formula, score = impact × verifiability ÷ risk = 4.8 × 1.28 ÷ 1.167 = **5.2673**. Notes: lowest line coverage in scope 85%.

## The change

`bolna/transcriber/transcriber_pool.py`: +1 −0 lines (budget 80).

Made by [Tirion](https://tirioncode.com) (`claude-plan/claude-sonnet-5-5`) in an isolated worktree, session `sess_3501d929d24fe0fb`, attempt 1.

Tirion's own account (recorded, **not** used to decide):

> Re-raised asyncio.CancelledError after the log statement in the output forwarder's except handler in transcriber_pool.py, so cancellation propagates (python:S7497).

## Evidence

| Check | Result |
|---|---|
| Tests | 3417 run, 10 failing, all of them already failing before the change (10 known failures, from repeated baseline runs); **0 newly failing** |
| Diff bounds | inside the planned files and line budget |
| Targeted issue | `python:S7497` in `bolna/transcriber/transcriber_pool.py`: 4 before → **3 after** |
| New issues | **0** |
| How | the baseline (analysis [`3749628e`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) and this change (analysis [`fac56f94`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) were analysed in the public project `CoffeeAurCode_bolna_oracle_verify` and their issues compared by rule and file |

## Acceptance criteria (fixed before the repair)

- ✅ SonarQube no longer reports issue AaKMwhXquEQoGrBC4rLE (python:S7497) after the change
- ✅ the change introduces no new SonarQube issues
- ✅ every test that passed before the change still passes
- ✅ only these files change: bolna/transcriber/transcriber_pool.py
- ✅ at most 80 changed lines in total
- ✅ no existing test file is modified or deleted

**Decision:** accept: verified: SonarQube no longer reports the targeted issue, the change introduces no new issues, no test newly fails, and the diff stays within its bounds

<sub>Opened by O.R.A.C.L.E (Overnight Repository Analysis Correction Lifecycle Engine). The repair agent does not verify its own work: tests, the diff check and SonarQube do.</sub>