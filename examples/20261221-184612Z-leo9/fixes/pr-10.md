Automated repair of SonarQube issue [`AaKXAErefV6pZh3an91d`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKXAErefV6pZh3an91d) by O.R.A.C.L.E, run `20261221-184612Z-leo9`.

> ✅ **Independently verified before this pull request was opened**: SonarQube no longer reports the issue, no new issues, no newly failing tests, and the diff stays within its planned bounds. The repair agent did not judge its own work. A person makes the merge decision.

## The issue

| | |
|---|---|
| Rule | `python:S5527`: Server hostnames should be verified during SSL/TLS connections |
| Message | Enable server hostname verification on this SSL/TLS connection. |
| Location | `bolna/helpers/ssl_context.py:12` |
| Impact | security · HIGH |
| Introduced | 2026-11-19T10:21:09+0000 (per SonarQube) |
| Baseline | `abd312e6f239` "oracle-test: inject test bug 2 for O.R.A.C.L.E testing" · analysis `840fda5c-688e-4d35-a048-123232b4cf3c` |

## Why this issue

Ranked by a transparent formula, score = impact × verifiability ÷ risk = 5.2 × 1.4 ÷ 1.167 = **6.24**. Notes: lowest line coverage in scope 100%.

## The change

`bolna/helpers/ssl_context.py`: +0 −2 lines (budget 80).

Made by [Tirion](https://tirioncode.com) (`claude-plan/claude-sonnet-5-6`) in an isolated worktree, session `sess_49043bc3cb5d2c0c`, attempt 1.

Tirion's own account (recorded, **not** used to decide):

> Removed `context.check_hostname = False` and `context.verify_mode = ssl.CERT_NONE` from `_build_ssl_context`, so the context from `ssl.create_default_context()` keeps hostname and certificate verification enabled (system roots plus certifi), which resolves python:S5527. Endpoints with invalid certificates will now be rejected.

## Evidence

| Check | Result |
|---|---|
| Tests | 3417 run, 8 failing, all of them already failing before the change (10 known failures, from repeated baseline runs); **0 newly failing** |
| Diff bounds | inside the planned files and line budget |
| Targeted issue | `python:S5527` in `bolna/helpers/ssl_context.py`: 1 before → **0 after** |
| New issues | **0** |
| Also fixed | 1 × `python:S4830` in `bolna/helpers/ssl_context.py` |
| How | the baseline (analysis [`17c65ccb`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) and this change (analysis [`52c193ab`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) were analysed in the public project `CoffeeAurCode_bolna_oracle_verify` and their issues compared by rule and file |

## Acceptance criteria (fixed before the repair)

- ✅ SonarQube no longer reports issue AaKXAErefV6pZh3an91d (python:S5527) after the change
- ✅ the change introduces no new SonarQube issues
- ✅ every test that passed before the change still passes
- ✅ only these files change: bolna/helpers/ssl_context.py
- ✅ at most 80 changed lines in total
- ✅ no existing test file is modified or deleted

**Decision:** accept: verified: SonarQube no longer reports the targeted issue, the change introduces no new issues, no test newly fails, and the diff stays within its bounds

<sub>Opened by O.R.A.C.L.E (Overnight Repository Analysis Correction Lifecycle Engine). The repair agent does not verify its own work: tests, the diff check and SonarQube do.</sub>