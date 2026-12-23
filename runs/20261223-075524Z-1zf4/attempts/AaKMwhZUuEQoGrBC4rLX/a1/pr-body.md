Automated repair of SonarQube issue [`AaKMwhZUuEQoGrBC4rLX`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhZUuEQoGrBC4rLX) by O.R.A.C.L.E, run `20261223-075524Z-1zf4`.

> ✅ **Independently verified before this pull request was opened**: SonarQube no longer reports the issue, no new issues, no newly failing tests, and the diff stays within its planned bounds. The repair agent did not judge its own work. A person makes the merge decision.

## The issue

| | |
|---|---|
| Rule | `python:S5632`: Raised Exceptions must derive from BaseException |
| Message | Change this code so that it raises an object deriving from BaseException. |
| Location | `bolna/agent_manager/task_manager.py:2623` |
| Impact | reliability · BLOCKER |
| Introduced | 2024-08-24T18:05:36+0000 (per SonarQube) |
| Baseline | `9e01572a3fbf` "oracle-test: inject test bug 6 for O.R.A.C.L.E testing" · analysis `9fa81c07-608c-44a0-848f-0afdf49fbd95` |

## Why this issue

Ranked by a transparent formula, score = impact × verifiability ÷ risk = 6 × 1.128 ÷ 1.167 = **5.8003**. Notes: lowest line coverage in scope 66%.

## The change

`bolna/agent_manager/task_manager.py`: +1 −1 lines (budget 80).

Made by [Tirion](https://tirioncode.com) (`claude-plan/claude-sonnet-5-6`) in an isolated worktree, session `sess_1c1899b68b3f6bbb`, attempt 1.

Tirion's own account (recorded, **not** used to decide):

> In TaskManager.__get_agent_object, replaced `raise f"..."` with `raise ValueError(f"...")`, keeping the message unchanged. A string does not derive from BaseException, so the old line would have raised a TypeError instead of the intended message; ValueError resolves python:S5632. One line changed.

## The agent team

- Planned by the agent team (Scout on groq:qwen/qwen3.8-27b, Planner on groq:qwen/qwen3.8-27b, Engineer on groq:qwen/qwen3.8-27b): Convert the invalid string-raise at line 2623 in __get_agent_object into a ValueError raise with the identical message, satisfying python:S5632 without touching any other logic.
- The Verifier (on claude-code:claude-sonnet-5-5) saw nothing to object to. That is a second opinion on the evidence, not proof that the fix is right.

The team prepares the work order and gives a second opinion. It can only make the verdict stricter; the checks below decide.

## Evidence

| Check | Result |
|---|---|
| Tests | 3417 run, 10 failing, all of them already failing before the change (10 known failures, from repeated baseline runs); **0 newly failing** |
| Diff bounds | inside the planned files and line budget |
| Targeted issue | `python:S5632` in `bolna/agent_manager/task_manager.py`: 1 before → **0 after** |
| New issues | **0** |
| How | the baseline (analysis [`7837f87f`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) and this change (analysis [`13075805`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) were analysed in the public project `CoffeeAurCode_bolna_oracle_verify` and their issues compared by rule and file |

## Acceptance criteria (fixed before the repair)

- ✅ SonarQube no longer reports issue AaKMwhZUuEQoGrBC4rLX (python:S5632) after the change
- ✅ the change introduces no new SonarQube issues
- ✅ every test that passed before the change still passes
- ✅ only these files change: bolna/agent_manager/task_manager.py
- ✅ at most 80 changed lines in total
- ✅ no existing test file is modified or deleted

**Decision:** accept: verified: SonarQube no longer reports the targeted issue, the change introduces no new issues, no test newly fails, and the diff stays within its bounds

<sub>Opened by O.R.A.C.L.E (Overnight Repository Analysis Correction Lifecycle Engine). The repair agent does not verify its own work: tests, the diff check and SonarQube do.</sub>