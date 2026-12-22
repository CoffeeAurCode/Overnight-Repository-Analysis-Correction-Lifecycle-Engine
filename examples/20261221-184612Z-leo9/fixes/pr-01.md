Automated repair of SonarQube issue [`AaKZ967Mk8lVutkkzJN7`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKZ967Mk8lVutkkzJN7) by O.R.A.C.L.E, run `20261221-184612Z-leo9`.

> ✅ **Independently verified before this pull request was opened**: SonarQube no longer reports the issue, no new issues, no newly failing tests, and the diff stays within its planned bounds. The repair agent did not judge its own work. A person makes the merge decision.

## The issue

| | |
|---|---|
| Rule | `python:S3984`: Exceptions should not be created without being raised |
| Message | Raise this exception or remove this useless statement. |
| Location | `bolna/helpers/function_calling_helpers.py:285` |
| Impact | reliability · MEDIUM |
| Introduced | 2026-12-21T18:43:44+0000 (per SonarQube) |
| Baseline | `e1f2a5739511` "oracle-test: inject test bug 1 for O.R.A.C.L.E testing" · analysis `a8215d49-2da2-4485-a665-dbea583c6e4c` |

## Why this issue

Ranked by a transparent formula, score = impact × verifiability ÷ risk = 7.2 × 1.225 ÷ 1.067 = **8.2717**. Notes: new code: introduced 2026-12-21 18:43 UTC (impact ×2); lowest line coverage in scope 78%.

## The change

`bolna/helpers/function_calling_helpers.py`: +1 −1 lines (budget 80).

Made by [Tirion](https://tirioncode.com) (`claude-plan/claude-sonnet-5-5`) in an isolated worktree, session `sess_8f276b54092c8a83`, attempt 1.

Tirion's own account (recorded, **not** used to decide):

> Changed the bare `SSRFError("Request URL has no host")` statement in check_outbound_url to `raise SSRFError(...)`, so a URL with no host is now rejected. This resolves python:S3984.

## Evidence

| Check | Result |
|---|---|
| Tests | 3417 run, 7 failing, all of them already failing before the change (10 known failures, from repeated baseline runs); **0 newly failing** |
| Diff bounds | inside the planned files and line budget |
| Targeted issue | `python:S3984` in `bolna/helpers/function_calling_helpers.py`: 1 before → **0 after** |
| New issues | **0** |
| How | the baseline (analysis [`fe5486fa`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) and this change (analysis [`0ec7a36e`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) were analysed in the public project `CoffeeAurCode_bolna_oracle_verify` and their issues compared by rule and file |

## Acceptance criteria (fixed before the repair)

- ✅ SonarQube no longer reports issue AaKZ967Mk8lVutkkzJN7 (python:S3984) after the change
- ✅ the change introduces no new SonarQube issues
- ✅ every test that passed before the change still passes
- ✅ only these files change: bolna/helpers/function_calling_helpers.py
- ✅ at most 80 changed lines in total
- ✅ no existing test file is modified or deleted

**Decision:** accept: verified: SonarQube no longer reports the targeted issue, the change introduces no new issues, no test newly fails, and the diff stays within its bounds

<sub>Opened by O.R.A.C.L.E (Overnight Repository Analysis Correction Lifecycle Engine). The repair agent does not verify its own work: tests, the diff check and SonarQube do.</sub>