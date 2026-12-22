Automated repair of SonarQube issue [`AaKMwhXquEQoGrBC4rLF`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhXquEQoGrBC4rLF) by O.R.A.C.L.E, run `20261221-184612Z-leo9`.

> ✅ **Independently verified before this pull request was opened**: SonarQube no longer reports the issue, no new issues, no newly failing tests, and the diff stays within its planned bounds. The repair agent did not judge its own work. A person makes the merge decision.

## The issue

| | |
|---|---|
| Rule | `python:S7497`: Cancellation exceptions should be re-raised after cleanup |
| Message | Ensure that the asyncio.CancelledError exception is re-raised after your cleanup code. |
| Location | `bolna/transcriber/transcriber_pool.py:367` |
| Impact | reliability, maintainability · HIGH |
| Introduced | 2026-03-12T13:26:24+0000 (per SonarQube) |
| Baseline | `1acb96b4e475` "oracle-test: inject test bug 4 for O.R.A.C.L.E testing" · analysis `87ce892e-ddc8-4677-a094-85ee12cc2d8a` |

**Data path** (source → sink):

1. `bolna/transcriber/transcriber_pool.py:333`: This function is async.

## Why this issue

Ranked by a transparent formula, score = impact × verifiability ÷ risk = 4.8 × 1.28 ÷ 1.167 = **5.2673**. Notes: lowest line coverage in scope 85%.

## The change

`bolna/transcriber/transcriber_pool.py`: +1 −0 lines (budget 80).

Made by [Tirion](https://tirioncode.com) (`claude-plan/claude-sonnet-5-5`) in an isolated worktree, session `sess_a554ed10d9d89d62`, attempt 1.

Tirion's own account (recorded, **not** used to decide):

> Re-raised asyncio.CancelledError after logging in TranscriberPool._standby_keepalive so cancellation is propagated.

## Evidence

| Check | Result |
|---|---|
| Tests | 3417 run, 10 failing, all of them already failing before the change (10 known failures, from repeated baseline runs); **0 newly failing** |
| Diff bounds | inside the planned files and line budget |
| Targeted issue | `python:S7497` in `bolna/transcriber/transcriber_pool.py`: 4 before → **3 after** |
| New issues | **0** |
| How | the baseline (analysis [`fdca82bf`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) and this change (analysis [`613468cc`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) were analysed in the public project `CoffeeAurCode_bolna_oracle_verify` and their issues compared by rule and file |

## Acceptance criteria (fixed before the repair)

- ✅ SonarQube no longer reports issue AaKMwhXquEQoGrBC4rLF (python:S7497) after the change
- ✅ the change introduces no new SonarQube issues
- ✅ every test that passed before the change still passes
- ✅ only these files change: bolna/transcriber/transcriber_pool.py
- ✅ at most 80 changed lines in total
- ✅ no existing test file is modified or deleted

**Decision:** accept: verified: SonarQube no longer reports the targeted issue, the change introduces no new issues, no test newly fails, and the diff stays within its bounds

<sub>Opened by O.R.A.C.L.E (Overnight Repository Analysis Correction Lifecycle Engine). The repair agent does not verify its own work: tests, the diff check and SonarQube do.</sub>