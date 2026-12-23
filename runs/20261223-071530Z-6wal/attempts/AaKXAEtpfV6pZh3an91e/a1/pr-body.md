Automated repair of SonarQube issue [`AaKXAEtpfV6pZh3an91e`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKXAEtpfV6pZh3an91e) by O.R.A.C.L.E, run `20261223-071530Z-6wal`.

> ✅ **Independently verified before this pull request was opened**: SonarQube no longer reports the issue, no new issues, no newly failing tests, and the diff stays within its planned bounds. The repair agent did not judge its own work. A person makes the merge decision.

## The issue

| | |
|---|---|
| Rule | `python:S7488`: Use non-blocking sleep functions in asynchronous code |
| Message | Replace this call to time.sleep() with an asynchronous sleep function. |
| Location | `bolna/input_handlers/dtmf.py:66` |
| Impact | reliability · HIGH |
| Introduced | 2026-12-21T05:03:53+0000 (per SonarQube) |
| Baseline | `9e01572a3fbf` "oracle-test: inject test bug 6 for O.R.A.C.L.E testing" · analysis `49ab70de-5ac1-47a4-8ffd-465587292a8d` |

**Data path** (source → sink):

1. `bolna/input_handlers/dtmf.py:64`: This function is async.

## Why this issue

Ranked by a transparent formula, score = impact × verifiability ÷ risk = 9.6 × 1.351 ÷ 1.167 = **11.1171**. Notes: new code: introduced 2026-12-21 05:03 UTC (impact ×2); lowest line coverage in scope 94%.

## The change

`bolna/input_handlers/dtmf.py`: +1 −2 lines (budget 80).

Made by [Tirion](https://tirioncode.com) (`claude-plan/claude-sonnet-5-6`) in an isolated worktree, session `sess_c8d4979955e444c3`, attempt 1.

Tirion's own account (recorded, **not** used to decide):

> In bolna/input_handlers/dtmf.py, replaced the blocking time.sleep(DTMF_INTERDIGIT_TIMEOUT_S) in the async _expire method with await asyncio.sleep(DTMF_INTERDIGIT_TIMEOUT_S), and removed the now-unused import time. The wait no longer blocks the event loop, which resolves python:S7488. The existing CancelledError handling can now take effect when the inter-digit timer is cancelled during the wait.

## The agent team

- Planned by the agent team (Scout on groq:openai/gpt-oss-20b, Planner on groq:openai/gpt-oss-120b, Engineer on groq:openai/gpt-oss-20b): Replace the blocking time.sleep call with a non‑blocking await asyncio.sleep while preserving cancellation handling.
- The Verifier (on claude-code:claude-sonnet-5-5) saw nothing to object to. That is a second opinion on the evidence, not proof that the fix is right.

The team prepares the work order and gives a second opinion. It can only make the verdict stricter; the checks below decide.

## Evidence

| Check | Result |
|---|---|
| Tests | 3417 run, 10 failing, all of them already failing before the change (10 known failures, from repeated baseline runs); **0 newly failing** |
| Diff bounds | inside the planned files and line budget |
| Targeted issue | `python:S7488` in `bolna/input_handlers/dtmf.py`: 1 before → **0 after** |
| New issues | **0** |
| How | the baseline (analysis [`a297ebbf`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) and this change (analysis [`4536f789`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) were analysed in the public project `CoffeeAurCode_bolna_oracle_verify` and their issues compared by rule and file |

## Acceptance criteria (fixed before the repair)

- ✅ SonarQube no longer reports issue AaKXAEtpfV6pZh3an91e (python:S7488) after the change
- ✅ the change introduces no new SonarQube issues
- ✅ every test that passed before the change still passes
- ✅ only these files change: bolna/input_handlers/dtmf.py
- ✅ at most 80 changed lines in total
- ✅ no existing test file is modified or deleted

**Decision:** accept: verified: SonarQube no longer reports the targeted issue, the change introduces no new issues, no test newly fails, and the diff stays within its bounds

<sub>Opened by O.R.A.C.L.E (Overnight Repository Analysis Correction Lifecycle Engine). The repair agent does not verify its own work: tests, the diff check and SonarQube do.</sub>