Automated repair of SonarQube issue [`AaKMwhc2uEQoGrBC4rMI`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhc2uEQoGrBC4rMI) by O.R.A.C.L.E, run `20261221-184612Z-leo9`.

> ✅ **Independently verified before this pull request was opened**: SonarQube no longer reports the issue, no new issues, no newly failing tests, and the diff stays within its planned bounds. The repair agent did not judge its own work. A person makes the merge decision.

## The issue

| | |
|---|---|
| Rule | `python:S7493`: Async functions should not contain synchronous file operations |
| Message | Use an asynchronous file API instead of synchronous open() in this async function. |
| Location | `bolna/helpers/tts_response_cache.py:186` |
| Impact | reliability · HIGH |
| Introduced | 2026-11-25T03:39:38+0000 (per SonarQube) |
| Baseline | `bce666d23561` "oracle-test: inject test bug 3 for O.R.A.C.L.E testing" · analysis `27471e9e-4e54-403d-8ad3-c964fad8850c` |

**Data path** (source → sink):

1. `bolna/helpers/tts_response_cache.py:180`: This function is async.

## Why this issue

Ranked by a transparent formula, score = impact × verifiability ÷ risk = 4.8 × 1.284 ÷ 1.167 = **5.2831**. Notes: lowest line coverage in scope 86%.

## The change

`bolna/helpers/tts_response_cache.py`: +4 −2 lines (budget 80).

Made by [Tirion](https://tirioncode.com) (`claude-plan/claude-sonnet-5-5`) in an isolated worktree, session `sess_18763380107978bd`, attempt 1.

Tirion's own account (recorded, **not** used to decide):

> Replaced synchronous open()/read() in async _read with aiofiles.open and awaited read; aiofiles is already in requirements.txt.

## Evidence

| Check | Result |
|---|---|
| Tests | 3417 run, 10 failing, all of them already failing before the change (10 known failures, from repeated baseline runs); **0 newly failing** |
| Diff bounds | inside the planned files and line budget |
| Targeted issue | `python:S7493` in `bolna/helpers/tts_response_cache.py`: 1 before → **0 after** |
| New issues | **0** |
| How | the baseline (analysis [`3749628e`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) and this change (analysis [`c7fbefaa`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) were analysed in the public project `CoffeeAurCode_bolna_oracle_verify` and their issues compared by rule and file |

## Acceptance criteria (fixed before the repair)

- ✅ SonarQube no longer reports issue AaKMwhc2uEQoGrBC4rMI (python:S7493) after the change
- ✅ the change introduces no new SonarQube issues
- ✅ every test that passed before the change still passes
- ✅ only these files change: bolna/helpers/tts_response_cache.py
- ✅ at most 80 changed lines in total
- ✅ no existing test file is modified or deleted

**Decision:** accept: verified: SonarQube no longer reports the targeted issue, the change introduces no new issues, no test newly fails, and the diff stays within its bounds

<sub>Opened by O.R.A.C.L.E (Overnight Repository Analysis Correction Lifecycle Engine). The repair agent does not verify its own work: tests, the diff check and SonarQube do.</sub>