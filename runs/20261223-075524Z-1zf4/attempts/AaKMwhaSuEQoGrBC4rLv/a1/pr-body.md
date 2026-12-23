Automated repair of SonarQube issue [`AaKMwhaSuEQoGrBC4rLv`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhaSuEQoGrBC4rLv) by O.R.A.C.L.E, run `20261223-075524Z-1zf4`.

> ✅ **Independently verified before this pull request was opened**: SonarQube no longer reports the issue, no new issues, no newly failing tests, and the diff stays within its planned bounds. The repair agent did not judge its own work. A person makes the merge decision.

## The issue

| | |
|---|---|
| Rule | `python:S7497`: Cancellation exceptions should be re-raised after cleanup |
| Message | Ensure that the asyncio.CancelledError exception is re-raised after your cleanup code. |
| Location | `bolna/synthesizer/kalpa_synthesizer.py:695` |
| Impact | reliability, maintainability · HIGH |
| Introduced | 2026-08-27T12:22:47+0000 (per SonarQube) |
| Baseline | `9e01572a3fbf` "oracle-test: inject test bug 6 for O.R.A.C.L.E testing" · analysis `9fa81c07-608c-44a0-848f-0afdf49fbd95` |

**Data path** (source → sink):

1. `bolna/synthesizer/kalpa_synthesizer.py:661`: This function is async.

## Why this issue

Ranked by a transparent formula, score = impact × verifiability ÷ risk = 4.8 × 1.331 ÷ 1.167 = **5.4766**. Notes: lowest line coverage in scope 91%.

## The change

`bolna/synthesizer/kalpa_synthesizer.py`: +1 −0 lines (budget 80).

Made by [Tirion](https://tirioncode.com) (`claude-plan/claude-sonnet-5-6`) in an isolated worktree, session `sess_b32fd06c43d54f23`, attempt 1.

Tirion's own account (recorded, **not** used to decide):

> Added a bare `raise` after the existing log call in the `except asyncio.CancelledError` handler of KalpaSynthesizer.sender, so task cancellation is re-raised instead of swallowed, which resolves python:S7497. As a result, StreamSynthesizer.cleanup's existing CancelledError branch now runs when it cancels a running Kalpa sender.

## The agent team

- Planned by the agent team (Scout on groq:openai/gpt-oss-120b, Planner on groq:openai/gpt-oss-120b, Engineer on groq:qwen/qwen3.8-27b): Add a `raise` statement immediately after the existing logger.info call in the `except asyncio.CancelledError` handler so the cancellation propagates after cleanup.
- The Verifier (on claude-code:claude-sonnet-5-5) saw nothing to object to. That is a second opinion on the evidence, not proof that the fix is right.

The team prepares the work order and gives a second opinion. It can only make the verdict stricter; the checks below decide.

## Evidence

| Check | Result |
|---|---|
| Tests | 3417 run, 10 failing, all of them already failing before the change (10 known failures, from repeated baseline runs); **0 newly failing** |
| Diff bounds | inside the planned files and line budget |
| Targeted issue | `python:S7497` in `bolna/synthesizer/kalpa_synthesizer.py`: 1 before → **0 after** |
| New issues | **0** |
| How | the baseline (analysis [`7837f87f`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) and this change (analysis [`08f4ee4b`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) were analysed in the public project `CoffeeAurCode_bolna_oracle_verify` and their issues compared by rule and file |

## Acceptance criteria (fixed before the repair)

- ✅ SonarQube no longer reports issue AaKMwhaSuEQoGrBC4rLv (python:S7497) after the change
- ✅ the change introduces no new SonarQube issues
- ✅ every test that passed before the change still passes
- ✅ only these files change: bolna/synthesizer/kalpa_synthesizer.py
- ✅ at most 80 changed lines in total
- ✅ no existing test file is modified or deleted

**Decision:** accept: verified: SonarQube no longer reports the targeted issue, the change introduces no new issues, no test newly fails, and the diff stays within its bounds

<sub>Opened by O.R.A.C.L.E (Overnight Repository Analysis Correction Lifecycle Engine). The repair agent does not verify its own work: tests, the diff check and SonarQube do.</sub>