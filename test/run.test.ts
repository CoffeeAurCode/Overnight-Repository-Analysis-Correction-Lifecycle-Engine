import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { verifyLedger } from "../src/evidence/ledger.ts";
import { startRun } from "../src/run/driver.ts";
import type { RunState } from "../src/run/state.ts";
import { createRepo, makeWorld, worldConfig } from "./helpers/world.ts";

const events = (runDir: string) => readFileSync(join(runDir, "events.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as { type: string; at: string; pid: number; data: Record<string, unknown> });

test("a whole run: verified, rejected after retry, provider switch, deferral, honest report", { timeout: 120_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "oracle-run-"));
  const repo = createRepo(dir);
  const config = worldConfig(dir, repo);
  const world = makeWorld({ "ISSUE-A": ["fix"], "ISSUE-B": ["break", "break"], "ISSUE-C": ["quota", "fix"] });
  const { runDir, state, reportPath } = await startRun({ config, ports: world.ports, skipPreflight: true, handleSignals: false, print: () => undefined, observe: { console: null } });

  const status = Object.fromEntries(Object.values(state.issues).map((i) => [i.issueKey, i.status]));
  assert.deepEqual(status, { "ISSUE-A": "verified", "ISSUE-B": "rejected", "ISSUE-C": "verified" });
  assert.deepEqual(state.deferred.map((d) => d.issueKey), ["ISSUE-D"], "the issue in test code is deferred, not attempted");
  assert.equal(state.stopReason, "every queued issue was handled");

  // B: two counted attempts, each rejected by the independent test run despite Tirion's claim.
  const b = state.issues["ISSUE-B"]!;
  assert.deepEqual(b.attempts.map((a) => [a.decision?.verdict, a.counted]), [["retry", true], ["reject", true]]);
  assert.deepEqual(b.attempts[0]!.decision!.failed, ["no_new_test_failures"]);
  assert.equal(b.attempts[0]!.tirion!.claim!.fixed, true, "the repairer claimed success; it was not believed");
  assert.equal(b.attempts.some((a) => a.pr), false, "rejected repairs never leave the machine");

  // C: the Pro tier hit its usage limit (not counted), the free tier then fixed it.
  const c = state.issues["ISSUE-C"]!;
  assert.deepEqual(c.attempts.map((a) => [a.tier, a.decision?.verdict, a.counted]), [["pro", "provider_retry", false], ["free", "accept", true]]);
  assert.ok(state.providers.tiers.find((t) => t.name === "pro")!.restingUntil, "the limited tier rests");

  // Repair prompts for retries carry the earlier failure.
  const bTask2 = readFileSync(join(b.attempts[1]!.evidenceDir, "task.md"), "utf8");
  assert.match(bTask2, /Attempt 1 \(retry\): 1 test\(s\) newly failing/);

  // Verified repairs: a real commit on a real branch, pushed, draft PR analysed, then marked ready.
  const a = state.issues["ISSUE-A"]!.attempts[0]!;
  assert.match(a.commit!, /^[0-9a-f]{40}$/);
  assert.equal(a.pr?.finalState, "ready");
  assert.deepEqual(world.calls.prs.map((p) => [p.number, p.state, p.isDraft]), [[1, "OPEN", false], [2, "OPEN", false]]);
  assert.ok(world.calls.comments.every((c) => c.body.startsWith("✅ **Verified.**")));
  const patch = readFileSync(join(a.evidenceDir, "repair.patch"), "utf8");
  assert.match(patch, /-    unused = 1  # BAD_A\n\+    unused = 1  # fixed/);
  assert.equal(world.calls.scans.filter((s) => s.startsWith("pr:")).length, 2);

  // Pacing: repairs were spread out, and the waits are in the log.
  const log = events(runDir);
  assert.ok(log.some((e) => e.type === "wait.started" && String(e.data.reason).startsWith("pacing")));
  const v = verifyLedger(join(runDir, "events.jsonl"));
  assert.equal(v.ok, true, v.errors.join("; "));
  const counted = Object.values(state.issues).flatMap((i) => i.attempts.filter((x) => x.counted)).map((x) => Date.parse(x.startedAt)).sort((x, y) => x - y);
  for (let i = 1; i < counted.length; i++) assert.ok(counted[i]! - counted[i - 1]! >= 600_000, "counted repairs start at least minSecondsBetweenRepairs apart");
  const [quotaRun, freeRun] = c.attempts.map((x) => Date.parse(x.startedAt));
  assert.ok(freeRun! - quotaRun! < 600_000, "after a provider failure the next tier starts without a pacing wait");
  assert.ok(v.spanSeconds >= 600 * (counted.length - 1));
  for (const type of ["run.started", "setup.step", "baseline.pinned", "queue.ranked", "attempt.started", "tirion.started", "attempt.step", "attempt.finished", "provider.status", "run.finished"]) {
    assert.ok(log.some((e) => e.type === type), `the log has ${type}`);
  }

  // The report has the three sections, in the right places.
  const md = readFileSync(reportPath, "utf8");
  const section = (title: string, next: string) => md.slice(md.indexOf(title), md.indexOf(next));
  assert.match(section("## 1. Verified fixes", "## 2."), /ISSUE-A[\s\S]*ISSUE-C|ISSUE-C[\s\S]*ISSUE-A/);
  assert.match(section("## 2. Failed or rejected repairs", "## 3."), /ISSUE-B[\s\S]*Attempt 1[\s\S]*Attempt 2/);
  assert.match(section("## 3. Unresolved work", "## Model usage"), /python:S1481.*tests\/test_service.py.*test code/);
  assert.match(md, /hash chain \*\*intact\*\*/);
  assert.ok(existsSync(join(runDir, "report.html")));
  assert.match(readFileSync(join(runDir, "report.html"), "utf8"), /<span>2<\/span>verified fixes/);

  // Observability: live status, live page, per-step timings, and metrics in the report.
  const live = JSON.parse(readFileSync(join(runDir, "status.json"), "utf8"));
  assert.equal(live.phase, "finished");
  assert.deepEqual(live.counts, { verified: 2, rejected: 1 });
  assert.ok(live.metrics.steps.some((s: { step: string; count: number }) => s.step === "repair" && s.count === 5));
  assert.equal(live.metrics.tiers.find((t: { tier: string }) => t.tier === "pro").limitHits, 1);
  assert.match(live.recent.at(-1), /run finished: every queued issue was handled/);
  assert.ok(existsSync(join(runDir, "live.html")));
  const stepEvents = log.filter((e) => e.type === "step.started" || e.type === "step.finished");
  assert.ok(stepEvents.length > 40, "every executed step is logged when it starts and when it ends");
  assert.ok(log.filter((e) => e.type === "step.finished").every((e) => typeof e.data.durationMs === "number"));
  assert.match(md, /## Run metrics[\s\S]*\| pro \| 4 \| [\s\S]*\| repair \| 5 \|/);

  // The PR description carries the evidence.
  const body = readFileSync(join(a.evidenceDir, "pr-body.md"), "utf8");
  assert.match(body, /Tirion's own account \(recorded, \*\*not\*\* used to decide\)/);
  assert.match(body, /\*\*0 newly failing\*\*/);
});

test("killed mid-repair with SIGKILL, the run resumes from Omega's journal without re-running the interrupted repair", { timeout: 180_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "oracle-crash-"));
  const child = spawn(process.execPath, [fileURLToPath(new URL("./helpers/crash-child.ts", import.meta.url)), dir], { stdio: ["ignore", "ignore", "pipe"] });
  let stderr = "";
  child.stderr.on("data", (d: Buffer) => (stderr += d.toString()));
  const runsDir = join(dir, "runs");
  const findRun = () => (existsSync(runsDir) ? readdirSync(runsDir).find((d) => d !== "repos") : undefined);
  const started = Date.now();
  for (;;) {
    const run = findRun();
    if (run && existsSync(join(runsDir, run, "events.jsonl")) && readFileSync(join(runsDir, run, "events.jsonl"), "utf8").includes('"type":"tirion.started"')) break;
    if (child.exitCode !== null) throw new Error(`the child exited early: ${stderr}`);
    if (Date.now() - started > 90_000) throw new Error(`the child never reached the repair: ${stderr}`);
    await new Promise((r) => setTimeout(r, 100));
  }
  child.kill("SIGKILL");
  await new Promise((r) => child.once("exit", r));
  const runDir = join(runsDir, findRun()!);
  const before = JSON.parse(readFileSync(join(runDir, "state.json"), "utf8")) as RunState;
  assert.equal(before.issues["ISSUE-A"]!.status, "in_progress");

  // Resume in this process, an hour later, with a repairer that works.
  const repo = createRepo(dir);
  const world = makeWorld({ "ISSUE-A": ["fix"], "ISSUE-B": ["fix"], "ISSUE-C": ["fix"] }, "2026-12-20T23:00:00.000Z");
  const lines: string[] = [];
  const { state } = await startRun({ config: worldConfig(dir, repo), resumeDir: runDir, ports: world.ports, handleSignals: false, print: () => undefined, observe: { console: (l) => lines.push(l) } });
  assert.ok(lines.some((l) => /run resumed/.test(l)), "the console shows the resume");
  assert.ok(lines.some((l) => /ISSUE-A attempt 1: interrupted/.test(l)));

  const a = state.issues["ISSUE-A"]!;
  assert.equal(a.attempts[0]!.counted, false);
  assert.match(a.attempts[0]!.interrupted!, /abandoned rather than re-run/);
  assert.equal(a.attempts[1]!.decision?.verdict, "accept");
  assert.equal(a.status, "verified");
  assert.deepEqual(world.calls.tirion.map((c) => c.issue), ["ISSUE-A", "ISSUE-B", "ISSUE-C"], "the interrupted repair was not re-sent; each issue was repaired once");
  assert.equal(world.calls.scans.includes("main"), false, "the baseline scan was replayed from the journal, not repeated");

  const v = verifyLedger(join(runDir, "events.jsonl"));
  assert.equal(v.ok, true, v.errors.join("; "));
  assert.equal(v.writers.length, 2, "two processes wrote the log: the killed one and the resumed one");
  const log = events(runDir);
  assert.ok(log.some((e) => e.type === "run.resumed"));
  assert.ok(log.some((e) => e.type === "attempt.interrupted"));
  assert.equal(state.resumes.length, 1);
});
