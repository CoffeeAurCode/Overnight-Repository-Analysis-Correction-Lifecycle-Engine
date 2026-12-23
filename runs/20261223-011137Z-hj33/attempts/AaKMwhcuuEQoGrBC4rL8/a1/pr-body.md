Automated repair of SonarQube issue [`AaKMwhcuuEQoGrBC4rL8`](https://sonarcloud.io/project/issues?id=CoffeeAurCode_bolna&open=AaKMwhcuuEQoGrBC4rL8) by O.R.A.C.L.E, run `20261223-011137Z-hj33`.

> ✅ **Independently verified before this pull request was opened**: SonarQube no longer reports the issue, no new issues, no newly failing tests, and the diff stays within its planned bounds. The repair agent did not judge its own work. A person makes the merge decision.

## The issue

| | |
|---|---|
| Rule | `python:S7493`: Async functions should not contain synchronous file operations |
| Message | Use an asynchronous file API instead of synchronous open() in this async function. |
| Location | `bolna/helpers/utils.py:363` |
| Impact | reliability · HIGH |
| Introduced | 2026-04-09T16:42:15+0000 (per SonarQube) |
| Baseline | `9e01572a3fbf` "oracle-test: inject test bug 6 for O.R.A.C.L.E testing" · analysis `c34337bb-d395-4981-9b49-b738cfddd35c` |

**Data path** (source → sink):

1. `bolna/helpers/utils.py:330`: This function is async.

## Why this issue

Ranked by a transparent formula, score = impact × verifiability ÷ risk = 4.8 × 1.11 ÷ 1.167 = **4.5675**. Notes: lowest line coverage in scope 64%.

## The change

`bolna/helpers/utils.py`: +2 −2 lines (budget 80).

Made by [Tirion](https://tirioncode.com) (`claude-plan/claude-sonnet-5-6`) in an isolated worktree, session `sess_7110efb004ae7c8e`, attempt 1.

Tirion's own account (recorded, **not** used to decide):

> In store_file's local CSV branch in bolna/helpers/utils.py (line 363), replaced the synchronous open() with aiofiles.open() and awaited the write, so the flagged call no longer uses a synchronous file API in an async function. aiofiles was already imported and listed in requirements.txt. The synchronous open() calls in the JSON and binary branches are separate locations and were left unchanged.

## The agent team

- Planned by the agent team (Scout on groq:openai/gpt-oss-20b, Planner on groq:openai/gpt-oss-120b, Engineer on groq:openai/gpt-oss-20b): Replace the blocking synchronous `open()` calls in the async file‑write section with `aiofiles.open()` and await the writes, preserving all surrounding logic.
- The Verifier was not available: no valid answer after one repair try: the answer is not a JSON object.

The team prepares the work order and gives a second opinion. It can only make the verdict stricter; the checks below decide.

## Evidence

| Check | Result |
|---|---|
| Tests | 3417 run, 10 failing, all of them already failing before the change (10 known failures, from repeated baseline runs); **0 newly failing** |
| Diff bounds | inside the planned files and line budget |
| Targeted issue | `python:S7493` in `bolna/helpers/utils.py`: 5 before → **4 after** |
| New issues | **0** |
| Also fixed | 1 × `pythonsecurity:S2083` in `bolna/helpers/utils.py` |
| How | the baseline (analysis [`e08c7b6f`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) and this change (analysis [`14f586a1`](https://sonarcloud.io/project/activity?id=CoffeeAurCode_bolna_oracle_verify)) were analysed in the public project `CoffeeAurCode_bolna_oracle_verify` and their issues compared by rule and file |

## Acceptance criteria (fixed before the repair)

- ✅ SonarQube no longer reports issue AaKMwhcuuEQoGrBC4rL8 (python:S7493) after the change
- ✅ the change introduces no new SonarQube issues
- ✅ every test that passed before the change still passes
- ✅ only these files change: bolna/helpers/utils.py
- ✅ at most 80 changed lines in total
- ✅ no existing test file is modified or deleted

**Decision:** accept: verified: SonarQube no longer reports the targeted issue, the change introduces no new issues, no test newly fails, and the diff stays within its bounds

<sub>Opened by O.R.A.C.L.E (Overnight Repository Analysis Correction Lifecycle Engine). The repair agent does not verify its own work: tests, the diff check and SonarQube do.</sub>