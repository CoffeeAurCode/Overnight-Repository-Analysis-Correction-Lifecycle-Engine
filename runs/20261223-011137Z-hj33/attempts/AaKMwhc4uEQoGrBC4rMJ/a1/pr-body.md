Automated repair of SonarQube issue [`AaKMwhc4uEQoGrBC4rMJ`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhc4uEQoGrBC4rMJ) by O.R.A.C.L.E, run `20261223-011137Z-hj33`.

> ✅ **Independently verified before this pull request was opened**: SonarQube no longer reports the issue, no new issues, no newly failing tests, and the diff stays within its planned bounds. The repair agent did not judge its own work. A person makes the merge decision.

## The issue

| | |
|---|---|
| Rule | `python:S5779`: Assertions should not be made within the try block of a try-except catching AssertionError |
| Message | Don't use assert inside a try-except that catches AssertionError. |
| Location | `bolna/helpers/rag_service_client.py:88` |
| Impact | reliability · HIGH |
| Introduced | 2025-10-03T03:20:24+0000 (per SonarQube) |
| Baseline | `9e01572a3fbf` "oracle-test: inject test bug 6 for O.R.A.C.L.E testing" · analysis `c34337bb-d395-4981-9b49-b738cfddd35c` |

**Data path** (source → sink):

1. `bolna/helpers/rag_service_client.py:94`: Exception is caught here.

## Why this issue

Ranked by a transparent formula, score = impact × verifiability ÷ risk = 4.8 × 1.097 ÷ 1.167 = **4.5116**. Notes: lowest line coverage in scope 62%.

## The change

`bolna/helpers/rag_service_client.py`: +5 −2 lines (budget 80).

Made by [Tirion](https://tirioncode.com) (`claude-plan/claude-sonnet-5-6`) in an isolated worktree, session `sess_68f7aea2c1c2fb02`, attempt 1.

Tirion's own account (recorded, **not** used to decide):

> In RAGServiceClient.health_check, removed the `assert session is not None` inside the try block, which the broad `except Exception` would have caught, and replaced it with an explicit `if session is None` guard before the try that logs and returns an error dict. This resolves python:S5779; the only behaviour difference is a descriptive error string in the unreachable-in-practice None case.

## The agent team

- Planned by the agent team (Scout on groq:qwen/qwen3.8-27b, Planner on groq:qwen/qwen3.8-27b, Engineer on groq:qwen/qwen3.8-27b): Move the `session is None` guard out of the try block and replace the `assert` with an explicit early-return error dict, so no AssertionError can be raised-and-swallowed by the broad except; all other behaviour stays identical.
- The Verifier (on claude-code:claude-sonnet-5-5) saw nothing to object to. That is a second opinion on the evidence, not proof that the fix is right.

The team prepares the work order and gives a second opinion. It can only make the verdict stricter; the checks below decide.

## Evidence

| Check | Result |
|---|---|
| Tests | 3417 run, 10 failing, all of them already failing before the change (10 known failures, from repeated baseline runs); **0 newly failing** |
| Diff bounds | inside the planned files and line budget |
| Targeted issue | `python:S5779` in `bolna/helpers/rag_service_client.py`: 3 before → **2 after** |
| New issues | **0** |
| How | the baseline (analysis [`e08c7b6f`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) and this change (analysis [`4799b118`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) were analysed in the public project `CoffeeAurCode_bolna_oracle_verify` and their issues compared by rule and file |

## Acceptance criteria (fixed before the repair)

- ✅ SonarQube no longer reports issue AaKMwhc4uEQoGrBC4rMJ (python:S5779) after the change
- ✅ the change introduces no new SonarQube issues
- ✅ every test that passed before the change still passes
- ✅ only these files change: bolna/helpers/rag_service_client.py
- ✅ at most 80 changed lines in total
- ✅ no existing test file is modified or deleted

**Decision:** accept: verified: SonarQube no longer reports the targeted issue, the change introduces no new issues, no test newly fails, and the diff stays within its bounds

<sub>Opened by O.R.A.C.L.E (Overnight Repository Analysis Correction Lifecycle Engine). The repair agent does not verify its own work: tests, the diff check and SonarQube do.</sub>