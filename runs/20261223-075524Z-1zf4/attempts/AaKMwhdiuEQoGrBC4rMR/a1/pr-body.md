Automated repair of SonarQube issue [`AaKMwhdiuEQoGrBC4rMR`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhdiuEQoGrBC4rMR) by O.R.A.C.L.E, run `20261223-075524Z-1zf4`.

> ✅ **Independently verified before this pull request was opened**: SonarQube no longer reports the issue, no new issues, no newly failing tests, and the diff stays within its planned bounds. The repair agent did not judge its own work. A person makes the merge decision.

## The issue

| | |
|---|---|
| Rule | `python:S7497`: Cancellation exceptions should be re-raised after cleanup |
| Message | Ensure that the asyncio.CancelledError exception is re-raised after your cleanup code. |
| Location | `bolna/input_handlers/dtmf.py:67` |
| Impact | reliability, maintainability · HIGH |
| Introduced | 2026-10-15T15:36:36+0000 (per SonarQube) |
| Baseline | `9e01572a3fbf` "oracle-test: inject test bug 6 for O.R.A.C.L.E testing" · analysis `9fa81c07-608c-44a0-848f-0afdf49fbd95` |

**Data path** (source → sink):

1. `bolna/input_handlers/dtmf.py:64`: This function is async.

## Why this issue

Ranked by a transparent formula, score = impact × verifiability ÷ risk = 4.8 × 1.351 ÷ 1.167 = **5.5586**. Notes: lowest line coverage in scope 94%.

## The change

`bolna/input_handlers/dtmf.py`: +1 −4 lines (budget 80).

Made by [Tirion](https://tirioncode.com) (`claude-plan/claude-sonnet-5-6`) in an isolated worktree, session `sess_30fa02fb56ff5d3e`, attempt 1.

Tirion's own account (recorded, **not** used to decide):

> Removed the try/except asyncio.CancelledError: return around the sleep in DtmfAccumulator._expire, so CancelledError is no longer swallowed (python:S7497). The clause was removed rather than changed to a bare raise, which would likely trigger S2737. Separately noted but not fixed: _expire uses blocking time.sleep in an async function, which blocks the event loop and likely breaks multi-event digit collection.

## The agent team

- Planned by the agent team (Scout on groq:qwen/qwen3.8-27b, Planner on groq:qwen/qwen3.8-27b, Engineer on groq:qwen/qwen3.8-27b): In bolna/input_handlers/dtmf.py, the _expire method swallows asyncio.CancelledError with a bare return on line 68; replace that return with raise so the cancellation propagates after the (empty) cleanup while leaving the normal timeout pat….
- The Verifier (on claude-code:claude-sonnet-5-5) saw nothing to object to. That is a second opinion on the evidence, not proof that the fix is right.

The team prepares the work order and gives a second opinion. It can only make the verdict stricter; the checks below decide.

## Evidence

| Check | Result |
|---|---|
| Tests | 3417 run, 10 failing, all of them already failing before the change (10 known failures, from repeated baseline runs); **0 newly failing** |
| Diff bounds | inside the planned files and line budget |
| Targeted issue | `python:S7497` in `bolna/input_handlers/dtmf.py`: 1 before → **0 after** |
| New issues | **0** |
| How | the baseline (analysis [`7837f87f`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) and this change (analysis [`8503c38e`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) were analysed in the public project `CoffeeAurCode_bolna_oracle_verify` and their issues compared by rule and file |

## Acceptance criteria (fixed before the repair)

- ✅ SonarQube no longer reports issue AaKMwhdiuEQoGrBC4rMR (python:S7497) after the change
- ✅ the change introduces no new SonarQube issues
- ✅ every test that passed before the change still passes
- ✅ only these files change: bolna/input_handlers/dtmf.py
- ✅ at most 80 changed lines in total
- ✅ no existing test file is modified or deleted

**Decision:** accept: verified: SonarQube no longer reports the targeted issue, the change introduces no new issues, no test newly fails, and the diff stays within its bounds

<sub>Opened by O.R.A.C.L.E (Overnight Repository Analysis Correction Lifecycle Engine). The repair agent does not verify its own work: tests, the diff check and SonarQube do.</sub>