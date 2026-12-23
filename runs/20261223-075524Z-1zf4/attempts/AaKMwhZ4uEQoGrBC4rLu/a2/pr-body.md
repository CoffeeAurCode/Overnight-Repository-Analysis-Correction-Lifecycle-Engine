Automated repair of SonarQube issue [`AaKMwhZ4uEQoGrBC4rLu`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZ4uEQoGrBC4rLu) by O.R.A.C.L.E, run `20261223-075524Z-1zf4`.

> ✅ **Independently verified before this pull request was opened**: SonarQube no longer reports the issue, no new issues, no newly failing tests, and the diff stays within its planned bounds. The repair agent did not judge its own work. A person makes the merge decision.

## The issue

| | |
|---|---|
| Rule | `python:S7497`: Cancellation exceptions should be re-raised after cleanup |
| Message | Ensure that the asyncio.CancelledError exception is re-raised after your cleanup code. |
| Location | `bolna/synthesizer/stream_synthesizer.py:446` |
| Impact | reliability, maintainability · HIGH |
| Introduced | 2026-03-28T14:19:21+0000 (per SonarQube) |
| Baseline | `9e01572a3fbf` "oracle-test: inject test bug 6 for O.R.A.C.L.E testing" · analysis `9fa81c07-608c-44a0-848f-0afdf49fbd95` |

**Data path** (source → sink):

1. `bolna/synthesizer/stream_synthesizer.py:438`: This function is async.

## Why this issue

Ranked by a transparent formula, score = impact × verifiability ÷ risk = 4.8 × 1.251 ÷ 1.167 = **5.1461**. Notes: lowest line coverage in scope 81%.

## The change

`bolna/synthesizer/stream_synthesizer.py`: +22 −18 lines (budget 80).

Made by [Tirion](https://tirioncode.com) (`claude-plan/claude-sonnet-5-5`) in an isolated worktree, session `sess_7929092fb01a937f`, attempt 2.

## The agent team

- The agent team was not available: every model failed (groq:openai/gpt-oss-120b: Error: Model provider groq:openai/gpt-oss-120b failed: 429 {"error":{"message":"Rate limit reached for model `openai/gpt-oss-120b` in organization `org_[hidden]` service tier `on_demand` on tokens per day (TPD): Limit 200000, Used 197892, Requested 3737.. Tirion got the fixed plan.
- The Verifier (on claude-code:claude-sonnet-5-5) saw nothing to object to. That is a second opinion on the evidence, not proof that the fix is right.

The team prepares the work order and gives a second opinion. It can only make the verdict stricter; the checks below decide.

## Evidence

| Check | Result |
|---|---|
| Tests | 3417 run, 9 failing, all of them already failing before the change (10 known failures, from repeated baseline runs); **0 newly failing** |
| Diff bounds | inside the planned files and line budget |
| Targeted issue | `python:S7497` in `bolna/synthesizer/stream_synthesizer.py`: 1 before → **0 after** |
| New issues | **0** |
| How | the baseline (analysis [`7837f87f`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) and this change (analysis [`5ba3f1d1`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) were analysed in the public project `CoffeeAurCode_bolna_oracle_verify` and their issues compared by rule and file |

## Acceptance criteria (fixed before the repair)

- ✅ SonarQube no longer reports issue AaKMwhZ4uEQoGrBC4rLu (python:S7497) after the change
- ✅ the change introduces no new SonarQube issues
- ✅ every test that passed before the change still passes
- ✅ only these files change: bolna/synthesizer/stream_synthesizer.py
- ✅ at most 80 changed lines in total
- ✅ no existing test file is modified or deleted

**Decision:** accept: verified: SonarQube no longer reports the targeted issue, the change introduces no new issues, no test newly fails, and the diff stays within its bounds; Tirion stopped early (permission_denied: non-interactive prompt requested permission; this permission needs an explicit non-interactive choice; --prompt-permission-mode allow-and-record allows this request once and records it, --prompt-permission-mode auto-approve-ask allows each request once without saving rules, and a matching Permission), but its change passed every independent check

<sub>Opened by O.R.A.C.L.E (Overnight Repository Analysis Correction Lifecycle Engine). The repair agent does not verify its own work: tests, the diff check and SonarQube do.</sub>