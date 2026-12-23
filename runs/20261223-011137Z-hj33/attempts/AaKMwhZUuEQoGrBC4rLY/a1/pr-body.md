Automated repair of SonarQube issue [`AaKMwhZUuEQoGrBC4rLY`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZUuEQoGrBC4rLY) by O.R.A.C.L.E, run `20261223-011137Z-hj33`.

> ✅ **Independently verified before this pull request was opened**: SonarQube no longer reports the issue, no new issues, no newly failing tests, and the diff stays within its planned bounds. The repair agent did not judge its own work. A person makes the merge decision.

## The issue

| | |
|---|---|
| Rule | `python:S7497`: Cancellation exceptions should be re-raised after cleanup |
| Message | Ensure that the asyncio.CancelledError exception is re-raised after your cleanup code. |
| Location | `bolna/agent_manager/task_manager.py:3739` |
| Impact | maintainability, reliability · HIGH |
| Introduced | 2026-04-27T13:49:32+0000 (per SonarQube) |
| Baseline | `9e01572a3fbf` "oracle-test: inject test bug 6 for O.R.A.C.L.E testing" · analysis `c34337bb-d395-4981-9b49-b738cfddd35c` |

**Data path** (source → sink):

1. `bolna/agent_manager/task_manager.py:3697`: This function is async.

## Why this issue

Ranked by a transparent formula, score = impact × verifiability ÷ risk = 4.8 × 1.128 ÷ 1.167 = **4.6403**. Notes: lowest line coverage in scope 66%.

## The change

`bolna/agent_manager/task_manager.py`: +1 −1 lines (budget 80).

Made by [Tirion](https://tirioncode.com) (`claude-plan/claude-sonnet-5-6`) in an isolated worktree, session `sess_ec4231c798dd3dd6`, attempt 1.

Tirion's own account (recorded, **not** used to decide):

> In TaskManager._listen_events, replaced `break` with `raise` in the `except asyncio.CancelledError` handler, so cancellation is re-raised after the log message, as python:S7497 requires. The listener is cancelled via process_task_cancellation, which already catches CancelledError, so shutdown behaviour is preserved.

## The agent team

- The agent team was not available: the request cap was reached (8 model requests) without a usable answer. Tirion got the fixed plan.
- The Verifier (on groq:openai/gpt-oss-120b) saw nothing to object to. That is a second opinion on the evidence, not proof that the fix is right.

The team prepares the work order and gives a second opinion. It can only make the verdict stricter; the checks below decide.

## Evidence

| Check | Result |
|---|---|
| Tests | 3417 run, 10 failing, all of them already failing before the change (10 known failures, from repeated baseline runs); **0 newly failing** |
| Diff bounds | inside the planned files and line budget |
| Targeted issue | `python:S7497` in `bolna/agent_manager/task_manager.py`: 10 before → **9 after** |
| New issues | **0** |
| How | the baseline (analysis [`e08c7b6f`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) and this change (analysis [`ca9a7f12`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) were analysed in the public project `CoffeeAurCode_bolna_oracle_verify` and their issues compared by rule and file |

## Acceptance criteria (fixed before the repair)

- ✅ SonarQube no longer reports issue AaKMwhZUuEQoGrBC4rLY (python:S7497) after the change
- ✅ the change introduces no new SonarQube issues
- ✅ every test that passed before the change still passes
- ✅ only these files change: bolna/agent_manager/task_manager.py
- ✅ at most 80 changed lines in total
- ✅ no existing test file is modified or deleted

**Decision:** accept: verified: SonarQube no longer reports the targeted issue, the change introduces no new issues, no test newly fails, and the diff stays within its bounds

<sub>Opened by O.R.A.C.L.E (Overnight Repository Analysis Correction Lifecycle Engine). The repair agent does not verify its own work: tests, the diff check and SonarQube do.</sub>