# Runs

Six real runs of O.R.A.C.L.E on [a fork of bolna](https://github.com/CoffeeAurCode/bolna), a public Python voice-agent project. They are test runs: some of the bugs were put into the fork on purpose, to see whether they would be found. The results are shown as they came out, including the bad ones.

| Run | Length | Ready to review | Thrown away | Needs a person | What happened |
|---|---|---|---|---|---|
| [`20261220-211739Z-sny0`](20261220-211739Z-sny0/report.md) | 3 h 01 min | 0 | 7 | 0 | A flaky timing test in bolna failed after most repairs, and SonarQube Cloud's Free plan refused to show branch results. |
| [`20261221-050430Z-09jm`](20261221-050430Z-09jm/report.md) | 2 h 46 min | 0 | 0 | 8 | No test newly failed, but SonarQube results were still blocked, so nothing could be proved and everything was left to a person. |
| [`20261221-184612Z-leo9`](20261221-184612Z-leo9/report.md) | 7 h 00 min | 20 | 0 | 0 | After verification was rebuilt to work on the Free plan: 20 pull requests, no newly failing tests. |
| [`20261223-011137Z-hj33`](20261223-011137Z-hj33/report.md) | 4 h 08 min | 29 | 1 | 10 | The first long run with the agent team (Scout, Planner, Engineer, Verifier). It handled all 40 problems in 3 h 44 min, then waited for new commits and was stopped by hand. |
| [`20261223-071530Z-6wal`](20261223-071530Z-6wal/report.md) | 33 min | 2 | 0 | 0 | A short run that was paused once and killed once on purpose. It went on both times without repeating finished steps. |
| [`20261223-075524Z-1zf4`](20261223-075524Z-1zf4/) | 6 h 17 min | 44 | 0 | 11 | Six hours in one process, without any interaction ([timeline](20261223-075524Z-1zf4/README.md), [report](20261223-075524Z-1zf4/report.md)). A review by Claude found 41 pull requests right, two right with a catch (#78, #93) and one only half a fix (#58). The planning agents were missing for 25 tries, because Groq's free limit was used up. |

**Passing every check did not make all 20 right.** A review afterwards found three that handle task cancellation wrongly (#4, #12, #13) and one that is only half a fix (#14).

In the run with the agent team, a review found **28 of the 29 pull requests right and one wrong (#52)**: after a cancelled cleanup, connections stay open. The Verifier missed it, because it was not shown the code that calls the changed function. Of the 10 fixes left to a person, 5 were fine and the team was too careful. In 10 of its 42 reviews the Verifier's answer from Claude was not usable, and in two of these the decision was made without any opinion from it. Its log also shows a pause two minutes after the start, to switch the dashboard on.

The 54 pull requests from the first four runs and two short ones in between were closed afterwards without merging. They were tests. Those of the last two runs (#55 to #100) are still open.

## What is in each folder

- `report.md`: the morning report. A run also writes the same report as a page, `report.html`, which stays on your computer. The reports here were written again from the original records with the current wording, with local folder names shortened.
- `events.jsonl`: the evidence log, exactly as it was written. Check it with `node bin/oracle.mjs verify-log runs/<run>/events.jsonl`.
- `attempts/<issue>/a<n>/`: the change each attempt made (`repair.patch`) and, when it became a pull request, its description (`pr-body.md`).

Coverage and test output, scanner logs, journals and working copies are not published. Your own runs land in this folder too, and git ignores them.
