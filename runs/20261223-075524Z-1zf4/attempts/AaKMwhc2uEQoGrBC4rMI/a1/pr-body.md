Automated repair of SonarQube issue [`AaKMwhc2uEQoGrBC4rMI`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhc2uEQoGrBC4rMI) by O.R.A.C.L.E, run `20261223-075524Z-1zf4`.

> ✅ **Independently verified before this pull request was opened**: SonarQube no longer reports the issue, no new issues, no newly failing tests, and the diff stays within its planned bounds. The repair agent did not judge its own work. A person makes the merge decision.

## The issue

| | |
|---|---|
| Rule | `python:S7493`: Async functions should not contain synchronous file operations |
| Message | Use an asynchronous file API instead of synchronous open() in this async function. |
| Location | `bolna/helpers/tts_response_cache.py:186` |
| Impact | reliability · HIGH |
| Introduced | 2026-11-25T03:39:38+0000 (per SonarQube) |
| Baseline | `9e01572a3fbf` "oracle-test: inject test bug 6 for O.R.A.C.L.E testing" · analysis `9fa81c07-608c-44a0-848f-0afdf49fbd95` |

**Data path** (source → sink):

1. `bolna/helpers/tts_response_cache.py:180`: This function is async.

## Why this issue

Ranked by a transparent formula, score = impact × verifiability ÷ risk = 4.8 × 1.284 ÷ 1.167 = **5.2831**. Notes: lowest line coverage in scope 86%.

## The change

`bolna/helpers/tts_response_cache.py`: +4 −2 lines (budget 80).

Made by [Tirion](https://tirioncode.com) (`claude-plan/claude-sonnet-5-5`) in an isolated worktree, session `sess_1fe85c5e444551be`, attempt 1.

Tirion's own account (recorded, **not** used to decide):

> Replaced the blocking open()/read() in the async cache-read function with aiofiles.open() and await f.read(), and added the aiofiles import (already in requirements.txt). This removes the synchronous file operation from the async function flagged by python:S7493.

## The agent team

- The agent team was not available: every model failed (groq:openai/gpt-oss-20b: resting after a rate limit; groq:openai/gpt-oss-120b: resting after a rate limit; groq:qwen/qwen3.8-27b: Error: Model provider groq:qwen/qwen3.8-27b failed: 429 {"error":{"message":"Rate limit reached for model `qwen/qwen3.8-27b` in organization `org_[hid. Tirion got the fixed plan.
- The Verifier (on claude-code:claude-sonnet-5-5) saw nothing to object to. That is a second opinion on the evidence, not proof that the fix is right.

The team prepares the work order and gives a second opinion. It can only make the verdict stricter; the checks below decide.

## Evidence

| Check | Result |
|---|---|
| Tests | 3417 run, 10 failing, all of them already failing before the change (10 known failures, from repeated baseline runs); **0 newly failing** |
| Diff bounds | inside the planned files and line budget |
| Targeted issue | `python:S7493` in `bolna/helpers/tts_response_cache.py`: 1 before → **0 after** |
| New issues | **0** |
| How | the baseline (analysis [`7837f87f`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) and this change (analysis [`9c514a43`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) were analysed in the public project `CoffeeAurCode_bolna_oracle_verify` and their issues compared by rule and file |

## Acceptance criteria (fixed before the repair)

- ✅ SonarQube no longer reports issue AaKMwhc2uEQoGrBC4rMI (python:S7493) after the change
- ✅ the change introduces no new SonarQube issues
- ✅ every test that passed before the change still passes
- ✅ only these files change: bolna/helpers/tts_response_cache.py
- ✅ at most 80 changed lines in total
- ✅ no existing test file is modified or deleted

**Decision:** accept: verified: SonarQube no longer reports the targeted issue, the change introduces no new issues, no test newly fails, and the diff stays within its bounds

<sub>Opened by O.R.A.C.L.E (Overnight Repository Analysis Correction Lifecycle Engine). The repair agent does not verify its own work: tests, the diff check and SonarQube do.</sub>