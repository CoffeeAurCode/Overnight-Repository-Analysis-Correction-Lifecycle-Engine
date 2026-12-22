import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { renderDashboard, width } from "../src/observe/dashboard.ts";
import { changedLines, clean, NightFeed, type FeedItem, type Mood } from "../src/observe/feed.ts";
import { MUG_ROWS, MUG_WIDTH, mugFrame } from "../src/observe/pixel-mug.ts";

const START = Date.parse("2026-12-20T22:00:00.000Z");
function setup() {
  const runDir = mkdtempSync(join(tmpdir(), "oracle-dash-"));
  let t = START;
  const feed = new NightFeed({ runDir, now: () => t, issue: (key) => ({ file: `app/${key}.py`, line: 7, message: `Problem in ${key}` }) });
  const ev = (type: string, data: unknown = {}) => {
    t += 1000;
    feed.apply({ type, at: new Date(t).toISOString(), data: data as never });
  };
  const last = () => feed.items.at(-1) as FeedItem;
  return { runDir, feed, ev, last, later: (ms: number) => void (t += ms) };
}
const ANSI = /\x1b\[[0-9;?]*[a-zA-Z]/g;
const text = (feed: NightFeed, columns = 120, rows = 44, details = false) => renderDashboard(feed, { columns, rows, frame: 5, now: START, details }).join("\n").replace(ANSI, "");
const attempt = { scope: "attempt", issue: "A", attempt: 1 };

test("start-up checks appear one by one, and a failed one stops the story there", () => {
  const { feed, ev } = setup();
  ev("run.started", { deadline: "2026-12-21T04:00:00.000Z", target: { repo: "me/shop" } });
  const checks = [{ name: "git", ok: true, detail: "git version 2", fatal: true }, { name: "SONAR_TOKEN", ok: false, detail: "missing: put it in .env", fatal: true }];
  feed.onCheck(checks[0]!, new Date(START).toISOString());
  assert.match(text(feed), /✓ Git {2}git version 2/);
  assert.equal(feed.scene().head, "Checking everything is ready");
  feed.onCheck(checks[1]!, new Date(START).toISOString());
  ev("preflight", checks);
  assert.equal(feed.items[0]!.lines.length, 2, "the summary event does not repeat checks that were already shown");
  ev("run.finished", { stopReason: "preflight failed: SONAR_TOKEN" });
  assert.match(text(feed), /Can’t start: 1 check failed/);
  assert.deepEqual([feed.scene().mood, feed.scene().head], ["oops", "Can’t start yet"]);
});

test("the mug follows the work, and the tally only counts recorded verdicts", () => {
  const { feed, ev, later } = setup();
  const moods: Mood[] = [];
  const look = () => void moods.push(feed.scene().mood);
  ev("run.started", { target: { repo: "me/shop" }, config: { tests: { baselineRuns: 2 } } });
  ev("step.started", { scope: "setup", epoch: "baseline-1", step: "baseline-tests" });
  look();
  ev("step.finished", { scope: "setup", epoch: "baseline-1", step: "baseline-tests", ok: true, durationMs: 60_000 });
  ev("step.started", { scope: "setup", epoch: "baseline-1", step: "baseline-scan" });
  look();
  ev("baseline.pinned", { epoch: "baseline-1", sha: "abcdef123", subject: "init", openIssues: 9, tests: { configured: true, ran: true, runs: 2, total: 40, failing: 1 } });
  ev("queue.ranked", { queued: [{ key: "A" }, { key: "B" }], deferred: 7 });
  assert.match(text(feed), /40 tests ran twice, 1 already failing before me/);
  assert.match(text(feed), /Picked 2 to fix, left 7 for later/);

  ev("attempt.started", { issue: "A", attempt: 1, file: "app/A.py" });
  ev("step.started", { ...attempt, step: "repair" });
  look();
  ev("step.finished", { ...attempt, step: "repair", ok: true, durationMs: 5000 });
  ev("step.started", { ...attempt, step: "tests" });
  look();
  ev("step.finished", { ...attempt, step: "tests", ok: true, durationMs: 5000 });
  assert.match(text(feed), /Tests finished/);
  assert.doesNotMatch(text(feed), /nothing new broke/, "a finished test step is not called a success before its result is known");
  assert.equal(feed.tally.verified, 0);
  ev("attempt.step", { ...attempt, step: "tests", status: "succeeded", ran: true, total: 40, newlyFailing: ["t::x"] });
  ev("attempt.finished", { issue: "A", attempt: 1, verdict: "reject", reasons: ["1 test newly failing"] });
  look();
  assert.match(text(feed), /✗ 40 tests ran, 1 newly failing[\s\S]*✗ Thrown away, nothing was pushed/);
  later(20_000);

  ev("wait.started", { until: "2026-12-20T23:00:00.000Z", reason: "pacing: spreading repairs across the run" });
  look();
  ev("wait.ended", { reason: "pacing: spreading repairs across the run" });
  ev("attempt.started", { issue: "B", attempt: 1, file: "app/B.py" });
  assert.match(text(feed), /Fix 2 of 2: app\/B\.py:7/);
  ev("attempt.finished", { issue: "B", attempt: 1, verdict: "accept", pr: { number: 4 } });
  look();
  assert.deepEqual(moods, ["test", "scan", "code", "test", "oops", "sleep", "happy"]);
  assert.deepEqual(feed.tally, { verified: 1, rejected: 1, escalated: 0, left: 0, total: 2 });
});

test("a retry keeps the issue in the queue, and a skipped step leaves no line", () => {
  const { feed, ev, last } = setup();
  ev("queue.ranked", { queued: [{ key: "A" }], deferred: 0 });
  ev("attempt.started", { issue: "A", attempt: 1 });
  ev("step.started", { ...attempt, step: "verify" });
  ev("step.finished", { ...attempt, step: "verify", ok: true, durationMs: 1, skipped: "earlier check failed" });
  assert.equal(last().lines.some((l) => l.step === "verify"), false);
  ev("attempt.finished", { issue: "A", attempt: 1, verdict: "retry", reasons: [] });
  assert.deepEqual([feed.tally.left, feed.tally.total], [1, 1]);
});

test("running steps show live progress from the files they write", () => {
  const { runDir, feed, ev, last } = setup();
  ev("run.started", { config: { tests: { baselineRuns: 2 } } });
  const dir = join(runDir, "baselines", "baseline-1");
  mkdirSync(dir, { recursive: true });
  ev("step.started", { scope: "setup", epoch: "baseline-1", step: "baseline-tests" });
  feed.poll();
  writeFileSync(join(dir, "baseline-tests.log"), "......... [ 40%]\n....");
  feed.poll();
  assert.equal(last().lines[0]!.progress, 0.4);
  appendFileSync(join(dir, "baseline-tests.log"), "..... [ 80%]\n");
  feed.poll();
  assert.equal(last().lines[0]!.progress, 0.8, "a line that was half-written before is read once it is complete");
  writeFileSync(join(dir, "baseline-2-tests.log"), "..... [ 10%]\n");
  feed.poll();
  assert.deepEqual([last().lines[0]!.progress, last().lines[0]!.note], [0.1, "round 2 of 2"]);
});

test("the agent's edits show as a diff, then fold away unless details are on", () => {
  const { runDir, feed, ev } = setup();
  const dir = join(runDir, "attempts", "A", "a1");
  mkdirSync(dir, { recursive: true });
  ev("queue.ranked", { queued: [{ key: "A" }], deferred: 0 });
  ev("attempt.started", { issue: "A", attempt: 1 });
  ev("step.started", { ...attempt, step: "repair" });
  const call = (name: string, args: unknown) => `${JSON.stringify({ type: "tool_call_started", data: { name, arguments: args } })}\n`;
  writeFileSync(join(dir, "tirion-events.jsonl"), `not json "tool_call_\n${call("read_slice", { path: "app/A.py", start_line: 1, end_line: 9 })}${call("shell", { command: "\"C:/my tools/python.exe\" -m py_compile a.py" })}${call("apply_patch", { operations: [{ path: "app/A.py", search: "x = 1\n  f\"oops\"\n", replace: "x = 1\n  raise ValueError(\"oops\")\n" }] })}`);
  feed.poll();
  const live = text(feed);
  assert.match(live, /Read A\.py {2}lines 1 to 9[\s\S]*Run python -m py_compile a\.py[\s\S]*Edit A\.py {2}\+1 -1[\s\S]*- f"oops"[\s\S]*\+ raise ValueError\("oops"\)/);
  ev("step.finished", { ...attempt, step: "repair", ok: true, durationMs: 1000 });
  ev("attempt.finished", { issue: "A", attempt: 1, verdict: "accept", pr: null });
  assert.doesNotMatch(text(feed), /raise ValueError/);
  assert.match(text(feed, 120, 44, true), /raise ValueError/);
});

test("the agent team shows only what the log says: who started, the failure, the handoff, the end of each turn, the answer", () => {
  const { feed, ev } = setup();
  const team = { step: "triage", issue: "A", attempt: 1 };
  ev("run.started", { deadline: "2026-12-21T04:00:00.000Z" });
  ev("queue.ranked", { queued: [{ key: "A" }], deferred: 0 });
  ev("attempt.started", { issue: "A", attempt: 1 });
  ev("step.started", { ...attempt, step: "triage" });
  assert.doesNotMatch(text(feed), /is working/, "no agent has started: nobody is shown at work");
  assert.deepEqual([feed.scene().head, feed.scene().busy?.text], ["Planning a fix for A.py", "Asking the agent team"]);
  ev("agent.started", { ...team, agent: "scout", model: "groq:openai/gpt-oss-20b" });
  assert.match(text(feed), /Scout is working {2}groq:openai\/gpt-oss-20b/);
  assert.equal(feed.scene().busy?.text, "Scout is working");
  ev("agent.fallback", { ...team, agent: "scout", model: "groq:openai/gpt-oss-20b", next: "groq:openai/gpt-oss-120b", reason: "429 rate limit" });
  assert.match(text(feed), /Scout: groq:openai\/gpt-oss-20b didn’t answer, trying groq:openai\/gpt-oss-120b {2}429 rate limit/);
  assert.match(text(feed), /Scout is working {2}groq:openai\/gpt-oss-120b/, "the line shows the model that is asked now");
  ev("agent.turn", { ...team, agent: "scout", model: "groq:openai/gpt-oss-120b", requests: 2, failedRequests: 1, durationMs: 2500 });
  assert.doesNotMatch(text(feed), /Scout is working/);
  assert.equal(feed.scene().busy?.text, "Asking the agent team", "between two turns nobody is claimed to be working");
  ev("agent.handoff", { ...team, from: "scout", to: "planner", reason: "small local fix" });
  ev("agent.started", { ...team, agent: "planner", model: "groq:openai/gpt-oss-120b" });
  assert.match(text(feed), /Scout handed over to Planner {2}small local fix[\s\S]*Planner is working/);
  ev("agent.turn", { ...team, agent: "planner", model: "groq:openai/gpt-oss-120b", requests: 1, failedRequests: 0, durationMs: 900 });
  ev("agent.answer", { ...team, agent: "engineer", kind: "work_order", approach: "Remove the unused variable." });
  ev("step.finished", { ...attempt, step: "triage", ok: true, durationMs: 4000 });
  ev("attempt.finished", { issue: "A", attempt: 1, verdict: "accept", pr: null });
  assert.match(text(feed), /Work order: Remove the unused variable\./);
  assert.doesNotMatch(text(feed), /Scout answered/, "the per-turn lines fold away like the rest of the details");
  assert.match(text(feed, 120, 44, true), /Scout answered {2}groq:openai\/gpt-oss-120b, 3s[\s\S]*Planner answered/);
});

test("the verifier's doubt and a team that could not answer are said plainly; the decision scene no longer claims no AI has a say", () => {
  const { feed, ev } = setup();
  const team = { step: "review", issue: "A", attempt: 1 };
  ev("queue.ranked", { queued: [{ key: "A" }], deferred: 0 });
  ev("attempt.started", { issue: "A", attempt: 1 });
  ev("step.started", { ...attempt, step: "review" });
  assert.deepEqual([feed.scene().stage, feed.scene().head, feed.scene().busy?.text], [4, "Checking the fix in A.py", "Asking the agent team"]);
  ev("agent.started", { ...team, agent: "verifier", model: "groq:openai/gpt-oss-120b" });
  assert.equal(feed.scene().busy?.text, "Verifier is working");
  ev("agent.turn", { ...team, agent: "verifier", model: "groq:openai/gpt-oss-120b", requests: 1, failedRequests: 0, durationMs: 800 });
  ev("agent.answer", { ...team, agent: "verifier", kind: "doubt", reasons: ["the early return hides an error", "no test covers it"] });
  assert.match(text(feed), /The Verifier doubts the fix {2}the early return hides an error; no test covers it/);
  ev("step.finished", { ...attempt, step: "review", ok: true, durationMs: 1000 });
  ev("step.started", { ...attempt, step: "decision" });
  const say = feed.scene().say;
  assert.match(say, /The Verifier can only make the verdict stricter, never approve/);
  assert.doesNotMatch(say, /No AI has a vote/);
  ev("step.finished", { ...attempt, step: "decision", ok: true, durationMs: 10 });
  ev("attempt.finished", { issue: "A", attempt: 1, verdict: "escalate", reasons: ["verifier doubts the repair: the early return hides an error"] });

  ev("attempt.started", { issue: "B", attempt: 1 });
  ev("step.started", { scope: "attempt", issue: "B", attempt: 1, step: "triage" });
  ev("agent.unavailable", { step: "triage", issue: "B", attempt: 1, reason: "every model failed (resting)" });
  assert.match(text(feed), /The agent team couldn’t help this time {2}every model failed \(resting\)/);
  assert.equal(feed.scene().busy?.text, "Asking the agent team");
});

test("an agent whose turn never ended does not keep spinning: cut off by a crash, or settled when its step is over", () => {
  const { feed, ev } = setup();
  const team = { step: "triage", issue: "A", attempt: 1 };
  ev("queue.ranked", { queued: [{ key: "A" }], deferred: 0 });
  ev("attempt.started", { issue: "A", attempt: 1 });
  ev("step.started", { ...attempt, step: "triage" });
  ev("agent.started", { ...team, agent: "scout", model: "groq:a" });
  ev("run.resumed", { how: "crash", pausedAt: new Date(START).toISOString(), pausedForSeconds: 60, deadline: "2026-12-21T04:00:00.000Z" });
  assert.match(text(feed), /Cut off here: Scout is working/);
  assert.doesNotMatch(text(feed), /● Scout is working/);
  assert.doesNotMatch(feed.scene().busy?.text ?? "", /Scout/, "nobody is shown at work after a crash");
  // The resumed step asks again; this time its end is missing from the log.
  ev("attempt.resumed", { issue: "A", attempt: 1, alreadyDone: [] });
  ev("step.started", { ...attempt, step: "triage" });
  ev("agent.started", { ...team, agent: "scout", model: "groq:a" });
  ev("step.finished", { ...attempt, step: "triage", ok: true, durationMs: 1000 });
  assert.match(text(feed), /Scout didn’t report back/);
});

test("write_file shows as an edit, with what it wrote", () => {
  const { runDir, feed, ev } = setup();
  const dir = join(runDir, "attempts", "A", "a1");
  mkdirSync(dir, { recursive: true });
  ev("queue.ranked", { queued: [{ key: "A" }], deferred: 0 });
  ev("attempt.started", { issue: "A", attempt: 1 });
  ev("step.started", { ...attempt, step: "repair" });
  const call = (name: string, args: unknown) => `${JSON.stringify({ type: "tool_call_started", data: { name, arguments: args } })}\n`;
  writeFileSync(join(dir, "tirion-events.jsonl"), call("write_file", { path: "app/new.py", content: "x = 1\n\ny = 2\n" }));
  feed.poll();
  assert.match(text(feed), /Write new\.py {2}\+2[\s\S]*\+ x = 1[\s\S]*\+ y = 2/);
});

test("the check list names the agent team", () => {
  const { feed } = setup();
  feed.onCheck({ name: "agent team", ok: true, detail: "the Groq models answer", fatal: false }, new Date(START).toISOString());
  assert.match(text(feed), /The agent team \(Scout, Planner, Engineer, Verifier\)/);
});

test("text from repos and tools cannot control the terminal", () => {
  assert.equal(clean("a\x1b[2Jb\x1b]0;title\x07c\r\nd\u202ee"), "abcde");
  const { feed, ev } = setup();
  ev("sync.new_commits", { subject: "hi\x1b[2J\x07", to: "abc" });
  assert.ok(!renderDashboard(feed, { columns: 100, rows: 40, frame: 0, now: START }).join("").includes("\x1b[2J"));
});

test("every row fits the terminal exactly, at any size", () => {
  const { feed, ev } = setup();
  ev("run.started", { deadline: "2026-12-21T04:00:00.000Z" });
  ev("queue.ranked", { queued: [{ key: "A" }], deferred: 0 });
  ev("attempt.started", { issue: "A", attempt: 1 });
  ev("attempt.finished", { issue: "A", attempt: 1, verdict: "escalate", reasons: ["日本語 ".repeat(60)] });
  for (const [columns, rows] of [[200, 60], [120, 40], [80, 24], [60, 20], [40, 12]] as const) {
    const screen = renderDashboard(feed, { columns, rows, frame: 3, now: START, scroll: 3 });
    assert.equal(screen.length, rows, `${columns}x${rows}`);
    for (const line of screen) assert.equal(width(line), columns, `${columns}x${rows}: ${line.replace(ANSI, "")}`);
  }
  for (const mood of ["scan", "think", "code", "test", "happy", "oops", "sleep", "scout", "plan", "write", "review"] as const) {
    for (let f = 0; f < 60; f++) {
      const mug = mugFrame(mood, f);
      assert.equal(mug.length, MUG_ROWS);
      assert.ok(mug.every((l) => width(l) === MUG_WIDTH));
    }
  }
});

test("only the lines that really changed are shown", () => {
  assert.deepEqual(changedLines("a\nb\nc\n", "a\nB\nc\n").map((l) => l.text), ["- b", "+ B"]);
  assert.deepEqual(changedLines("a\n", "a\n    raise\n").map((l) => l.text), ["+ raise"]);
});

test("a pause and a comeback tell where the work was, with times", () => {
  const { feed, ev } = setup();
  ev("run.started", { deadline: "2026-12-21T04:00:00.000Z" });
  ev("queue.ranked", { queued: [{ key: "A" }, { key: "B" }], deferred: 0 });
  ev("attempt.started", { issue: "A", attempt: 1 });
  ev("step.started", { ...attempt, step: "repair" });
  const during = { step: "repair", issue: "A", file: "app/A.py", runningForSeconds: 72, agent: { reads: 2, edits: 1, files: ["app/A.py"] } };
  ev("run.paused", { by: "SIGINT", during });
  assert.equal(feed.scene().mood, "sleep");
  assert.match(text(feed), /Paused here: Tirion is writing the fix[\s\S]*● Paused at [\d:]+[\s\S]*I was here: app\/A\.py: Tirion was writing the fix \(read 2 files, made 1 edit\) {2}1m 12s into it/);
  ev("run.resumed", { how: "pause", pausedAt: new Date(START).toISOString(), pausedForSeconds: 1500, during, deadline: "2026-12-21T04:25:00.000Z", previousDeadline: "2026-12-21T04:00:00.000Z" });
  ev("attempt.resumed", { issue: "A", attempt: 1, alreadyDone: ["worktree", "plan"] });
  ev("step.started", { ...attempt, step: "repair" });
  ev("tirion.resumed", { before: during.agent });
  assert.match(text(feed), /I’m back\. Picking up where I left off[\s\S]*25m 0s[\s\S]*Fix 1 of 2, continued: app\/A\.py:7[\s\S]*Before the break: read 2 files, made 1 edit, changed A\.py[\s\S]*Tirion is carrying on with the same fix/);
  assert.equal(feed.scene().head, "Back to fixing A.py");
});
