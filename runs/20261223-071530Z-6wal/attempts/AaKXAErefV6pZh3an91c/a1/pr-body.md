Automated repair of SonarQube issue [`AaKXAErefV6pZh3an91c`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKXAErefV6pZh3an91c) by O.R.A.C.L.E, run `20261223-071530Z-6wal`.

> ✅ **Independently verified before this pull request was opened**: SonarQube no longer reports the issue, no new issues, no newly failing tests, and the diff stays within its planned bounds. The repair agent did not judge its own work. A person makes the merge decision.

## The issue

| | |
|---|---|
| Rule | `python:S4830`: Server certificates should be verified during SSL/TLS connections |
| Message | Enable server certificate validation on this SSL/TLS connection. |
| Location | `bolna/helpers/ssl_context.py:15` |
| Impact | security · HIGH |
| Introduced | 2026-12-21T05:00:31+0000 (per SonarQube) |
| Baseline | `9e01572a3fbf` "oracle-test: inject test bug 6 for O.R.A.C.L.E testing" · analysis `49ab70de-5ac1-47a4-8ffd-465587292a8d` |

## Why this issue

Ranked by a transparent formula, score = impact × verifiability ÷ risk = 10.4 × 1.4 ÷ 1.167 = **12.48**. Notes: new code: introduced 2026-12-21 05:00 UTC (impact ×2); lowest line coverage in scope 100%.

## The change

`bolna/helpers/ssl_context.py`: +0 −2 lines (budget 80).

Made by [Tirion](https://tirioncode.com) (`claude-plan/claude-sonnet-5-6`) in an isolated worktree, session `sess_e016b162ee0effd1`, attempt 1.

Tirion's own account (recorded, **not** used to decide):

> Removed `context.check_hostname = False` and `context.verify_mode = ssl.CERT_NONE` from `_build_ssl_context` in bolna/helpers/ssl_context.py, so the context keeps create_default_context()'s secure defaults (CERT_REQUIRED and hostname checking) while still loading certifi's roots. This re-enables server certificate validation, which resolves python:S4830. Endpoints with invalid or untrusted certificates will now fail to connect.

## The agent team

- Planned by the agent team (Scout on groq:openai/gpt-oss-20b, Planner on groq:openai/gpt-oss-120b, Engineer on groq:openai/gpt-oss-20b): Replace the insecure SSL context configuration with secure defaults by setting hostname checking and certificate verification to required.
- The Verifier (on claude-code:claude-sonnet-5-5) saw nothing to object to. That is a second opinion on the evidence, not proof that the fix is right.

The team prepares the work order and gives a second opinion. It can only make the verdict stricter; the checks below decide.

## Evidence

| Check | Result |
|---|---|
| Tests | 3417 run, 9 failing, all of them already failing before the change (10 known failures, from repeated baseline runs); **0 newly failing** |
| Diff bounds | inside the planned files and line budget |
| Targeted issue | `python:S4830` in `bolna/helpers/ssl_context.py`: 1 before → **0 after** |
| New issues | **0** |
| Also fixed | 1 × `python:S5527` in `bolna/helpers/ssl_context.py` |
| How | the baseline (analysis [`a297ebbf`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) and this change (analysis [`a79c8e78`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) were analysed in the public project `CoffeeAurCode_bolna_oracle_verify` and their issues compared by rule and file |

## Acceptance criteria (fixed before the repair)

- ✅ SonarQube no longer reports issue AaKXAErefV6pZh3an91c (python:S4830) after the change
- ✅ the change introduces no new SonarQube issues
- ✅ every test that passed before the change still passes
- ✅ only these files change: bolna/helpers/ssl_context.py
- ✅ at most 80 changed lines in total
- ✅ no existing test file is modified or deleted

**Decision:** accept: verified: SonarQube no longer reports the targeted issue, the change introduces no new issues, no test newly fails, and the diff stays within its bounds

<sub>Opened by O.R.A.C.L.E (Overnight Repository Analysis Correction Lifecycle Engine). The repair agent does not verify its own work: tests, the diff check and SonarQube do.</sub>