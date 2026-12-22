Automated repair of SonarQube issue [`AaKVWYXUr3C4QNlFweXB`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKVWYXUr3C4QNlFweXB) by O.R.A.C.L.E, run `20261221-184612Z-leo9`.

> ✅ **Independently verified before this pull request was opened**: SonarQube no longer reports the issue, no new issues, no newly failing tests, and the diff stays within its planned bounds. The repair agent did not judge its own work. A person makes the merge decision.

## The issue

| | |
|---|---|
| Rule | `python:S7502`: Asyncio tasks should be saved to prevent premature garbage collection |
| Message | Save this task in a variable to prevent premature garbage collection. |
| Location | `bolna/agent_manager/voicemail_handler.py:93` |
| Impact | reliability · HIGH |
| Introduced | 2026-12-20T21:09:46+0000 (per SonarQube) |
| Baseline | `bce666d23561` "oracle-test: inject test bug 3 for O.R.A.C.L.E testing" · analysis `27471e9e-4e54-403d-8ad3-c964fad8850c` |

## Why this issue

Ranked by a transparent formula, score = impact × verifiability ÷ risk = 9.6 × 1.061 ÷ 1.167 = **8.7276**. Notes: new code: introduced 2026-12-20 21:09 UTC (impact ×2); lowest line coverage in scope 58%.

## The change

`bolna/agent_manager/voicemail_handler.py`: +4 −1 lines (budget 80).

Made by [Tirion](https://tirioncode.com) (`claude-plan/claude-sonnet-5-6`) in an isolated worktree, session `sess_4db786e5746c6e0a`, attempt 1.

Tirion's own account (recorded, **not** used to decide):

> In VoicemailHandler.trigger_check, the task returned by asyncio.create_task is now stored in a new self._background_tasks set, with a done callback that discards it, so a strong reference exists until it completes (resolves python:S7502). The existing, never-assigned self.check_task was deliberately not used because assigning it would activate the in-progress guard and cancellation on barge-in and teardown, changing behaviour.

## Evidence

| Check | Result |
|---|---|
| Tests | 3417 run, 10 failing, all of them already failing before the change (10 known failures, from repeated baseline runs); **0 newly failing** |
| Diff bounds | inside the planned files and line budget |
| Targeted issue | `python:S7502` in `bolna/agent_manager/voicemail_handler.py`: 1 before → **0 after** |
| New issues | **0** |
| How | the baseline (analysis [`3749628e`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) and this change (analysis [`03c982cf`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) were analysed in the public project `CoffeeAurCode_bolna_oracle_verify` and their issues compared by rule and file |

## Acceptance criteria (fixed before the repair)

- ✅ SonarQube no longer reports issue AaKVWYXUr3C4QNlFweXB (python:S7502) after the change
- ✅ the change introduces no new SonarQube issues
- ✅ every test that passed before the change still passes
- ✅ only these files change: bolna/agent_manager/voicemail_handler.py
- ✅ at most 80 changed lines in total
- ✅ no existing test file is modified or deleted

**Decision:** accept: verified: SonarQube no longer reports the targeted issue, the change introduces no new issues, no test newly fails, and the diff stays within its bounds

<sub>Opened by O.R.A.C.L.E (Overnight Repository Analysis Correction Lifecycle Engine). The repair agent does not verify its own work: tests, the diff check and SonarQube do.</sub>