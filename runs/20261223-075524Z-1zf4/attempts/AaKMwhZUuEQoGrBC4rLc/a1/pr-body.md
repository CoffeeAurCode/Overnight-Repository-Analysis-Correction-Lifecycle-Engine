Automated repair of SonarQube issue [`AaKMwhZUuEQoGrBC4rLc`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZUuEQoGrBC4rLc) by O.R.A.C.L.E, run `20261223-075524Z-1zf4`.

> ✅ **Independently verified before this pull request was opened**: SonarQube no longer reports the issue, no new issues, no newly failing tests, and the diff stays within its planned bounds. The repair agent did not judge its own work. A person makes the merge decision.

## The issue

| | |
|---|---|
| Rule | `python:S7497`: Cancellation exceptions should be re-raised after cleanup |
| Message | Ensure that the asyncio.CancelledError exception is re-raised after your cleanup code. |
| Location | `bolna/agent_manager/task_manager.py:8655` |
| Impact | reliability, maintainability · HIGH |
| Introduced | 2024-10-12T08:47:40+0000 (per SonarQube) |
| Baseline | `9e01572a3fbf` "oracle-test: inject test bug 6 for O.R.A.C.L.E testing" · analysis `9fa81c07-608c-44a0-848f-0afdf49fbd95` |

**Data path** (source → sink):

1. `bolna/agent_manager/task_manager.py:8574`: This function is async.

## Why this issue

Ranked by a transparent formula, score = impact × verifiability ÷ risk = 4.8 × 1.128 ÷ 1.167 = **4.6403**. Notes: lowest line coverage in scope 66%.

## The change

`bolna/agent_manager/task_manager.py`: +2 −1 lines (budget 80).

Made by [Tirion](https://tirioncode.com) (`claude-plan/claude-sonnet-5-6`) in an isolated worktree, session `sess_8f5eaa1d69e2f931`, attempt 1.

Tirion's own account (recorded, **not** used to decide):

> In TaskManager.__listen_synthesizer, the inner `except asyncio.CancelledError` handler now ends with `raise` instead of `break`, after the same logging and `_turn_audio_flushed.set()`. The outer `except asyncio.CancelledError` handler now also re-raises, so the cancellation is not swallowed one level up. The synthesizer cleanup in `finally` still runs, and process_task_cancellation, which cancels this task, already handles CancelledError.

## The agent team

- The agent team was not available: every model failed (groq:openai/gpt-oss-20b: resting after a rate limit; groq:openai/gpt-oss-120b: resting after a rate limit; groq:qwen/qwen3.8-27b: Error: Model provider groq:qwen/qwen3.8-27b failed: 429 {"error":{"message":"Rate limit reached for model `qwen/qwen3.8-27b` in organization `org_[hid. Tirion got the fixed plan.
- The Verifier (on claude-code:claude-sonnet-5-5) saw nothing to object to. That is a second opinion on the evidence, not proof that the fix is right.

The team prepares the work order and gives a second opinion. It can only make the verdict stricter; the checks below decide.

## Evidence

| Check | Result |
|---|---|
| Tests | 3417 run, 10 failing, all of them already failing before the change (10 known failures, from repeated baseline runs); **0 newly failing** |
| Diff bounds | inside the planned files and line budget |
| Targeted issue | `python:S7497` in `bolna/agent_manager/task_manager.py`: 10 before → **8 after** |
| New issues | **0** |
| How | the baseline (analysis [`7837f87f`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) and this change (analysis [`71fd3d2c`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) were analysed in the public project `CoffeeAurCode_bolna_oracle_verify` and their issues compared by rule and file |

## Acceptance criteria (fixed before the repair)

- ✅ SonarQube no longer reports issue AaKMwhZUuEQoGrBC4rLc (python:S7497) after the change
- ✅ the change introduces no new SonarQube issues
- ✅ every test that passed before the change still passes
- ✅ only these files change: bolna/agent_manager/task_manager.py
- ✅ at most 80 changed lines in total
- ✅ no existing test file is modified or deleted

**Decision:** accept: verified: SonarQube no longer reports the targeted issue, the change introduces no new issues, no test newly fails, and the diff stays within its bounds

<sub>Opened by O.R.A.C.L.E (Overnight Repository Analysis Correction Lifecycle Engine). The repair agent does not verify its own work: tests, the diff check and SonarQube do.</sub>