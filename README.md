<img src="docs/images/mascot-chill.png" alt="The Coffee Aur Code mug mascot asleep under a blanket" width="150" align="right">

# O.R.A.C.L.E

**Overnight Repository Analysis Correction Lifecycle Engine.** Point it at a public GitHub repo before you log off. It pulls the repo's SonarQube Cloud issues, hands one bounded fix at a time to a coding agent, checks every fix with the repo's own tests and a fresh SonarQube scan, and opens a pull request only for the fixes that pass. In the morning there's a report of what it did, what it rejected, and why.

SonarQube finds the issues, [Omega](https://github.com/future-agi/omega) runs the night, and [Tirion](https://tirioncode.com) makes the code changes. None of them judges its own work.

<br clear="right">

<p align="center"><img src="docs/images/screen-morning-report.png" alt="The morning report: Morning. I fixed 44 problems while you slept." width="100%"><br><em>The morning report after a real run of 6 hours and 17 minutes: 44 pull requests to review, 11 problems left for a person. <a href="runs/">All real runs, with their logs</a></em></p>

**Quick links:** [what the agents do](#what-the-agents-do) · [how to run it](#setup) · [the 6-hour unattended run, with timestamps](runs/20261223-075524Z-1zf4/) · [the pull-the-plug run](runs/20261223-071530Z-6wal/report.md) · [AI tools used](#ai-tools-used)

## What the agents do

| Agent | What it does | Runs on |
|---|---|---|
| **Scout** | Looks at one SonarQube issue and the code around it: safe to fix, or should a person look? | Groq |
| **Planner** | Plans what to change, where, and what must stay the same. | Groq |
| **Engineer** | Turns the plan into a work order for Tirion. | Groq |
| **Tirion** | Makes the code change in its own copy of the code. | your own model provider |
| **Verifier** | Reads the finished fix after the tests and the scan. It can say no, or send a failed fix back to the Planner. | Claude or Groq |

The Scout, Planner, Engineer and Verifier are [Omega](https://github.com/future-agi/omega) agents, and they hand work to each other through Omega's own handoffs. Tirion is Sonar's coding agent. Tests, a fresh SonarQube scan and a fixed policy decide whether a fix is accepted, never the agent that wrote it. [More about the team](#the-agent-team)

**To run them:** `npm install`, put your keys in `.env`, copy and fill in the config, then `node bin/oracle.mjs doctor` to check everything and `node bin/oracle.mjs run` to start. The steps are in [Setup](#setup) and [Run it](#run-it).

## How a run works

<img src="docs/images/mascot-debugging.png" alt="The mug mascot inspecting a bug with a magnifying glass" width="100" align="right">

```mermaid
flowchart TD
  D["Discover<br/>scan the base branch, pin the commit"] --> P["Prioritise<br/>rank issues, defer risky ones"]
  P --> PL["Plan<br/>scope + acceptance criteria"]
  PL --> R["Repair<br/>Tirion, isolated git worktree"]
  R --> V["Verify<br/>tests + SonarQube rescan + diff bounds"]
  V --> DE{"Decide<br/>fixed policy, no model"}
  DE -->|accept| PR["Push branch, open PR"]
  DE -->|retry| R
  DE -->|reject / escalate| REP["Morning report"]
  PR --> REP
  PR -.->|"re-sync: base branch moved"| D
```

1. **Discover.** Scans the current head of the base branch with SonarQube, waits for the analysis, and pins that commit. Every repair starts from exactly that commit, so issue line numbers stay correct.
2. **Prioritise.** Scores each issue as `impact × verifiability ÷ risk`. Impact comes from severity and the kind of issue (security, reliability, maintainability), verifiability from test coverage, and risk from Sonar's effort estimate and how many files and lines are involved. Issues that are too big are deferred with a written reason, and so are issues that already have an open pull request from an earlier run, so a night never piles a second PR onto one that is still waiting for you. Issues that appeared in the last few days get a boost, so fresh regressions go first.
3. **Plan.** Turns one issue into a bounded task. It lists the files the repair may touch, including the other files on a security issue's data path, plus machine-checkable acceptance criteria, all fixed before the agent starts.
4. **Repair.** Runs Tirion headlessly in its own git worktree, with a sandboxed shell, no permission prompts, a model-request cap and a timeout.
5. **Verify.** Runs the test suite, checks the diff against the plan, and re-analyses the change with SonarQube.
6. **Decide.** A fixed policy maps the evidence to accept, retry, reject or escalate. What the repair agent says about its own fix is recorded but never used. The Verifier of the [agent team](#the-agent-team) can only make the verdict stricter.
7. **Report.** Writes `report.md` and `report.html` in three sections: verified fixes with open PRs, failed or rejected repairs, and work left for a human.

The run checks the base branch again every 20 minutes. If new commits have landed, it pins and scans the new commit, and its fresh issues join the queue.

## The hard parts

<img src="docs/images/mascot-thinking.png" alt="The mug mascot thinking, with a question mark" width="90" align="right">

### The repair agent never approves itself

Decide is plain TypeScript over evidence (`src/pipeline/decide.ts`). A fix counts only if SonarQube no longer reports it, no new issue appeared, no test newly fails, and the diff stayed inside its planned files and line budget. Test files are protected, so the agent can't fix a bug by editing the test that catches it.

### The agent team

Before and after Tirion, four small agents (Omega agents that hand work to each other) take a look. None of them changes code, and none of them decides.

| Agent | Job |
|---|---|
| **Scout** | Looks at the issue and the code around it: safe to fix on its own, or should a person look? |
| **Planner** | Works out what to change, where, and what must stay the same. |
| **Engineer** | Writes that down as a work order for Tirion, limited to the files the plan allows. |
| **Verifier** | After the checks, gives a second opinion on the diff and the evidence. |

**Tirion** still makes the change. The Scout, Planner and Engineer run before it; the Verifier runs after the tests and the scan. If the Verifier sends a failed fix back, the Planner and the Engineer write a new work order for the next try.

- **Free by default.** The first three run on Groq's free tier (`GROQ_API_KEY` in `.env`), with each agent falling back to the next model in its chain when one is rate limited. The Verifier can instead run on Claude through your own signed-in `claude` program: put a `claude-code:` model first in `agents.models.verifier`. A Claude Verifier also reads the callers of the functions the fix changed and the imports of the changed files, so it can follow an error or a cancel into the code that uses them. Without a key, or when every model is down, the Planning side (Scout, Planner, Engineer) is skipped and Tirion gets the fixed plan. The Verifier is different: when the team is switched on but the Verifier cannot give an opinion (no usable model, a limit, an unreadable answer), **every fix that passes its checks waits for a person** and no pull request is opened. The start-up check warns when no Verifier model can be used at all. These fixes are listed apart in the report as "Fix under review", with a link to the patch. `agents.enabled: false` switches the team off, and then the checks alone accept a fix.
- **The Verifier can only be stricter.** It can turn an accept into "a person should look at this", never the other way round. Only the fixed policy can accept a fix.
- **It misses bad fixes.** A model that reads a diff is one more pair of eyes, not a proof. Read every pull request.

Everything the team does is written to the evidence log as it happens, and the report and each pull request say, for every fix, who planned it, what the Verifier said and on which model.

<p align="center"><img src="docs/images/screen-verifier-says-no.png" alt="The feed of a fix: tests passed, SonarQube is happy, and the Verifier doubts the fix" width="100%"><br><em>A real case: every test passed and SonarQube was happy, but the Verifier saw that a cancelled cleanup would leave connections open. No pull request was opened.</em></p>

### Verification works on SonarQube Cloud's Free plan

The Free plan only lets you read results for the main branch, so the usual "analyse the repair branch" approach returns HTTP 403. Instead, O.R.A.C.L.E analyses the baseline and each repair as the main branch of a separate public project (`<projectKey>_oracle_verify`) and compares open issues by (rule, file) counts. A count that drops means the target is fixed; a count that rises means a new issue. `fixedInPullRequest` turned out to be silently ignored on SonarQube Cloud, so it is never trusted.

### Crash-safe without spending model quota twice

Each stage is an Omega durable-task step, checkpointed to a journal, so a resumed run replays recorded results instead of redoing them. A repair that was cut off halfway continues in the same Tirion session and the same worktree, so what the agent had read and changed is kept and nothing is paid for twice.

To see it, pull the plug: close the terminal, or kill the `node` process, while a run is working. Then run `node bin/oracle.mjs resume`. The dashboard lists the finished steps it is not repeating and starts again at the one that was cut off. It first ends any test suite or repair the dead run left behind, and it refuses to resume a run that is still alive. A half-finished repair continues where it was; a scan or a round of tests that was halfway starts over, because those tools cannot be continued. Everything before it is kept. `test/crash.test.ts` kills real runs with SIGKILL during setup, during a repair, and while a finished repair is being checked.

`Ctrl+P` uses the same mechanism on purpose. The log and the report record every pause and crash: when it happened, for how long, and what was going on. That time does not count towards `run.durationHours`.

<p align="center"><img src="docs/images/screen-resume-after-kill.png" alt="The dashboard after a restart: finished steps are marked already done, not repeating it" width="100%"><br><em>Less than half a minute after the process was killed in the middle of an edit. Finished steps are not repeated, and Tirion goes on in the same session.</em></p>

### A flaky test can't sink a repair

The baseline suite runs twice, and any test that fails in either run counts as already failing. Only tests that newly fail can block a fix. Tests that disappear count as failing too.

### The log can be checked, not just read

Every event goes to an append-only JSONL file. Each line carries a UTC timestamp and the SHA-256 of the line before it, and is fsynced as it's written. `oracle verify-log` recomputes the chain and reports the longest silence between events. SonarQube analysis dates and GitHub PR times give independent timestamps to compare against.

### Bounded by default

There are limits on files per repair, changed lines, Sonar effort, attempts per issue, repairs per run, model requests and wall-clock time. Tirion runs with workspace-only access and a required shell sandbox, and `SONAR_TOKEN`, `GITHUB_TOKEN` and `GH_TOKEN` are removed from its environment. If a model provider hits a usage limit, it rests while the next one in the chain takes over. When every provider is resting, the run waits and logs that it is waiting; it never fills the log with fake activity.

## Limits

<img src="docs/images/mascot-overwhelmed.png" alt="The mug mascot overwhelmed by flying papers" width="110" align="right">

- **Passing every check does not prove a change is right.** Where tests are thin, a fix can satisfy SonarQube's rule and the suite and still change behaviour. Async cancellation code is the usual suspect. That is why O.R.A.C.L.E opens PRs and never merges: a person reads each diff.
- Public repositories only. PRs go only to repos you own, maintain or have forked.
- Developed and run on Windows 11 with a Python target. The code avoids OS-specific paths, and keep-awake has macOS (`caffeinate`) and Linux (`systemd-inhibit`) branches, but those platforms haven't been run end to end.
- Tirion is in beta, and runs on your own model provider. On a Claude subscription, its usage limits cap how much a night can do.
- Two issues fixed by the same lines become two separate repairs and two PRs that may conflict.

## Setup

You need:

| Tool | Why | Check |
|---|---|---|
| Node.js 22.18 or newer | runs the TypeScript directly, no build step | `node --version` |
| git | clones and worktrees | `git --version` |
| GitHub CLI, signed in | opens PRs; `gh auth setup-git` lets git push | `gh auth status` |
| Tirion, signed in to a provider | makes the code changes | `tirion --version` |
| SonarQube Cloud organization and token | finds and verifies issues | |
| Groq API key (free) | the Scout, Planner and Engineer, and the Verifier if you do not use Claude | |
| Claude Code, signed in (optional) | a stronger Verifier | `claude --version` |

The target repo must be public, have a SonarQube Cloud project, and have a test command that can write a JUnit XML report.

```bash
git clone https://github.com/CoffeeAurCode/Overnight-Repository-Analysis-Correction-Lifecycle-Engine.git oracle
cd oracle
npm install
```

**Tirion.** Install it from [tirioncode.com](https://tirioncode.com), then sign in with `tirion auth login`, or add an API key with `tirion auth set <provider>`. The provider tiers in the config name these profiles.

**GitHub.** Run `gh auth login` and `gh auth setup-git`.

**SonarQube Cloud.** Create a project for the target repo, choosing the manual/CI analysis method. On the project's **Administration > Analysis Method** page, turn **Automatic Analysis** off, otherwise the scans O.R.A.C.L.E runs are refused. Create a personal access token under **My Account > Access Tokens**. The verification project is created on the first run.

**Secrets** go in `.env`, which is git-ignored:

```bash
cp .env.example .env
# set SONAR_TOKEN=... (and SONAR_ORGANIZATION if you leave it out of the config)
# set GROQ_API_KEY=... for the agent team
```

**Configuration** goes in `oracle.config.json`, also git-ignored:

```bash
cp oracle.config.example.json oracle.config.json
```

Set `target.repo`, `target.baseBranch`, `sonar.organization`, `sonar.projectKey`, and `tests.command`. In `tests.command`, `{junit}` and `{coverage}` are replaced with report paths. The example's provider list includes free tiers. Delete the ones you haven't set a key for, or they'll be skipped as misconfigured.

Then check everything without spending anything:

```bash
node bin/oracle.mjs doctor
```

`doctor` checks Node, git, `gh` and its sign-in, that the target is public, that you can push to the PR repo, Tirion and its provider, the SonarQube token, project and verification project, and the test command.

## Run it

<img src="docs/images/mascot-running.png" alt="The mug mascot running" width="110" align="right">

```bash
node bin/oracle.mjs run
```

<p align="center"><img src="docs/images/screen-agents-at-work.png" alt="The live dashboard: Scout, Planner and Engineer have handed over, Tirion is writing the fix" width="100%"><br><em>Scout, Planner and Engineer have handed over, and Tirion is writing the fix.</em></p>

The terminal turns into a live dashboard. The mug on top acts out what is going on (the Scout searching, the Planner at a board, the Engineer writing, the Verifier with a checklist, Tirion typing, a test tube while the tests and the scan run, or asleep on a break), with one plain sentence about it. During a fix, the team panel next to the mug shows who is working, on which model, for how long, and the last handoff with its reason. Below it, every step appears as it happens: the start-up checks, test progress, the files the agent reads, and its edits as a diff. The score stays at the bottom. The mug needs a terminal of at least 78 columns and 24 rows; smaller ones get one line naming who is working.

| Key | What it does |
|---|---|
| `Ctrl+P` | pause: stop right here; `resume` goes on from the same point |
| `Ctrl+C` | quit: finish the current fix, write the report and end the run; press it again to quit at once |
| `↑` `↓` `PgUp` `PgDn` `End` | scroll through the night |
| `Ctrl+O` | show or hide details |

Use `--plain` for simple log lines. You also get those when the output goes to a file or `NO_COLOR` is set.

The run lasts `run.durationHours` (6 by default), or less if it runs out of work. Keep the machine plugged in. While the run is going, it asks the OS not to idle-sleep, but closing a laptop lid can still suspend it.

From a second terminal:

```bash
node bin/oracle.mjs status  runs/<run-id>    # phase, current issue and step, counts
node bin/oracle.mjs watch   runs/<run-id>    # the same dashboard, from another terminal
node bin/oracle.mjs replay  runs/<run-id>    # play a past run back at 60x (--speed 200)
node bin/oracle.mjs pause                    # pause the latest run, like Ctrl+P
node bin/oracle.mjs stop    runs/<run-id>    # quit it: finish the current fix, then write the report
node bin/oracle.mjs resume                   # continue the latest paused or crashed run
node bin/oracle.mjs report  runs/<run-id>    # rebuild report.md / report.html
node bin/oracle.mjs verify-log runs/<run-id> # recompute the evidence log's hash chain
```

Three real runs, good and bad, are in [`runs/`](runs/README.md).

### What a run leaves behind

```text
runs/<run-id>/
  events.jsonl   hash-chained evidence log (the source of truth)
  journal.jsonl  Omega durable-task journal (what resume replays)
  state.json     queue, issues, attempts, provider state
  status.json    live status, for `status` and scripts
  baselines/     test reports and scans of each pinned baseline
  attempts/<issue>/a<n>/
                 task.md, Tirion's command, events, result and answer,
                 repair.patch, test reports, verification scan, pr-body.md
  report.md, report.html
```

## Configuration

`oracle.config.example.json` shows every common setting. These are the ones you're most likely to change:

| Setting | Default | What it does |
|---|---|---|
| `run.durationHours` | 6 | Deadline; no new repair starts after it |
| `run.maxRepairs` | 30 | Issues that get a repair in one run |
| `run.maxAttemptsPerIssue` | 2 | Tries per issue (provider outages don't count) |
| `run.resyncMinutes` | 20 | How often to check the base branch for new commits; `0` turns it off |
| `selection.maxChangedLines` | 80 | Line budget for one repair |
| `selection.maxFilesPerRepair` | 3 | File budget for one repair |
| `selection.excludeRules` | `[]` | SonarQube rules never to repair |
| `selection.newCodeBoost` | 2 | Priority multiplier for issues from the last `newCodeDays` days |
| `tests.baselineRuns` | 2 | Baseline suite runs used to detect flaky tests |
| `tirion.providers` | Claude Sonnet, then Haiku | Model fallback chain, tried in order |
| `github.draftPrs` | `false` | Open PRs as drafts |

Repairs are spaced over the run (`duration / maxRepairs / 2` seconds apart, unless `run.minSecondsBetweenRepairs` is set) so a model's usage limits aren't spent in the first hour. Every run records its full config, with a fingerprint, in the first line of its evidence log.

## Project layout

```text
bin/oracle.mjs        the `oracle` command
src/run/              the night: driver, durable steps, re-sync, state
src/pipeline/         prioritise, plan, decide (deterministic, no model)
src/agents/           the agent team: Scout, Planner, Engineer, Verifier
src/repair/           the headless Tirion contract and provider tiers
src/sonar/            scanner, analysis polling, Web API client
src/verify/           test reports, diff bounds, SonarQube comparison
src/evidence/         the hash-chained evidence log
src/report/           morning report and PR text
src/observe/          live status, console lines, metrics
```

## Tests

<img src="docs/images/mascot-celebrating.png" alt="The mug mascot celebrating with confetti" width="110" align="right">

```bash
npm run check
```

That runs a type check, then 217 tests with Node's built-in test runner. They include full runs in a stand-in world (real git, stand-in SonarQube, Tirion, test suite and GitHub), a run that picks up a bug pushed partway through, the SIGKILL-and-resume test, and real Tirion result files captured from the CLI (`test/fixtures/`). They need no network access and no tokens.

## AI tools used

| Tool | What it was used for |
|---|---|
| **Tirion** (Sonar) | Built the agent team, its live view in the dashboard, the Verifier, the readable report and the fixes for this project's own SonarQube issues. Its commits carry `Co-Authored-By: Tirion`. While O.R.A.C.L.E runs, it makes every code change. |
| **Claude Code** (Anthropic) | Built the first version of the pipeline, crash recovery, and the first dashboard and report. After that it wrote Tirion's instructions, reviewed and tested its work, reviewed the pull requests of the published runs, and helped with this README and the videos. |
| **Omega** (Future AGI) | The framework that runs the agents, their handoffs and the durable steps. |
| **Claude Sonnet** (Anthropic) | The model behind Tirion in our runs, and behind the Verifier. |
| **GPT-OSS 20B, GPT-OSS 120B and Qwen 3.8 27B** (on Groq) | The models behind the Scout, the Planner and the Engineer. |

## License

[Apache-2.0](LICENSE)

<br clear="right">

<p align="center">
  <a href="https://github.com/CoffeeAurCode"><img src="docs/images/logo.png" alt="Coffee Aur Code" width="44"></a><br>
  <sub>Built by <a href="https://github.com/CoffeeAurCode">@CoffeeAurCode</a></sub>
</p>
