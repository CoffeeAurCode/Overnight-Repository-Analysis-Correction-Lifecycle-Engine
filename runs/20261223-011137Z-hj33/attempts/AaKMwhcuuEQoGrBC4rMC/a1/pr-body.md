Automated repair of SonarQube issue [`AaKMwhcuuEQoGrBC4rMC`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhcuuEQoGrBC4rMC) by O.R.A.C.L.E, run `20261223-011137Z-hj33`.

> ✅ **Independently verified before this pull request was opened**: SonarQube no longer reports the issue, no new issues, no newly failing tests, and the diff stays within its planned bounds. The repair agent did not judge its own work. A person makes the merge decision.

## The issue

| | |
|---|---|
| Rule | `python:S7497`: Cancellation exceptions should be re-raised after cleanup |
| Message | Ensure that the asyncio.CancelledError exception is re-raised after your cleanup code. |
| Location | `bolna/helpers/utils.py:1261` |
| Impact | maintainability, reliability · HIGH |
| Introduced | 2024-10-12T08:47:40+0000 (per SonarQube) |
| Baseline | `9e01572a3fbf` "oracle-test: inject test bug 6 for O.R.A.C.L.E testing" · analysis `c34337bb-d395-4981-9b49-b738cfddd35c` |

**Data path** (source → sink):

1. `bolna/helpers/utils.py:1256`: This function is async.

## Why this issue

Ranked by a transparent formula, score = impact × verifiability ÷ risk = 4.8 × 1.11 ÷ 1.167 = **4.5675**. Notes: lowest line coverage in scope 64%.

## The change

`bolna/helpers/utils.py`: +6 −3 lines (budget 80).

Made by [Tirion](https://tirioncode.com) (`claude-plan/claude-sonnet-5-5`) in an isolated worktree, session `sess_e0f522d7385dfee3`, attempt 1.

## The agent team

- Planned by the agent team (Scout on groq:openai/gpt-oss-20b, Planner on groq:qwen/qwen3.8-27b, Engineer on groq:qwen/qwen3.8-27b): Re-raise the swallowed asyncio.CancelledError in process_task_cancellation so the cancellation signal propagates after cleanup logging, per S7497.
- The Verifier was not available: every model failed (claude-code:claude-sonnet-5-5: ClaudeError: claude's answer has no usable verdict; groq:openai/gpt-oss-120b: resting after a rate limit; groq:openai/gpt-oss-20b: resting after a rate limit).

The team prepares the work order and gives a second opinion. It can only make the verdict stricter; the checks below decide.

## Evidence

| Check | Result |
|---|---|
| Tests | 3417 run, 10 failing, all of them already failing before the change (10 known failures, from repeated baseline runs); **0 newly failing** |
| Diff bounds | inside the planned files and line budget |
| Targeted issue | `python:S7497` in `bolna/helpers/utils.py`: 1 before → **0 after** |
| New issues | **0** |
| How | the baseline (analysis [`e08c7b6f`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) and this change (analysis [`47cf7e4e`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) were analysed in the public project `CoffeeAurCode_bolna_oracle_verify` and their issues compared by rule and file |

## Acceptance criteria (fixed before the repair)

- ✅ SonarQube no longer reports issue AaKMwhcuuEQoGrBC4rMC (python:S7497) after the change
- ✅ the change introduces no new SonarQube issues
- ✅ every test that passed before the change still passes
- ✅ only these files change: bolna/helpers/utils.py
- ✅ at most 80 changed lines in total
- ✅ no existing test file is modified or deleted

**Decision:** accept: verified: SonarQube no longer reports the targeted issue, the change introduces no new issues, no test newly fails, and the diff stays within its bounds; Tirion stopped early (permission_denied: non-interactive prompt requested permission; this permission needs an explicit non-interactive choice; --prompt-permission-mode allow-and-record allows this request once and records it, --prompt-permission-mode auto-approve-ask allows each request once without saving rules, and a matching Permission), but its change passed every independent check

<sub>Opened by O.R.A.C.L.E (Overnight Repository Analysis Correction Lifecycle Engine). The repair agent does not verify its own work: tests, the diff check and SonarQube do.</sub>