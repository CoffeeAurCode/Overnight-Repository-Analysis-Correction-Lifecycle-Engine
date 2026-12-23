Automated repair of SonarQube issue [`AaKMwhcEuEQoGrBC4rL2`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhcEuEQoGrBC4rL2) by O.R.A.C.L.E, run `20261223-011137Z-hj33`.

> ✅ **Independently verified before this pull request was opened**: SonarQube no longer reports the issue, no new issues, no newly failing tests, and the diff stays within its planned bounds. The repair agent did not judge its own work. A person makes the merge decision.

## The issue

| | |
|---|---|
| Rule | `python:S7497`: Cancellation exceptions should be re-raised after cleanup |
| Message | Ensure that the asyncio.CancelledError exception is re-raised after your cleanup code. |
| Location | `bolna/synthesizer/soniox_synthesizer.py:295` |
| Impact | maintainability, reliability · HIGH |
| Introduced | 2026-09-22T13:10:11+0000 (per SonarQube) |
| Baseline | `9e01572a3fbf` "oracle-test: inject test bug 6 for O.R.A.C.L.E testing" · analysis `c34337bb-d395-4981-9b49-b738cfddd35c` |

**Data path** (source → sink):

1. `bolna/synthesizer/soniox_synthesizer.py:260`: This function is async.

## Why this issue

Ranked by a transparent formula, score = impact × verifiability ÷ risk = 4.8 × 1.147 ÷ 1.167 = **4.7199**. Notes: lowest line coverage in scope 68%.

## The change

`bolna/synthesizer/soniox_synthesizer.py`: +1 −0 lines (budget 80).

Made by [Tirion](https://tirioncode.com) (`claude-plan/claude-sonnet-5-6`) in an isolated worktree, session `sess_767e5e162028d324`, attempt 1.

Tirion's own account (recorded, **not** used to decide):

> Added `raise` after the log call in the `except asyncio.CancelledError` handler of SonioxSynthesizer.sender, so task cancellation propagates instead of being swallowed (python:S7497). The only awaiter found for this task, StreamSynthesizer.cleanup, already catches CancelledError; its handler now runs for in-flight sends and records cancelled_at_ms.

## The agent team

- Planned by the agent team (Scout on groq:openai/gpt-oss-20b, Planner on groq:openai/gpt-oss-120b, Engineer on groq:openai/gpt-oss-20b): Add a re‑raise after logging the CancelledError in the except block so the cancellation propagates correctly.
- The Verifier (on claude-code:claude-sonnet-5-5) saw nothing to object to. That is a second opinion on the evidence, not proof that the fix is right.

The team prepares the work order and gives a second opinion. It can only make the verdict stricter; the checks below decide.

## Evidence

| Check | Result |
|---|---|
| Tests | 3417 run, 10 failing, all of them already failing before the change (10 known failures, from repeated baseline runs); **0 newly failing** |
| Diff bounds | inside the planned files and line budget |
| Targeted issue | `python:S7497` in `bolna/synthesizer/soniox_synthesizer.py`: 1 before → **0 after** |
| New issues | **0** |
| How | the baseline (analysis [`e08c7b6f`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) and this change (analysis [`4ea98877`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) were analysed in the public project `CoffeeAurCode_bolna_oracle_verify` and their issues compared by rule and file |

## Acceptance criteria (fixed before the repair)

- ✅ SonarQube no longer reports issue AaKMwhcEuEQoGrBC4rL2 (python:S7497) after the change
- ✅ the change introduces no new SonarQube issues
- ✅ every test that passed before the change still passes
- ✅ only these files change: bolna/synthesizer/soniox_synthesizer.py
- ✅ at most 80 changed lines in total
- ✅ no existing test file is modified or deleted

**Decision:** accept: verified: SonarQube no longer reports the targeted issue, the change introduces no new issues, no test newly fails, and the diff stays within its bounds

<sub>Opened by O.R.A.C.L.E (Overnight Repository Analysis Correction Lifecycle Engine). The repair agent does not verify its own work: tests, the diff check and SonarQube do.</sub>