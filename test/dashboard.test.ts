import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { renderDashboard, width } from "../src/observe/dashboard.ts";
import { changedLines, clean, NightFeed, type FeedItem, type Mood } from "../src/observe/feed.ts";
import { fg, MUG_ROWS, MUG_WIDTH, mugFrame } from "../src/observe/pixel-mug.ts";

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
  assert.equal(feed.scene().busy?.text, "The Scout is looking at the code");
  ev("agent.fallback", { ...team, agent: "scout", model: "groq:openai/gpt-oss-20b", next: "groq:openai/gpt-oss-120b", reason: "429 rate limit" });
  assert.match(text(feed), /Scout: groq:openai\/gpt-oss-20b didn’t answer, trying groq:openai\/gpt-oss-120b {2}429 rate limit/);
  assert.match(text(feed), /Scout is working {2}groq:openai\/gpt-oss-120b/, "the line shows the model that is asked now");
  ev("agent.turn", { ...team, agent: "scout", model: "groq:openai/gpt-oss-120b", requests: 2, failedRequests: 1, durationMs: 2500 });
  assert.doesNotMatch(text(feed), /Scout is working/);
  assert.equal(feed.scene().busy?.text, "Asking the agent team", "between two turns nobody is claimed to be working");
  ev("agent.handoff", { ...team, from: "scout", to: "planner", reason: "small local fix" });
  ev("agent.started", { ...team, agent: "planner", model: "groq:openai/gpt-oss-120b" });
  assert.match(text(feed), /Scout handed over to Planner {2}“small local fix”[\s\S]*Planner is working/);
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
  assert.equal(feed.scene().busy?.text, "The Verifier is checking the fix");
  ev("agent.turn", { ...team, agent: "verifier", model: "groq:openai/gpt-oss-120b", requests: 1, failedRequests: 0, durationMs: 800 });
  ev("agent.answer", { ...team, agent: "verifier", kind: "doubt", reasons: ["the early return hides an error", "no test covers it"] });
  assert.match(text(feed), /The Verifier doubts the fix {2}“the early return hides an error; no test covers it”/);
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

// ---------------------------------------------------------------------------- the team panel

/** A feed on fix A, the team on, with helpers to say what the log says. */
function teamSetup() {
  const s = setup();
  const say = (step: "triage" | "review") => (type: string, data: Record<string, unknown> = {}) => s.ev(type, { step, issue: "A", attempt: 1, ...data });
  const row = (agent: string) => s.feed.team()!.rows.find((r) => r.agent === agent)!;
  const start = (steps: string[] = ["triage"]) => {
    s.ev("run.started", { deadline: "2026-12-21T04:00:00.000Z" });
    s.ev("queue.ranked", { queued: [{ key: "A" }], deferred: 0 });
    s.ev("attempt.started", { issue: "A", attempt: 1 });
    for (const step of steps) s.ev("step.started", { ...attempt, step });
  };
  const turn = (agent: string, model = "groq:openai/gpt-oss-120b", over: Record<string, unknown> = {}) => ({ agent, model, requests: 1, failedRequests: 0, durationMs: 1100, ...over });
  return { ...s, triage: say("triage"), review: say("review"), row, start, turn };
}

test("the team panel follows the events: who works, the model that really answered, a fallback, the handoff and why", () => {
  const { feed, ev, triage, row, start, turn } = teamSetup();
  start();
  assert.equal(feed.team(), undefined, "nothing has started: no panel");
  triage("agent.started", { agent: "scout", model: "groq:openai/gpt-oss-20b" });
  assert.deepEqual(feed.team()!.rows.map((r) => [r.agent, r.state]), [["scout", "working"], ["planner", "idle"], ["engineer", "idle"], ["tirion", "idle"], ["verifier", "idle"]]);
  assert.deepEqual([row("scout").model, row("scout").fallback], ["gpt-oss-20b", undefined]);
  assert.deepEqual([feed.scene().mood, feed.scene().head], ["scout", "The Scout is looking at A.py"]);
  const shown = text(feed, 120, 30);
  assert.match(shown, /The Scout is looking at A\.py[\s\S]*Can this be fixed safely/);
  assert.match(shown, /[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏] Scout {5}checking it’s safe to fix {2,}gpt-oss-20b {2,}0:00[\s\S]*○ Planner {3}waiting for the Scout[\s\S]*○ Engineer {2}waiting for a plan[\s\S]*○ Tirion {4}waiting for the work order[\s\S]*○ Verifier {2}waiting for something to check/);

  triage("agent.fallback", { agent: "scout", model: "groq:openai/gpt-oss-20b", next: "groq:openai/gpt-oss-120b", reason: "429" });
  assert.deepEqual([row("scout").state, row("scout").model, row("scout").fallback], ["working", "gpt-oss-120b", true], "the model asked now, and it is visible that it is a fallback");
  assert.match(text(feed, 120, 30), /Scout {5}checking it’s safe to fix {2,}~gpt-oss-120b/, "a fallback is marked with ~, one column wide");
  triage("agent.turn", turn("scout", "groq:openai/gpt-oss-120b", { requests: 2, failedRequests: 1 }));
  assert.deepEqual([row("scout").state, row("scout").model, row("scout").tookMs], ["done", "gpt-oss-120b", 1100]);
  assert.equal(feed.scene().busy?.text, "Asking the agent team", "between two turns nobody is shown at work");
  triage("agent.handoff", { from: "scout", to: "planner", reason: "Two lines switch off the certificate check." });
  assert.equal(row("scout").text, "passed it on");
  assert.match(text(feed, 120, 30), /✓ Scout {5}passed it on {2,}~gpt-oss-120b {2,}1\.1s/);
  assert.match(text(feed, 120, 30), /Scout → Planner {2}“Two lines switch off the certificate check\.”/);
  assert.match(text(feed, 120, 30, true), /Scout handed over to Planner {2}“Two lines switch off the certificate check\.”/, "and the feed keeps it, with the reason in quotes");

  triage("agent.started", { agent: "planner", model: "groq:openai/gpt-oss-120b" });
  assert.deepEqual([feed.scene().mood, feed.scene().head], ["plan", "The Planner has it now"]);
  triage("agent.turn", turn("planner"));
  triage("agent.handoff", { from: "planner", to: "engineer", reason: "change two lines" });
  triage("agent.started", { agent: "engineer", model: "groq:openai/gpt-oss-20b" });
  assert.equal(feed.scene().mood, "write");
  triage("agent.turn", turn("engineer", "groq:openai/gpt-oss-20b"));
  triage("agent.answer", { agent: "engineer", kind: "work_order", approach: "Turn the check back on." });
  assert.deepEqual([row("engineer").state, row("engineer").text], ["done", "work order is ready"]);
  ev("step.finished", { ...attempt, step: "triage", ok: true, durationMs: 4000 });
  assert.match(text(feed, 120, 30, true), /Work order: Turn the check back on\./);
});

test("Tirion's row follows the repair step and its event stream; the tests and the scan belong to nobody", () => {
  const { runDir, feed, ev, triage, row, start, turn } = teamSetup();
  start();
  triage("agent.started", { agent: "scout", model: "groq:a" });
  triage("agent.turn", turn("scout"));
  ev("step.finished", { ...attempt, step: "triage", ok: true, durationMs: 100 });
  assert.deepEqual([row("planner").state, row("planner").text], ["skipped", "not needed this time"], "an agent that was never asked is not left waiting");
  const dir = join(runDir, "attempts", "A", "a1");
  mkdirSync(dir, { recursive: true });
  ev("step.started", { ...attempt, step: "repair" });
  assert.deepEqual([row("tirion").state, row("tirion").text, row("tirion").model], ["working", "writing the fix", undefined]);
  ev("tirion.started", { issue: "A", attempt: 1, provider: "claude-plan", model: "claude-sonnet-5-5" });
  assert.equal(row("tirion").model, "sonnet-5-5", "the model the log names, without claude-");
  assert.match(text(feed, 120, 30), /Tirion {4}writing the fix {2,}sonnet-5-5/);
  assert.equal(feed.scene().mood, "code");
  const call = (name: string, args: unknown) => `${JSON.stringify({ type: "tool_call_started", data: { name, arguments: args } })}\n`;
  writeFileSync(join(dir, "tirion-events.jsonl"), call("read_slice", { path: "app/ssl_context.py" }));
  feed.poll();
  assert.equal(row("tirion").text, "reading ssl_context.py");
  appendFileSync(join(dir, "tirion-events.jsonl"), call("apply_patch", { operations: [{ path: "app/ssl_context.py", search: "a", replace: "b" }] }));
  feed.poll();
  assert.equal(row("tirion").text, "editing ssl_context.py");
  assert.match(text(feed, 120, 30), /[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏] Tirion {4}editing ssl_context\.py/);
  ev("step.finished", { ...attempt, step: "repair", ok: true, durationMs: 62_000 });
  assert.deepEqual([row("tirion").state, row("tirion").tookMs, row("tirion").model], ["done", 62_000, "sonnet-5-5"]);
  assert.equal(row("verifier").text, "waiting for something to check");
  ev("step.started", { ...attempt, step: "tests" });
  assert.equal(row("verifier").text, "waiting for the tests and the scan");
  assert.equal(feed.scene().mood, "test", "the test tube, and nobody of the team works");
  assert.deepEqual(feed.teamWorking(), []);
  ev("step.finished", { ...attempt, step: "tests", ok: true, durationMs: 5000 });
  ev("step.started", { ...attempt, step: "verify" });
  assert.equal(row("verifier").text, "waiting for the tests and the scan");
});

test("a fix sent back shows Verifier → Planner with the reason, and the Planner works again", () => {
  const { feed, ev, review, row, start, turn } = teamSetup();
  start(["review"]);
  review("agent.started", { agent: "verifier", model: "groq:openai/gpt-oss-120b" });
  assert.deepEqual([feed.scene().mood, feed.scene().head], ["review", "The Verifier is checking A.py"]);
  review("agent.turn", turn("verifier"));
  review("agent.handoff", { from: "verifier", to: "planner", reason: "A test broke." });
  assert.deepEqual([row("verifier").state, row("verifier").text], ["back", "sent it back"]);
  assert.deepEqual([feed.scene().stage, feed.scene().head, feed.scene().say], [2, "The Verifier sent it back", "The Planner gets the reason and tries another way."]);
  review("agent.started", { agent: "planner", model: "groq:openai/gpt-oss-120b" });
  assert.deepEqual([row("planner").state, row("planner").tookMs], ["working", undefined]);
  assert.match(text(feed, 120, 30), /← Verifier {2}sent it back[\s\S]*Verifier → Planner {2}“A test broke\.”/);
  assert.equal(feed.scene().mood, "plan", "the mug still acts out whoever is at work");
  assert.deepEqual([feed.scene().stage, feed.scene().head], [2, "The Verifier sent it back"], "and the stage is Plan while the Planner reworks it");
  review("agent.turn", turn("planner"));
  review("agent.handoff", { from: "planner", to: "engineer", reason: "change the marker only" });
  review("agent.started", { agent: "engineer", model: "groq:a" });
  review("agent.turn", turn("engineer", "groq:a"));
  review("agent.answer", { agent: "engineer", kind: "rework", approach: "Another way." });
  assert.equal(row("engineer").text, "new work order is ready");
  assert.equal(row("verifier").state, "back", "the Verifier stays sent-back: it did not approve");
  assert.equal(feed.scene().stage, 2);
  ev("step.finished", { ...attempt, step: "review", ok: true, durationMs: 9000 });
});

test("after a fix is sent back, what the Engineer and Tirion did before no longer counts", () => {
  const { feed, ev, triage, review, row, start, turn } = teamSetup();
  start();
  for (const agent of ["scout", "planner", "engineer"]) {
    triage("agent.started", { agent, model: "groq:a" });
    triage("agent.turn", turn(agent, "groq:a"));
  }
  ev("step.finished", { ...attempt, step: "triage", ok: true, durationMs: 100 });
  ev("step.started", { ...attempt, step: "repair" });
  ev("tirion.started", { model: "claude-sonnet-5-5" });
  ev("step.finished", { ...attempt, step: "repair", ok: true, durationMs: 3000 });
  assert.deepEqual([row("engineer").state, row("tirion").state], ["done", "done"]);
  ev("step.started", { ...attempt, step: "review" });
  review("agent.started", { agent: "verifier", model: "groq:a" });
  review("agent.turn", turn("verifier", "groq:a"));
  review("agent.handoff", { from: "verifier", to: "planner", reason: "A test broke." });
  assert.deepEqual([row("engineer").state, row("engineer").text, row("engineer").model], ["idle", "waiting for the new plan", undefined]);
  assert.deepEqual([row("tirion").state, row("tirion").text, row("tirion").model, row("tirion").tookMs], ["idle", "waiting for the next work order", undefined, undefined]);
  assert.match(text(feed, 120, 30), /○ Engineer {2}waiting for the new plan[\s\S]*○ Tirion {4}waiting for the next work order/);
});

test("the last handoff: names in bold, red for the first 1.2 seconds and coffee after, the reason dim", () => {
  const { feed, triage, start } = teamSetup();
  start();
  triage("agent.started", { agent: "scout", model: "groq:a" });
  triage("agent.handoff", { from: "scout", to: "planner", reason: "small fix" });
  const at = Date.parse(feed.team()!.handoff!.at);
  const handoff = (now: number) => renderDashboard(feed, { columns: 120, rows: 30, frame: 5, now }).find((l) => l.replace(ANSI, "").includes("Scout → Planner"))!;
  assert.ok(handoff(at + 500).includes(`${fg("red")}${"\x1b[1m"}Scout → Planner`));
  assert.ok(handoff(at + 5000).includes(`${fg("coffee")}${"\x1b[1m"}Scout → Planner`));
  assert.ok(handoff(at + 5000).includes(`${fg("dim")}“small fix”`));
});

test("model names get room from 66 columns on (claude-sonnet-5-5 whole), and are left out, never cut, below that", () => {
  const { feed, ev, triage, review, start, turn } = teamSetup();
  start();
  triage("agent.started", { agent: "scout", model: "groq:openai/gpt-oss-20b" });
  triage("agent.turn", turn("scout", "groq:openai/gpt-oss-20b"));
  ev("step.finished", { ...attempt, step: "triage", ok: true, durationMs: 100 });
  ev("step.started", { ...attempt, step: "review" });
  review("agent.started", { agent: "verifier", model: "claude-code:claude-sonnet-5-5" });
  for (const [columns, rows] of [[104, 30], [120, 30], [200, 60]] as const) assert.match(text(feed, columns, rows), /Verifier {2}checking the fix {2,}claude-sonnet-5-5 {2,}0:00/, `${columns}x${rows}`);
  for (const [columns, rows] of [[103, 30], [80, 24], [78, 24]] as const) {
    const plain = text(feed, columns, rows);
    assert.doesNotMatch(plain, /(Scout|Verifier) {2,}[^\n]*(sonnet|gpt-oss|claude)/, `${columns}x${rows}: no model names on the rows, and none cut`);
    assert.match(plain, /Verifier {2}checking the fix/);
  }
});

test("at 80x24 no row of the panel is cut", () => {
  const { feed, ev, triage, start, turn } = teamSetup();
  start();
  triage("agent.started", { agent: "scout", model: "groq:a" });
  triage("agent.turn", turn("scout", "groq:a"));
  triage("agent.handoff", { from: "scout", to: "planner", reason: "small fix" });
  triage("agent.started", { agent: "planner", model: "groq:a" });
  const planning = text(feed, 80, 24);
  assert.match(planning, /Scout {5}passed it on/);
  assert.match(planning, /Planner {3}working out the plan/);
  assert.match(planning, /Tirion {4}waiting for the order/);
  assert.match(planning, /Verifier {2}waiting for evidence/);
  assert.doesNotMatch(planning, /(Scout|Planner|Engineer|Tirion|Verifier) {2,}[^\n]*…/, "the rows say it all");
  triage("agent.turn", turn("planner", "groq:a"));
  ev("step.finished", { ...attempt, step: "triage", ok: true, durationMs: 100 });
  ev("step.started", { ...attempt, step: "tests" });
  const checking = text(feed, 80, 24);
  assert.match(checking, /Verifier {2}waiting for the tests/);
  assert.doesNotMatch(checking, /(Scout|Planner|Engineer|Tirion|Verifier) {2,}[^\n]*…/);
});

test("doubt, a Scout that wants a person, and an unavailable team each show on their row, and unavailable is not a spinner", () => {
  const a = teamSetup();
  a.start(["review"]);
  a.review("agent.started", { agent: "verifier", model: "groq:a" });
  a.review("agent.turn", a.turn("verifier", "groq:a"));
  a.review("agent.answer", { agent: "verifier", kind: "doubt", reasons: ["no test covers it"] });
  assert.deepEqual([a.row("verifier").state, a.row("verifier").text], ["doubt", "doubts the fix"]);
  assert.match(text(a.feed, 120, 30), /! Verifier {2}doubts the fix/);

  const b = teamSetup();
  b.start();
  b.triage("agent.started", { agent: "scout", model: "groq:a" });
  b.triage("agent.turn", b.turn("scout", "groq:a"));
  b.triage("agent.answer", { agent: "scout", kind: "needs_person", reason: "design call" });
  assert.deepEqual([b.row("scout").state, b.row("scout").text], ["doubt", "says a person should look"]);
  assert.match(text(b.feed, 120, 30, true), /The Scout says a person should look at this {2}“design call”/);
  b.ev("step.finished", { ...attempt, step: "triage", ok: true, durationMs: 100 });
  b.ev("step.finished", { ...attempt, step: "repair", skipped: "the Scout says a person should look at this" });
  assert.equal(b.row("tirion").state, "skipped");

  const c = teamSetup();
  c.start();
  c.triage("agent.started", { agent: "scout", model: "groq:a" });
  c.triage("agent.turn", c.turn("scout", "groq:a", { failedRequests: 1 }));
  c.triage("agent.unavailable", { reason: "every model failed" });
  assert.deepEqual([c.row("scout").state, c.row("scout").text], ["down", "couldn’t get an answer"]);
  assert.equal(c.feed.team()!.rows.filter((r) => r.state === "working").length, 0);
  assert.doesNotMatch(text(c.feed, 120, 30), /[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏] Scout/);

  // The team is asked but no model can be: nothing started, and the row of whoever was to begin says so.
  c.ev("attempt.started", { issue: "B", attempt: 1 });
  c.ev("step.started", { scope: "attempt", issue: "B", attempt: 1, step: "review" });
  c.ev("agent.unavailable", { step: "review", issue: "B", attempt: 1, reason: "all resting" });
  assert.deepEqual([c.row("verifier").state, c.row("verifier").text], ["down", "not available right now"]);
});

test("a cut-off agent is shown as cut off after a resume, and asked again like any step", () => {
  const { feed, ev, triage, row, start } = teamSetup();
  start();
  triage("agent.started", { agent: "scout", model: "groq:a" });
  ev("run.resumed", { how: "crash", pausedAt: new Date(START).toISOString(), pausedForSeconds: 60, deadline: "2026-12-21T04:00:00.000Z" });
  ev("attempt.resumed", { issue: "A", attempt: 1, alreadyDone: [] });
  assert.deepEqual([row("scout").state, row("scout").text], ["cut", "cut off here"]);
  assert.match(text(feed, 120, 30), /! Scout {5}cut off here/);
  assert.deepEqual(feed.teamWorking(), [], "nobody is shown at work");
  ev("step.started", { ...attempt, step: "triage" });
  triage("agent.started", { agent: "scout", model: "groq:a" });
  assert.equal(row("scout").state, "working");
  ev("step.finished", { ...attempt, step: "triage", ok: true, durationMs: 100 });
  assert.deepEqual([row("scout").state, row("scout").text], ["cut", "never reported back"], "a turn without an end does not spin on");
});

test("an old log or a team that is switched off has no panel, and a pause cuts the working agent", () => {
  const old = teamSetup();
  old.start();
  // Before the live events there were only turns and handoffs, written together afterwards.
  old.triage("agent.turn", old.turn("scout"));
  old.triage("agent.handoff", { from: "scout", to: "planner", reason: "x" });
  old.ev("step.finished", { ...attempt, step: "triage", ok: true, durationMs: 100 });
  assert.equal(old.feed.team(), undefined);
  assert.doesNotMatch(text(old.feed, 120, 30), /waiting for a plan|Verifier {2}/);
  const off = teamSetup();
  off.start(["triage"]);
  assert.equal(off.feed.team(), undefined);

  const live = teamSetup();
  live.start();
  live.triage("agent.started", { agent: "planner", model: "groq:a" });
  live.ev("run.paused", { by: "SIGINT", during: { step: "triage", issue: "A", runningForSeconds: 5 } });
  assert.equal(live.row("planner").text, "paused here");
  // Between fixes the screen is what it was.
  live.ev("run.resumed", { how: "pause", pausedAt: new Date(START).toISOString(), pausedForSeconds: 5, deadline: "2026-12-21T04:00:00.000Z" });
  live.ev("attempt.finished", { issue: "A", attempt: 1, verdict: "escalate", reasons: ["x"] });
  assert.equal(live.feed.team(), undefined);
});

test("the panel and the mug are both there at 78x24, 80x24 and 120x30, and every size is exact with very long text", () => {
  const { feed, triage, start, turn } = teamSetup();
  start();
  const long = "x".repeat(300);
  triage("agent.started", { agent: "scout", model: `groq:org/${long}` });
  triage("agent.fallback", { agent: "scout", model: `groq:org/${long}`, next: `groq:org/${long}2`, reason: long });
  triage("agent.turn", turn("scout", `groq:org/${long}`, { requests: 2, failedRequests: 1 }));
  triage("agent.handoff", { from: "scout", to: "planner", reason: `${long} \x1b[2J日本語` });
  triage("agent.started", { agent: "planner", model: "groq:openai/gpt-oss-120b" });
  for (const [columns, rows] of [[200, 60], [120, 30], [80, 24], [78, 24], [77, 24], [78, 23], [60, 20], [40, 12], [20, 5]] as const) {
    const screen = renderDashboard(feed, { columns, rows, frame: 7, now: START });
    assert.equal(screen.length, rows, `${columns}x${rows}`);
    for (const line of screen) assert.equal(width(line), columns, `${columns}x${rows}`);
    assert.ok(!screen.join("").includes("\x1b[2J"));
    const plain = screen.join("\n").replace(ANSI, "");
    const bigEnough = columns >= 78 && rows >= 24;
    assert.equal(plain.includes("▀"), bigEnough, `${columns}x${rows}: the mug is there exactly from 78x24`);
    if (bigEnough) {
      assert.match(plain, /Scout/);
      assert.match(plain, /Planner/);
      assert.match(plain, /Verifier/);
      assert.match(plain, /ctrl\+p pause/, "the keys keep their place");
      assert.match(plain, /Nothing picked yet|left/, "and so does the score");
    } else if (rows >= 12) {
      assert.match(plain, /Planner is working|Scout and Planner/, `${columns}x${rows}: one line names who works now`);
    }
  }
  // Tight: no model names; roomy: they are there.
  assert.doesNotMatch(text(feed, 80, 24), /Scout {5}passed[^\n]*xxxx/, "tight: the model names go first");
  assert.match(text(feed, 200, 60), /~x{5}/);
});

test("the mug's pose follows the real state: each agent at work, Tirion, the tests; the other moods stay", () => {
  const { feed, ev, triage, review, start, turn } = teamSetup();
  start();
  const pose = (agent: string, mood: string, step: "triage" | "review" = "triage") => {
    (step === "triage" ? triage : review)("agent.started", { agent, model: "groq:a" });
    assert.equal(feed.scene().mood, mood, agent);
    (step === "triage" ? triage : review)("agent.turn", turn(agent, "groq:a"));
    assert.equal(feed.scene().mood, "think", "between two turns the mug does not act out a job nobody is doing");
  };
  pose("scout", "scout");
  pose("planner", "plan");
  pose("engineer", "write");
  ev("step.finished", { ...attempt, step: "triage", ok: true, durationMs: 1 });
  ev("step.started", { ...attempt, step: "repair" });
  assert.equal(feed.scene().mood, "code");
  ev("step.finished", { ...attempt, step: "repair", ok: true, durationMs: 1 });
  for (const step of ["tests", "verify"]) {
    ev("step.started", { ...attempt, step });
    assert.equal(feed.scene().mood, "test", step);
    ev("step.finished", { ...attempt, step, ok: true, durationMs: 1 });
  }
  ev("step.started", { ...attempt, step: "review" });
  pose("verifier", "review", "review");
  // The poses are really different drawings.
  const drawings = new Set(["scout", "plan", "write", "review", "code", "test", "think"].map((m) => mugFrame(m as Mood, 4).join("")));
  assert.equal(drawings.size, 7);
});

test("the team is only said to have been asked when an agent started or it said it could not answer", () => {
  const asked = /Asked the agent team/;
  const step = (ev: ReturnType<typeof setup>["ev"], issue: string, name: string, over: Record<string, unknown> = {}) => {
    ev("step.started", { scope: "attempt", issue, attempt: 1, step: name });
    ev("step.finished", { scope: "attempt", issue, attempt: 1, step: name, ok: true, durationMs: 10, ...over });
  };
  // Team off, or a rework order that was inherited: no agent started, so the steps leave no line.
  const off = setup();
  off.ev("queue.ranked", { queued: [{ key: "A" }, { key: "B" }, { key: "C" }, { key: "D" }], deferred: 0 });
  off.ev("attempt.started", { issue: "A", attempt: 1 });
  step(off.ev, "A", "triage");
  step(off.ev, "A", "review");
  assert.doesNotMatch(text(off.feed, 120, 60, true), asked);
  // An agent started: the line is there; the review of the same fix asked nobody and says nothing.
  off.ev("attempt.started", { issue: "B", attempt: 1 });
  off.ev("step.started", { scope: "attempt", issue: "B", attempt: 1, step: "triage" });
  off.ev("agent.started", { step: "triage", issue: "B", attempt: 1, agent: "scout", model: "groq:a" });
  off.ev("step.finished", { scope: "attempt", issue: "B", attempt: 1, step: "triage", ok: true, durationMs: 10 });
  step(off.ev, "B", "review");
  const b = text(off.feed, 120, 60, true);
  assert.match(b, /Asked the agent team for a work order/);
  assert.doesNotMatch(b, /second opinion/);
  // Unavailable counts as asked.
  off.ev("attempt.started", { issue: "C", attempt: 1 });
  off.ev("step.started", { scope: "attempt", issue: "C", attempt: 1, step: "review" });
  off.ev("agent.unavailable", { step: "review", issue: "C", attempt: 1, reason: "all resting" });
  off.ev("step.finished", { scope: "attempt", issue: "C", attempt: 1, step: "review", ok: true, durationMs: 10 });
  assert.match(text(off.feed, 120, 60, true), /Asked the agent team for a second opinion/);
  // A failed team step is still shown.
  off.ev("attempt.started", { issue: "D", attempt: 1 });
  step(off.ev, "D", "triage", { ok: false, error: "boom" });
  assert.match(text(off.feed, 120, 60, true), /Failed: Asked the agent team for a work order {2}boom/);

  // A resumed fix: the kept lines follow the same rule, per issue and attempt.
  const back = setup();
  back.ev("queue.ranked", { queued: [{ key: "A" }, { key: "B" }], deferred: 0 });
  back.ev("attempt.started", { issue: "A", attempt: 1 });
  back.ev("agent.started", { step: "triage", issue: "A", attempt: 1, agent: "scout", model: "groq:a" });
  back.ev("run.resumed", { how: "crash", pausedAt: new Date(START).toISOString(), pausedForSeconds: 60, deadline: "2026-12-21T04:00:00.000Z" });
  back.ev("attempt.resumed", { issue: "A", attempt: 1, alreadyDone: ["worktree", "triage", "review"] });
  const resumedA = back.feed.items.at(-1)!.lines.map((l) => l.text);
  assert.ok(resumedA.includes("Asked the agent team for a work order"), "A's Scout really started");
  assert.ok(!resumedA.some((t) => /second opinion/.test(t)), "A's review never started anyone");
  back.ev("attempt.resumed", { issue: "B", attempt: 1, alreadyDone: ["worktree", "triage"] });
  const resumedB = back.feed.items.at(-1)!.lines.map((l) => l.text);
  assert.deepEqual(resumedB.filter((t) => /agent team/.test(t)), [], "B was never asked, so its resumed list does not claim it");
  assert.ok(resumedB.includes("Made a separate workspace"), "other kept steps are untouched");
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

test("a fix under review gets its own plain line, and the counts stay what they were", () => {
  const { feed, ev } = setup();
  ev("run.started", { deadline: "2026-12-21T04:00:00.000Z" });
  ev("queue.ranked", { queued: [{ key: "A" }, { key: "B" }], deferred: 0 });
  ev("attempt.started", { issue: "A", attempt: 1 });
  ev("attempt.finished", { issue: "A", attempt: 1, verdict: "escalate", reasons: ["every check passed, but the Verifier gave no opinion (429), so a person should look at the fix"], underReview: true });
  const screen = text(feed);
  assert.match(screen, /Fix under review: it passed every check, but no second opinion was possible/);
  assert.doesNotMatch(screen, /Needs you: I can’t tell if this is right/);
  assert.equal(feed.statuses.get("A"), "escalated", "the status is the one a person-needed fix has");
  assert.deepEqual(feed.tally, { verified: 0, rejected: 0, escalated: 1, left: 1, total: 2 });
  // Another escalation, from an old log or for another reason, reads as it always did.
  ev("attempt.started", { issue: "B", attempt: 1 });
  ev("attempt.finished", { issue: "B", attempt: 1, verdict: "escalate", reasons: ["verifier doubts the repair: x"] });
  assert.match(text(feed), /Needs you: I can’t tell if this is right/);
});
