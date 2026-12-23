Automated repair of SonarQube issue [`AaKMwhc_uEQoGrBC4rMN`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhc_uEQoGrBC4rMN) by O.R.A.C.L.E, run `20261223-075524Z-1zf4`.

> ✅ **Independently verified before this pull request was opened**: SonarQube no longer reports the issue, no new issues, no newly failing tests, and the diff stays within its planned bounds. The repair agent did not judge its own work. A person makes the merge decision.

## The issue

| | |
|---|---|
| Rule | `python:S7502`: Asyncio tasks should be saved to prevent premature garbage collection |
| Message | Save this task in a variable to prevent premature garbage collection. |
| Location | `bolna/llms/openai_llm.py:182` |
| Impact | reliability · HIGH |
| Introduced | 2026-09-03T14:20:06+0000 (per SonarQube) |
| Baseline | `9e01572a3fbf` "oracle-test: inject test bug 6 for O.R.A.C.L.E testing" · analysis `9fa81c07-608c-44a0-848f-0afdf49fbd95` |

## Why this issue

Ranked by a transparent formula, score = impact × verifiability ÷ risk = 4.8 × 1.178 ÷ 1.167 = **4.8476**. Notes: lowest line coverage in scope 72%.

## The change

`bolna/llms/openai_llm.py`: +6 −1 lines (budget 80).

Made by [Tirion](https://tirioncode.com) (`claude-plan/claude-sonnet-5-6`) in an isolated worktree, session `sess_df5a1dd935a75872`, attempt 1.

Tirion's own account (recorded, **not** used to decide):

> In OpenAIWSConnection.discard_socket, the task returned by asyncio.ensure_future(self._close_quietly(ws)) is now stored in a module-level set, _CLOSING_SOCKETS, and removed by a done callback. This keeps a strong reference until the close finishes, which resolves python:S7502 while leaving the close un-awaited. A module-level set is used instead of the work order's per-instance list because an instance list could be garbage-collected along with the connection object.

## The agent team

- Planned by the agent team (Scout on groq:openai/gpt-oss-120b, Planner on groq:qwen/qwen3.8-27b, Engineer on groq:qwen/qwen3.8-27b): Retain a strong reference to the fire-and-forget close task by appending it to a lazily-initialized per-instance list so the event loop cannot garbage-collect it before the coroutine finishes.
- The Verifier (on claude-code:claude-sonnet-5-5) saw nothing to object to. That is a second opinion on the evidence, not proof that the fix is right.

The team prepares the work order and gives a second opinion. It can only make the verdict stricter; the checks below decide.

## Evidence

| Check | Result |
|---|---|
| Tests | 3417 run, 10 failing, all of them already failing before the change (10 known failures, from repeated baseline runs); **0 newly failing** |
| Diff bounds | inside the planned files and line budget |
| Targeted issue | `python:S7502` in `bolna/llms/openai_llm.py`: 2 before → **1 after** |
| New issues | **0** |
| How | the baseline (analysis [`7837f87f`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) and this change (analysis [`1844ebe8`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) were analysed in the public project `CoffeeAurCode_bolna_oracle_verify` and their issues compared by rule and file |

## Acceptance criteria (fixed before the repair)

- ✅ SonarQube no longer reports issue AaKMwhc_uEQoGrBC4rMN (python:S7502) after the change
- ✅ the change introduces no new SonarQube issues
- ✅ every test that passed before the change still passes
- ✅ only these files change: bolna/llms/openai_llm.py
- ✅ at most 80 changed lines in total
- ✅ no existing test file is modified or deleted

**Decision:** accept: verified: SonarQube no longer reports the targeted issue, the change introduces no new issues, no test newly fails, and the diff stays within its bounds

<sub>Opened by O.R.A.C.L.E (Overnight Repository Analysis Correction Lifecycle Engine). The repair agent does not verify its own work: tests, the diff check and SonarQube do.</sub>