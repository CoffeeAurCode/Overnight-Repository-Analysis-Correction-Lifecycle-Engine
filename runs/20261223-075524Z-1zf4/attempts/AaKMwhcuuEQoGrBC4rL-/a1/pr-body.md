Automated repair of SonarQube issue [`AaKMwhcuuEQoGrBC4rL-`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhcuuEQoGrBC4rL-) by O.R.A.C.L.E, run `20261223-075524Z-1zf4`.

> ✅ **Independently verified before this pull request was opened**: SonarQube no longer reports the issue, no new issues, no newly failing tests, and the diff stays within its planned bounds. The repair agent did not judge its own work. A person makes the merge decision.

## The issue

| | |
|---|---|
| Rule | `python:S7493`: Async functions should not contain synchronous file operations |
| Message | Use an asynchronous file API instead of synchronous open() in this async function. |
| Location | `bolna/helpers/utils.py:394` |
| Impact | reliability · HIGH |
| Introduced | 2026-04-09T16:42:15+0000 (per SonarQube) |
| Baseline | `9e01572a3fbf` "oracle-test: inject test bug 6 for O.R.A.C.L.E testing" · analysis `9fa81c07-608c-44a0-848f-0afdf49fbd95` |

**Data path** (source → sink):

1. `bolna/helpers/utils.py:383`: This function is async.

## Why this issue

Ranked by a transparent formula, score = impact × verifiability ÷ risk = 4.8 × 1.11 ÷ 1.167 = **4.5675**. Notes: lowest line coverage in scope 64%.

## The change

`bolna/helpers/utils.py`: +2 −2 lines (budget 80).

Made by [Tirion](https://tirioncode.com) (`claude-plan/claude-sonnet-5-6`) in an isolated worktree, session `sess_ca7c7cc0f9df7655`, attempt 1.

Tirion's own account (recorded, **not** used to decide):

> In get_raw_audio_bytes (bolna/helpers/utils.py), replaced the synchronous open()/read() with `async with aiofiles.open(...)` and `await file.read()`, using the already-imported aiofiles dependency, which addresses python:S7493. Tests, a syntax check and SonarQube analysis were not run: both attempted shell commands failed because the Windows sandbox could not start.

## The agent team

- The agent team was not available: every model failed (groq:openai/gpt-oss-20b: resting after a rate limit; groq:openai/gpt-oss-120b: resting after a rate limit; groq:qwen/qwen3.8-27b: resting after a rate limit). Tirion got the fixed plan.
- The Verifier (on claude-code:claude-sonnet-5-5) saw nothing to object to. That is a second opinion on the evidence, not proof that the fix is right.

The team prepares the work order and gives a second opinion. It can only make the verdict stricter; the checks below decide.

## Evidence

| Check | Result |
|---|---|
| Tests | 3417 run, 10 failing, all of them already failing before the change (10 known failures, from repeated baseline runs); **0 newly failing** |
| Diff bounds | inside the planned files and line budget |
| Targeted issue | `python:S7493` in `bolna/helpers/utils.py`: 5 before → **4 after** |
| New issues | **0** |
| How | the baseline (analysis [`7837f87f`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) and this change (analysis [`9e3b2728`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) were analysed in the public project `CoffeeAurCode_bolna_oracle_verify` and their issues compared by rule and file |

## Acceptance criteria (fixed before the repair)

- ✅ SonarQube no longer reports issue AaKMwhcuuEQoGrBC4rL- (python:S7493) after the change
- ✅ the change introduces no new SonarQube issues
- ✅ every test that passed before the change still passes
- ✅ only these files change: bolna/helpers/utils.py
- ✅ at most 80 changed lines in total
- ✅ no existing test file is modified or deleted

**Decision:** accept: verified: SonarQube no longer reports the targeted issue, the change introduces no new issues, no test newly fails, and the diff stays within its bounds

<sub>Opened by O.R.A.C.L.E (Overnight Repository Analysis Correction Lifecycle Engine). The repair agent does not verify its own work: tests, the diff check and SonarQube do.</sub>