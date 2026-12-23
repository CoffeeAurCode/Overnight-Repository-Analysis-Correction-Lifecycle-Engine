Automated repair of SonarQube issue [`AaKa-YRudff_oJVn1pMe`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKa-YRudff_oJVn1pMe) by O.R.A.C.L.E, run `20261223-075524Z-1zf4`.

> ✅ **Independently verified before this pull request was opened**: SonarQube no longer reports the issue, no new issues, no newly failing tests, and the diff stays within its planned bounds. The repair agent did not judge its own work. A person makes the merge decision.

## The issue

| | |
|---|---|
| Rule | `python:S1764`: Identical expressions should not be used on both sides of a binary operator |
| Message | Correct one of the identical sub-expressions on both sides of operator ">". |
| Location | `bolna/agent_manager/interruption_manager.py:335` |
| Impact | reliability · MEDIUM |
| Introduced | 2026-12-21T23:17:53+0000 (per SonarQube) |
| Baseline | `9e01572a3fbf` "oracle-test: inject test bug 6 for O.R.A.C.L.E testing" · analysis `9fa81c07-608c-44a0-848f-0afdf49fbd95` |

**Data path** (source → sink):

1. `bolna/agent_manager/interruption_manager.py:335`

## Why this issue

Ranked by a transparent formula, score = impact × verifiability ÷ risk = 7.2 × 1.097 ÷ 1.067 = **7.4045**. Notes: new code: introduced 2026-12-21 23:17 UTC (impact ×2); lowest line coverage in scope 62%.

## The change

`bolna/agent_manager/interruption_manager.py`: +1 −1 lines (budget 80).

Made by [Tirion](https://tirioncode.com) (`claude-plan/claude-sonnet-5-6`) in an isolated worktree, session `sess_6d223a870cb2f466`, attempt 1.

Tirion's own account (recorded, **not** used to decide):

> Replaced the always-false `if duration_ms > duration_ms:` in _finalize_agent_speaking_session with `if duration_ms > self.longest_agent_monologue_ms:`, so the longest agent monologue is now tracked and the identical-operands violation (S1764) is removed. The attribute is initialised in __init__, so no getattr fallback is needed.

## The agent team

- Planned by the agent team (Scout on groq:openai/gpt-oss-20b, Planner on groq:openai/gpt-oss-120b, Engineer on groq:openai/gpt-oss-20b): Replace the tautological comparison with a comparison against the stored longest monologue duration.
- The Verifier (on claude-code:claude-sonnet-5-5) saw nothing to object to. That is a second opinion on the evidence, not proof that the fix is right.

The team prepares the work order and gives a second opinion. It can only make the verdict stricter; the checks below decide.

## Evidence

| Check | Result |
|---|---|
| Tests | 3417 run, 10 failing, all of them already failing before the change (10 known failures, from repeated baseline runs); **0 newly failing** |
| Diff bounds | inside the planned files and line budget |
| Targeted issue | `python:S1764` in `bolna/agent_manager/interruption_manager.py`: 1 before → **0 after** |
| New issues | **0** |
| How | the baseline (analysis [`7837f87f`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) and this change (analysis [`d68d695d`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) were analysed in the public project `CoffeeAurCode_bolna_oracle_verify` and their issues compared by rule and file |

## Acceptance criteria (fixed before the repair)

- ✅ SonarQube no longer reports issue AaKa-YRudff_oJVn1pMe (python:S1764) after the change
- ✅ the change introduces no new SonarQube issues
- ✅ every test that passed before the change still passes
- ✅ only these files change: bolna/agent_manager/interruption_manager.py
- ✅ at most 80 changed lines in total
- ✅ no existing test file is modified or deleted

**Decision:** accept: verified: SonarQube no longer reports the targeted issue, the change introduces no new issues, no test newly fails, and the diff stays within its bounds

<sub>Opened by O.R.A.C.L.E (Overnight Repository Analysis Correction Lifecycle Engine). The repair agent does not verify its own work: tests, the diff check and SonarQube do.</sub>