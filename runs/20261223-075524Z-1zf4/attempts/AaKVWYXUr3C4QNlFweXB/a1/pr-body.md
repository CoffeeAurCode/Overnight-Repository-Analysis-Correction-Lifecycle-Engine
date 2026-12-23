Automated repair of SonarQube issue [`AaKVWYXUr3C4QNlFweXB`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKVWYXUr3C4QNlFweXB) by O.R.A.C.L.E, run `20261223-075524Z-1zf4`.

> ✅ **Independently verified before this pull request was opened**: SonarQube no longer reports the issue, no new issues, no newly failing tests, and the diff stays within its planned bounds. The repair agent did not judge its own work. A person makes the merge decision.

## The issue

| | |
|---|---|
| Rule | `python:S7502`: Asyncio tasks should be saved to prevent premature garbage collection |
| Message | Save this task in a variable to prevent premature garbage collection. |
| Location | `bolna/agent_manager/voicemail_handler.py:93` |
| Impact | reliability · HIGH |
| Introduced | 2026-12-20T21:09:46+0000 (per SonarQube) |
| Baseline | `9e01572a3fbf` "oracle-test: inject test bug 6 for O.R.A.C.L.E testing" · analysis `9fa81c07-608c-44a0-848f-0afdf49fbd95` |

## Why this issue

Ranked by a transparent formula, score = impact × verifiability ÷ risk = 9.6 × 1.061 ÷ 1.167 = **8.7276**. Notes: new code: introduced 2026-12-20 21:09 UTC (impact ×2); lowest line coverage in scope 58%.

## The change

`bolna/agent_manager/voicemail_handler.py`: +4 −1 lines (budget 80).

Made by [Tirion](https://tirioncode.com) (`claude-plan/claude-sonnet-5-6`) in an isolated worktree, session `sess_cc01e4ef65ead29c`, attempt 1.

Tirion's own account (recorded, **not** used to decide):

> Added a `_background_tasks` set in VoicemailHandler.__init__; trigger_check now stores the created task in it and discards it through a done callback. This holds a strong reference until the task completes, which addresses python:S7502 without changing behaviour.

## The agent team

- Planned by the agent team (Scout on groq:openai/gpt-oss-20b, Planner on groq:openai/gpt-oss-120b, Engineer on groq:openai/gpt-oss-20b): Add a strong reference to the background task created in trigger_check by storing it in a private set on the instance and removing it once the task finishes; this prevents premature garbage collection while keeping behaviour unchanged.
- The Verifier (on claude-code:claude-sonnet-5-5) saw nothing to object to. That is a second opinion on the evidence, not proof that the fix is right.

The team prepares the work order and gives a second opinion. It can only make the verdict stricter; the checks below decide.

## Evidence

| Check | Result |
|---|---|
| Tests | 3417 run, 10 failing, all of them already failing before the change (10 known failures, from repeated baseline runs); **0 newly failing** |
| Diff bounds | inside the planned files and line budget |
| Targeted issue | `python:S7502` in `bolna/agent_manager/voicemail_handler.py`: 1 before → **0 after** |
| New issues | **0** |
| How | the baseline (analysis [`7837f87f`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) and this change (analysis [`507026cb`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) were analysed in the public project `CoffeeAurCode_bolna_oracle_verify` and their issues compared by rule and file |

## Acceptance criteria (fixed before the repair)

- ✅ SonarQube no longer reports issue AaKVWYXUr3C4QNlFweXB (python:S7502) after the change
- ✅ the change introduces no new SonarQube issues
- ✅ every test that passed before the change still passes
- ✅ only these files change: bolna/agent_manager/voicemail_handler.py
- ✅ at most 80 changed lines in total
- ✅ no existing test file is modified or deleted

**Decision:** accept: verified: SonarQube no longer reports the targeted issue, the change introduces no new issues, no test newly fails, and the diff stays within its bounds

<sub>Opened by O.R.A.C.L.E (Overnight Repository Analysis Correction Lifecycle Engine). The repair agent does not verify its own work: tests, the diff check and SonarQube do.</sub>