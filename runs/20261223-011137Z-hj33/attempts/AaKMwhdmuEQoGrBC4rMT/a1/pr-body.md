Automated repair of SonarQube issue [`AaKMwhdmuEQoGrBC4rMT`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhdmuEQoGrBC4rMT) by O.R.A.C.L.E, run `20261223-011137Z-hj33`.

> ✅ **Independently verified before this pull request was opened**: SonarQube no longer reports the issue, no new issues, no newly failing tests, and the diff stays within its planned bounds. The repair agent did not judge its own work. A person makes the merge decision.

## The issue

| | |
|---|---|
| Rule | `python:S7497`: Cancellation exceptions should be re-raised after cleanup |
| Message | Ensure that the asyncio.CancelledError exception is re-raised after your cleanup code. |
| Location | `bolna/output_handlers/telephony_providers/sip_trunk.py:177` |
| Impact | maintainability, reliability · HIGH |
| Introduced | 2026-03-22T14:58:15+0000 (per SonarQube) |
| Baseline | `9e01572a3fbf` "oracle-test: inject test bug 6 for O.R.A.C.L.E testing" · analysis `c34337bb-d395-4981-9b49-b738cfddd35c` |

**Data path** (source → sink):

1. `bolna/output_handlers/telephony_providers/sip_trunk.py:173`: This function is async.

## Why this issue

Ranked by a transparent formula, score = impact × verifiability ÷ risk = 4.8 × 1.18 ÷ 1.167 = **4.8535**. Notes: lowest line coverage in scope 72%.

## The change

`bolna/output_handlers/telephony_providers/sip_trunk.py`: +1 −4 lines (budget 80).

Made by [Tirion](https://tirioncode.com) (`claude-plan/claude-sonnet-5-6`) in an isolated worktree, session `sess_6099bd9c0ac67bbe`, attempt 1.

Tirion's own account (recorded, **not** used to decide):

> Removed the try/except around `await asyncio.sleep(delay)` in SipTrunkOutputHandler._settle_and_finish. The handler swallowed asyncio.CancelledError by returning; without it, cancellation propagates to the task as python:S7497 requires. A bare `except ...: raise` was avoided because it would be redundant.

## The agent team

- Planned by the agent team (Scout on groq:openai/gpt-oss-20b, Planner on groq:openai/gpt-oss-120b, Engineer on groq:openai/gpt-oss-20b): Replace the cancellation‑catching `return` with a `raise` so the exception propagates after any optional cleanup.
- The Verifier (on claude-code:claude-sonnet-5-5) saw nothing to object to. That is a second opinion on the evidence, not proof that the fix is right.

The team prepares the work order and gives a second opinion. It can only make the verdict stricter; the checks below decide.

## Evidence

| Check | Result |
|---|---|
| Tests | 3417 run, 10 failing, all of them already failing before the change (10 known failures, from repeated baseline runs); **0 newly failing** |
| Diff bounds | inside the planned files and line budget |
| Targeted issue | `python:S7497` in `bolna/output_handlers/telephony_providers/sip_trunk.py`: 1 before → **0 after** |
| New issues | **0** |
| How | the baseline (analysis [`e08c7b6f`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) and this change (analysis [`f0a14b36`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) were analysed in the public project `CoffeeAurCode_bolna_oracle_verify` and their issues compared by rule and file |

## Acceptance criteria (fixed before the repair)

- ✅ SonarQube no longer reports issue AaKMwhdmuEQoGrBC4rMT (python:S7497) after the change
- ✅ the change introduces no new SonarQube issues
- ✅ every test that passed before the change still passes
- ✅ only these files change: bolna/output_handlers/telephony_providers/sip_trunk.py
- ✅ at most 80 changed lines in total
- ✅ no existing test file is modified or deleted

**Decision:** accept: verified: SonarQube no longer reports the targeted issue, the change introduces no new issues, no test newly fails, and the diff stays within its bounds

<sub>Opened by O.R.A.C.L.E (Overnight Repository Analysis Correction Lifecycle Engine). The repair agent does not verify its own work: tests, the diff check and SonarQube do.</sub>