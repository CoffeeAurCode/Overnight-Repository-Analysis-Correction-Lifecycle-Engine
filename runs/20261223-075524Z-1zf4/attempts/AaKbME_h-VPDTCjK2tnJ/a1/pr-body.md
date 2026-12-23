Automated repair of SonarQube issue [`AaKbME_h-VPDTCjK2tnJ`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKbME_h-VPDTCjK2tnJ) by O.R.A.C.L.E, run `20261223-075524Z-1zf4`.

> ✅ **Independently verified before this pull request was opened**: SonarQube no longer reports the issue, no new issues, no newly failing tests, and the diff stays within its planned bounds. The repair agent did not judge its own work. A person makes the merge decision.

## The issue

| | |
|---|---|
| Rule | `python:S2757`: Non-existent operators like "=+" should not be used |
| Message | Was += meant instead? |
| Location | `bolna/helpers/tts_audio_monitor.py:51` |
| Impact | reliability · MEDIUM |
| Introduced | 2026-12-22T00:30:45+0000 (per SonarQube) |
| Baseline | `9e01572a3fbf` "oracle-test: inject test bug 6 for O.R.A.C.L.E testing" · analysis `9fa81c07-608c-44a0-848f-0afdf49fbd95` |

## Why this issue

Ranked by a transparent formula, score = impact × verifiability ÷ risk = 7.2 × 1.4 ÷ 1.067 = **9.45**. Notes: new code: introduced 2026-12-22 00:30 UTC (impact ×2); lowest line coverage in scope 100%.

## The change

`bolna/helpers/tts_audio_monitor.py`: +1 −1 lines (budget 80).

Made by [Tirion](https://tirioncode.com) (`claude-plan/claude-sonnet-5-6`) in an isolated worktree, session `sess_977417698119f673`, attempt 1.

Tirion's own account (recorded, **not** used to decide):

> Replaced `reply.unanalyzed_chunks =+ 1` with `reply.unanalyzed_chunks += 1` in TtsAudioMonitor.observe (line 51). The old expression assigned +1 each time, so the count of unanalyzable chunks never went above 1; it now increments, which resolves python:S2757.

## The agent team

- Planned by the agent team (Scout on groq:openai/gpt-oss-20b, Planner on groq:openai/gpt-oss-120b, Engineer on groq:openai/gpt-oss-20b): Replace the incorrect '=+' operator on line 51 with the correct '+=' to properly increment the counter.
- The Verifier (on claude-code:claude-sonnet-5-5) saw nothing to object to. That is a second opinion on the evidence, not proof that the fix is right.

The team prepares the work order and gives a second opinion. It can only make the verdict stricter; the checks below decide.

## Evidence

| Check | Result |
|---|---|
| Tests | 3417 run, 10 failing, all of them already failing before the change (10 known failures, from repeated baseline runs); **0 newly failing** |
| Diff bounds | inside the planned files and line budget |
| Targeted issue | `python:S2757` in `bolna/helpers/tts_audio_monitor.py`: 1 before → **0 after** |
| New issues | **0** |
| How | the baseline (analysis [`7837f87f`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) and this change (analysis [`8b635683`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) were analysed in the public project `CoffeeAurCode_bolna_oracle_verify` and their issues compared by rule and file |

## Acceptance criteria (fixed before the repair)

- ✅ SonarQube no longer reports issue AaKbME_h-VPDTCjK2tnJ (python:S2757) after the change
- ✅ the change introduces no new SonarQube issues
- ✅ every test that passed before the change still passes
- ✅ only these files change: bolna/helpers/tts_audio_monitor.py
- ✅ at most 80 changed lines in total
- ✅ no existing test file is modified or deleted

**Decision:** accept: verified: SonarQube no longer reports the targeted issue, the change introduces no new issues, no test newly fails, and the diff stays within its bounds

<sub>Opened by O.R.A.C.L.E (Overnight Repository Analysis Correction Lifecycle Engine). The repair agent does not verify its own work: tests, the diff check and SonarQube do.</sub>