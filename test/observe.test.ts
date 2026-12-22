import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { LedgerEntry } from "../src/evidence/ledger.ts";
import { describeEvent } from "../src/observe/describe.ts";
import { computeMetrics } from "../src/observe/metrics.ts";
import { liveness, renderStatusText, RunObserver } from "../src/observe/observer.ts";
import { agentProgress, duringText } from "../src/run/progress.ts";

let seq = 0;
const ev = (type: string, at: string, data: Record<string, unknown> = {}): LedgerEntry =>
  ({ format: "oracle-evidence-log/v1", seq: ++seq, at, runId: "r1", pid: process.pid, type, data: data as never, prev: "", hash: "" }) as LedgerEntry;

test("the observer tracks phase, the current attempt and step, and waits", () => {
  const dir = mkdtempSync(join(tmpdir(), "oracle-obs-"));
  const lines: string[] = [];
  const obs = new RunObserver({ runDir: dir, runId: "r1", heartbeatSeconds: 300, getState: () => undefined, console: (l) => lines.push(l) });
  obs.onEvent(ev("run.started", "2026-12-20T22:00:00.000Z", { deadline: "2026-12-21T04:00:00.000Z" }));
  obs.onEvent(ev("step.started", "2026-12-20T22:00:01.000Z", { scope: "setup", step: "baseline-scan" }));
  assert.equal(obs.snapshot.phase, "discovering");
  obs.onEvent(ev("loop.started", "2026-12-20T22:03:00.000Z", { pacingSeconds: 900 }));
  obs.onEvent(ev("attempt.started", "2026-12-20T22:03:01.000Z", { issue: "I-1", attempt: 1, tier: "pro", model: "claude-sonnet-5-5", rule: "python:S1", file: "a.py" }));
  obs.onEvent(ev("step.started", "2026-12-20T22:03:02.000Z", { scope: "attempt", step: "repair", issue: "I-1", attempt: 1 }));
  assert.deepEqual([obs.snapshot.phase, obs.snapshot.current?.issue, obs.snapshot.current?.step], ["repairing", "I-1", "repair"]);
  obs.onEvent(ev("step.finished", "2026-12-20T22:09:02.000Z", { scope: "attempt", step: "repair", ok: true, durationMs: 360_000 }));
  obs.onEvent(ev("attempt.finished", "2026-12-20T22:12:00.000Z", { issue: "I-1", attempt: 1, verdict: "accept", reasons: ["verified"] }));
  obs.onEvent(ev("wait.started", "2026-12-20T22:12:01.000Z", { until: "2026-12-20T22:18:01.000Z", reason: "pacing" }));
  assert.equal(obs.snapshot.phase, "waiting");
  assert.equal(obs.snapshot.current, undefined);
  obs.onEvent(ev("wait.ended", "2026-12-20T22:18:01.000Z", { reason: "pacing" }));
  obs.onEvent(ev("run.finished", "2026-12-20T22:30:00.000Z", { stopReason: "done" }));

  const status = JSON.parse(readFileSync(join(dir, "status.json"), "utf8"));
  assert.equal(status.phase, "finished");
  assert.equal(status.metrics.waitedMs, 360_000);
  assert.deepEqual(status.metrics.steps.map((s: { step: string; totalMs: number }) => [s.step, s.totalMs]), [["repair", 360_000]]);
  assert.deepEqual(lines.map((l) => l.slice(0, 8)), ["22:00:00", "22:00:01", "22:03:00", "22:03:01", "22:03:02", "22:09:02", "22:12:00", "22:12:01", "22:30:00"]);
  assert.match(lines.find((l) => l.includes("■"))!, /I-1 attempt 1: ACCEPT: verified/);
});

test("a run that stopped writing events is reported as stalled", () => {
  const obs = new RunObserver({ runDir: mkdtempSync(join(tmpdir(), "oracle-obs-")), runId: "r1", heartbeatSeconds: 300, getState: () => undefined, console: null });
  obs.onEvent(ev("attempt.started", "2026-12-20T22:00:00.000Z", { issue: "I-1", attempt: 1 }));
  const fresh = liveness(obs.snapshot, new Date("2026-12-20T22:05:00.000Z"));
  assert.equal(fresh.stalled, false);
  const stale = liveness(obs.snapshot, new Date("2026-12-20T22:20:00.000Z"));
  assert.equal(stale.stalled, true);
  assert.match(renderStatusText(obs.snapshot, new Date("2026-12-20T22:20:00.000Z")), /STALLED/);
  assert.equal(liveness({ ...obs.snapshot, pid: 2 ** 22 + 12345 }, new Date("2026-12-20T22:01:00.000Z")).processAlive, false);
});

test("a run that was stopped hard says so, instead of staying on \"stopping\"", () => {
  const dir = mkdtempSync(join(tmpdir(), "oracle-obs-"));
  const obs = new RunObserver({ runDir: dir, runId: "r1", heartbeatSeconds: 300, getState: () => undefined, console: null });
  obs.onEvent(ev("run.stop_requested", "2026-12-20T22:00:00.000Z", { by: "SIGINT" }));
  obs.onEvent(ev("run.killed", "2026-12-20T22:00:01.000Z", { signal: "SIGINT" }));
  const status = JSON.parse(readFileSync(join(dir, "status.json"), "utf8"));
  assert.equal(status.phase, "stopped");
  assert.equal(liveness(status, new Date("2026-12-21T22:00:00.000Z")).stalled, false);
});

test("every agent event has a plain line, and a log from before the live events (only turns, or nothing) still reads", () => {
  const line = (type: string, data: Record<string, unknown>) => describeEvent(ev(type, "2026-12-20T22:00:00.000Z", data));
  assert.equal(line("agent.started", { agent: "scout", model: "groq:a" }), "  Scout starts on groq:a");
  assert.equal(line("agent.fallback", { agent: "planner", model: "groq:a", next: "groq:b", reason: "429 rate limit" }), "  ⚠ Planner: groq:a failed (429 rate limit); asking groq:b");
  assert.match(line("agent.fallback", { agent: "planner", model: "groq:b", reason: "down" })!, /no other model to ask/);
  assert.equal(line("agent.turn", { agent: "engineer", model: "groq:b", requests: 2, failedRequests: 1, totalTokens: 120, durationMs: 2500 }), "  Engineer answered on groq:b (2 requests, 1 failed, 120 tokens, 2.5 s)");
  assert.match(line("agent.turn", { agent: "scout", model: "groq:b", requests: 1, failedRequests: 1, totalTokens: 0, durationMs: 100 })!, /Scout got no answer/);
  assert.equal(line("agent.handoff", { from: "scout", to: "planner", reason: "small local fix" }), "  Scout hands over to Planner: small local fix");
  assert.equal(line("agent.answer", { agent: "engineer", kind: "work_order", approach: "Remove the unused variable." }), "  Work order: Remove the unused variable.");
  assert.equal(line("agent.answer", { agent: "verifier", kind: "doubt", reasons: ["a", "b"] }), "  The Verifier doubts the fix: a; b");
  assert.equal(line("agent.answer", { agent: "verifier", kind: "confirm", reasons: [] }), "  The Verifier has nothing to object to");
  assert.match(line("agent.answer", { agent: "engineer", kind: "rework", approach: "Another way." })!, /asks for a new work order: Another way\./);
  assert.match(line("agent.answer", { agent: "scout", kind: "needs_person", reason: "design call" })!, /Scout says a person should look at this: design call/);
  assert.match(line("agent.unavailable", { reason: "every model failed" })!, /could not answer: every model failed/);
  assert.equal(line("agent.answer", { agent: "x", kind: "something new" }), undefined, "a kind this version does not know is left out, not guessed");
});

test("write_file counts as an edit, with its file, and one that never finished is a half-made edit", () => {
  const dir = mkdtempSync(join(tmpdir(), "oracle-obs-"));
  const file = join(dir, "tirion-events.jsonl");
  const lines: string[] = [];
  let id = 0;
  const call = (name: string, args: unknown, status: string | null = "Success") => {
    lines.push(JSON.stringify({ type: "tool_call_started", data: { call_id: String(++id), name, arguments: args } }));
    if (status) lines.push(JSON.stringify({ type: "tool_call_completed", data: { call_id: String(id), status } }));
  };
  call("read_slice", { path: "app/A.py" });
  call("write_file", { path: "app/new.py", content: "x = 1\n" });
  call("apply_patch", { operations: [{ path: "app/A.py", search: "a", replace: "b" }, { path: "app/B.py", search: "a", replace: "b" }] });
  call("write_file", { path: "app/failed.py", content: "" }, "Error");
  writeFileSync(file, `${lines.join("\n")}\n`);
  assert.deepEqual(agentProgress(file), { reads: 1, edits: 2, files: ["app/new.py", "app/A.py", "app/B.py"] });
  lines.length = 0;
  call("write_file", { path: "app/half.py", content: "x" }, null);
  writeFileSync(file, `${lines.join("\n")}\n`);
  const half = agentProgress(file);
  assert.equal(half.midEdit, true);
  assert.match(duringText({ step: "repair", runningForSeconds: 5, agent: { reads: 1, edits: 2, files: [], midEdit: true } }), /made 2 edits, was in the middle of another edit/);
  assert.match(duringText({ step: "triage", runningForSeconds: 5 }), /agent team was working out a plan/);
  assert.match(duringText({ step: "review", runningForSeconds: 5 }), /agent team was reviewing the fix/);
});

test("metrics come from the log alone; noisy events stay off the console", () => {
  const m = computeMetrics([
    ev("attempt.started", "2026-12-20T22:00:00Z", { issue: "I", attempt: 1, tier: "pro" }),
    ev("attempt.step", "2026-12-20T22:05:00Z", { issue: "I", attempt: 1, step: "repair", status: "succeeded", replayed: false, outcome: "quota", providerRequests: 1, tokens: { input: 16000, output: 5, cachedInput: 0 } }),
    ev("attempt.step", "2026-12-20T22:06:00Z", { issue: "I", attempt: 1, step: "repair", status: "succeeded", replayed: true, providerRequests: 9 })
  ]);
  assert.deepEqual(m.tiers, [{ tier: "pro", runs: 1, modelRequests: 1, inputTokens: 16000, outputTokens: 5, cachedInputTokens: 0, limitHits: 1 }]);
  assert.equal(describeEvent(ev("heartbeat", "2026-12-20T22:00:00Z", { activity: "waiting" })), undefined);
  assert.match(describeEvent(ev("heartbeat", "2026-12-20T22:00:00Z", { activity: "waiting" }), { heartbeats: true })!, /♥ waiting/);
  assert.equal(describeEvent(ev("step.started", "2026-12-20T22:00:00Z", { step: "scope" })), undefined, "quick steps do not announce their start");
  assert.equal(describeEvent(ev("step.finished", "2026-12-20T22:00:00Z", { step: "tests", ok: true, skipped: "earlier check failed" })), undefined);
});
