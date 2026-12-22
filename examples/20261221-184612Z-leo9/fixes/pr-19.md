Automated repair of SonarQube issue [`AaKXAEtpfV6pZh3an91e`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKXAEtpfV6pZh3an91e) by O.R.A.C.L.E, run `20261221-184612Z-leo9`.

> ✅ **Independently verified before this pull request was opened**: SonarQube no longer reports the issue, no new issues, no newly failing tests, and the diff stays within its planned bounds. The repair agent did not judge its own work. A person makes the merge decision.

## The issue

| | |
|---|---|
| Rule | `python:S7488`: Use non-blocking sleep functions in asynchronous code |
| Message | Replace this call to time.sleep() with an asynchronous sleep function. |
| Location | `bolna/input_handlers/dtmf.py:66` |
| Impact | reliability · HIGH |
| Introduced | 2026-12-21T05:03:53+0000 (per SonarQube) |
| Baseline | `1acb96b4e475` "oracle-test: inject test bug 4 for O.R.A.C.L.E testing" · analysis `87ce892e-ddc8-4677-a094-85ee12cc2d8a` |

**Data path** (source → sink):

1. `bolna/input_handlers/dtmf.py:64`: This function is async.

## Why this issue

Ranked by a transparent formula, score = impact × verifiability ÷ risk = 9.6 × 1.351 ÷ 1.167 = **11.1171**. Notes: new code: introduced 2026-12-21 05:03 UTC (impact ×2); lowest line coverage in scope 94%.

## The change

`bolna/input_handlers/dtmf.py`: +1 −2 lines (budget 80).

Made by [Tirion](https://tirioncode.com) (`claude-plan/claude-sonnet-5-5`) in an isolated worktree, session `sess_ebc9be53eba63926`, attempt 1.

Tirion's own account (recorded, **not** used to decide):

> Replaced blocking time.sleep() in the async _expire() timer with await asyncio.sleep() and removed the now-unused 'import time'. The timer can now be cancelled and no longer blocks the event loop.

## Evidence

| Check | Result |
|---|---|
| Tests | 3417 run, 10 failing, all of them already failing before the change (10 known failures, from repeated baseline runs); **0 newly failing** |
| Diff bounds | inside the planned files and line budget |
| Targeted issue | `python:S7488` in `bolna/input_handlers/dtmf.py`: 1 before → **0 after** |
| New issues | **0** |
| How | the baseline (analysis [`fdca82bf`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) and this change (analysis [`bc7bdc17`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) were analysed in the public project `CoffeeAurCode_bolna_oracle_verify` and their issues compared by rule and file |

## Acceptance criteria (fixed before the repair)

- ✅ SonarQube no longer reports issue AaKXAEtpfV6pZh3an91e (python:S7488) after the change
- ✅ the change introduces no new SonarQube issues
- ✅ every test that passed before the change still passes
- ✅ only these files change: bolna/input_handlers/dtmf.py
- ✅ at most 80 changed lines in total
- ✅ no existing test file is modified or deleted

**Decision:** accept: verified: SonarQube no longer reports the targeted issue, the change introduces no new issues, no test newly fails, and the diff stays within its bounds

<sub>Opened by O.R.A.C.L.E (Overnight Repository Analysis Correction Lifecycle Engine). The repair agent does not verify its own work: tests, the diff check and SonarQube do.</sub>