Automated repair of SonarQube issue [`AaKMwhc4uEQoGrBC4rMK`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhc4uEQoGrBC4rMK) by O.R.A.C.L.E, run `20261223-011137Z-hj33`.

> ✅ **Independently verified before this pull request was opened**: SonarQube no longer reports the issue, no new issues, no newly failing tests, and the diff stays within its planned bounds. The repair agent did not judge its own work. A person makes the merge decision.

## The issue

| | |
|---|---|
| Rule | `python:S5779`: Assertions should not be made within the try block of a try-except catching AssertionError |
| Message | Don't use assert inside a try-except that catches AssertionError. |
| Location | `bolna/helpers/rag_service_client.py:112` |
| Impact | reliability · HIGH |
| Introduced | 2025-10-03T03:20:24+0000 (per SonarQube) |
| Baseline | `9e01572a3fbf` "oracle-test: inject test bug 6 for O.R.A.C.L.E testing" · analysis `c34337bb-d395-4981-9b49-b738cfddd35c` |

**Data path** (source → sink):

1. `bolna/helpers/rag_service_client.py:115`: Exception is caught here.

## Why this issue

Ranked by a transparent formula, score = impact × verifiability ÷ risk = 4.8 × 1.097 ÷ 1.167 = **4.5116**. Notes: lowest line coverage in scope 62%.

## The change

`bolna/helpers/rag_service_client.py`: +2 −2 lines (budget 80).

Made by [Tirion](https://tirioncode.com) (`claude-plan/claude-sonnet-5-6`) in an isolated worktree, session `sess_de1900afeebd0ab9`, attempt 1.

Tirion's own account (recorded, **not** used to decide):

> In check_collection_health, moved `session = self.session` and `assert session is not None` out of (above) the try block, so no assertion is made inside a try whose `except Exception` would catch AssertionError. The assert is kept for Optional type narrowing; request and error handling are unchanged.

## The agent team

- Planned by the agent team (Scout on groq:qwen/qwen3.8-27b, Planner on groq:qwen/qwen3.8-27b, Engineer on groq:qwen/qwen3.8-27b): Remove the S5779 violation by deleting the inside-try `assert session is not None` and checking the session state explicitly without an assert, so a failed check still fails loudly (propagates or is handled intentionally) rather than being….
- The Verifier was not available: every model failed (claude-code:claude-sonnet-5-5: ClaudeError: claude's answer has no usable verdict; groq:openai/gpt-oss-120b: resting after a rate limit; groq:openai/gpt-oss-20b: resting after a rate limit).

The team prepares the work order and gives a second opinion. It can only make the verdict stricter; the checks below decide.

## Evidence

| Check | Result |
|---|---|
| Tests | 3417 run, 10 failing, all of them already failing before the change (10 known failures, from repeated baseline runs); **0 newly failing** |
| Diff bounds | inside the planned files and line budget |
| Targeted issue | `python:S5779` in `bolna/helpers/rag_service_client.py`: 3 before → **2 after** |
| New issues | **0** |
| How | the baseline (analysis [`e08c7b6f`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) and this change (analysis [`c46b0008`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) were analysed in the public project `CoffeeAurCode_bolna_oracle_verify` and their issues compared by rule and file |

## Acceptance criteria (fixed before the repair)

- ✅ SonarQube no longer reports issue AaKMwhc4uEQoGrBC4rMK (python:S5779) after the change
- ✅ the change introduces no new SonarQube issues
- ✅ every test that passed before the change still passes
- ✅ only these files change: bolna/helpers/rag_service_client.py
- ✅ at most 80 changed lines in total
- ✅ no existing test file is modified or deleted

**Decision:** accept: verified: SonarQube no longer reports the targeted issue, the change introduces no new issues, no test newly fails, and the diff stays within its bounds

<sub>Opened by O.R.A.C.L.E (Overnight Repository Analysis Correction Lifecycle Engine). The repair agent does not verify its own work: tests, the diff check and SonarQube do.</sub>