Automated repair of SonarQube issue [`AaKMwhcnuEQoGrBC4rL6`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhcnuEQoGrBC4rL6) by O.R.A.C.L.E, run `20261223-075524Z-1zf4`.

> ✅ **Independently verified before this pull request was opened**: SonarQube no longer reports the issue, no new issues, no newly failing tests, and the diff stays within its planned bounds. The repair agent did not judge its own work. A person makes the merge decision.

## The issue

| | |
|---|---|
| Rule | `python:S7502`: Asyncio tasks should be saved to prevent premature garbage collection |
| Message | Save this task in a variable to prevent premature garbage collection. |
| Location | `bolna/agent_types/graph_agent.py:396` |
| Impact | reliability · HIGH |
| Introduced | 2026-09-17T16:44:55+0000 (per SonarQube) |
| Baseline | `9e01572a3fbf` "oracle-test: inject test bug 6 for O.R.A.C.L.E testing" · analysis `9fa81c07-608c-44a0-848f-0afdf49fbd95` |

## Why this issue

Ranked by a transparent formula, score = impact × verifiability ÷ risk = 4.8 × 1.267 ÷ 1.167 = **5.213**. Notes: lowest line coverage in scope 83%.

## The change

`bolna/agent_types/graph_agent.py`: +6 −1 lines (budget 80).

Made by [Tirion](https://tirioncode.com) (`claude-plan/claude-sonnet-5-6`) in an isolated worktree, session `sess_3ef8a7a36d296573`, attempt 1.

Tirion's own account (recorded, **not** used to decide):

> In _close_conversation_llm, the task created for an async close() is now stored in a module-level set (_background_close_tasks) and discarded by a done-callback when it completes. This keeps a strong reference while it is pending, which resolves python:S7502. The synchronous path and error handling are unchanged.

## The agent team

- Planned by the agent team (Scout on groq:qwen/qwen3.8-27b, Planner on groq:qwen/qwen3.8-27b, Engineer on groq:qwen/qwen3.8-27b): Store the close() background task in a module-level set with a done-callback that discards it, so the task keeps a strong reference and cannot be garbage-collected before completion, matching the sibling close_conversation_llm_overrides se….
- The Verifier (on claude-code:claude-sonnet-5-5) saw nothing to object to. That is a second opinion on the evidence, not proof that the fix is right.

The team prepares the work order and gives a second opinion. It can only make the verdict stricter; the checks below decide.

## Evidence

| Check | Result |
|---|---|
| Tests | 3417 run, 9 failing, all of them already failing before the change (10 known failures, from repeated baseline runs); **0 newly failing** |
| Diff bounds | inside the planned files and line budget |
| Targeted issue | `python:S7502` in `bolna/agent_types/graph_agent.py`: 1 before → **0 after** |
| New issues | **0** |
| How | the baseline (analysis [`7837f87f`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) and this change (analysis [`84905c49`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) were analysed in the public project `CoffeeAurCode_bolna_oracle_verify` and their issues compared by rule and file |

## Acceptance criteria (fixed before the repair)

- ✅ SonarQube no longer reports issue AaKMwhcnuEQoGrBC4rL6 (python:S7502) after the change
- ✅ the change introduces no new SonarQube issues
- ✅ every test that passed before the change still passes
- ✅ only these files change: bolna/agent_types/graph_agent.py
- ✅ at most 80 changed lines in total
- ✅ no existing test file is modified or deleted

**Decision:** accept: verified: SonarQube no longer reports the targeted issue, the change introduces no new issues, no test newly fails, and the diff stays within its bounds

<sub>Opened by O.R.A.C.L.E (Overnight Repository Analysis Correction Lifecycle Engine). The repair agent does not verify its own work: tests, the diff check and SonarQube do.</sub>