Automated repair of SonarQube issue [`AaKMwhc0uEQoGrBC4rMH`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhc0uEQoGrBC4rMH) by O.R.A.C.L.E, run `20261221-184612Z-leo9`.

> ✅ **Independently verified before this pull request was opened**: SonarQube no longer reports the issue, no new issues, no newly failing tests, and the diff stays within its planned bounds. The repair agent did not judge its own work. A person makes the merge decision.

## The issue

| | |
|---|---|
| Rule | `python:S8508`: Mutable default values should not be used with "dict.fromkeys()" or "ContextVar()" |
| Message | Replace this mutable value with an immutable default to avoid shared state. |
| Location | `bolna/helpers/logger_config.py:7` |
| Impact | maintainability, reliability · BLOCKER |
| Introduced | 2024-12-16T05:52:35+0000 (per SonarQube) |
| Baseline | `e1f2a5739511` "oracle-test: inject test bug 1 for O.R.A.C.L.E testing" · analysis `a8215d49-2da2-4485-a665-dbea583c6e4c` |

## Why this issue

Ranked by a transparent formula, score = impact × verifiability ÷ risk = 6 × 1.185 ÷ 1.167 = **6.0924**. Notes: lowest line coverage in scope 73%.

## The change

`bolna/helpers/logger_config.py`: +3 −2 lines (budget 80).

Made by [Tirion](https://tirioncode.com) (`claude-plan/claude-sonnet-5-5`) in an isolated worktree, session `sess_4a162d07a402accd`, attempt 1.

Tirion's own account (recorded, **not** used to decide):

> Replaced the mutable ContextVar default {} with an immutable MappingProxyType({}) in bolna/helpers/logger_config.py, and made set_log_context copy via dict(ctx) so a plain dict is always stored. All readers only read the default, so behaviour is unchanged and no shared mutable state remains.

## Evidence

| Check | Result |
|---|---|
| Tests | 3417 run, 10 failing, all of them already failing before the change (10 known failures, from repeated baseline runs); **0 newly failing** |
| Diff bounds | inside the planned files and line budget |
| Targeted issue | `python:S8508` in `bolna/helpers/logger_config.py`: 1 before → **0 after** |
| New issues | **0** |
| How | the baseline (analysis [`fe5486fa`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) and this change (analysis [`2ab76bc4`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) were analysed in the public project `CoffeeAurCode_bolna_oracle_verify` and their issues compared by rule and file |

## Acceptance criteria (fixed before the repair)

- ✅ SonarQube no longer reports issue AaKMwhc0uEQoGrBC4rMH (python:S8508) after the change
- ✅ the change introduces no new SonarQube issues
- ✅ every test that passed before the change still passes
- ✅ only these files change: bolna/helpers/logger_config.py
- ✅ at most 80 changed lines in total
- ✅ no existing test file is modified or deleted

**Decision:** accept: verified: SonarQube no longer reports the targeted issue, the change introduces no new issues, no test newly fails, and the diff stays within its bounds

<sub>Opened by O.R.A.C.L.E (Overnight Repository Analysis Correction Lifecycle Engine). The repair agent does not verify its own work: tests, the diff check and SonarQube do.</sub>