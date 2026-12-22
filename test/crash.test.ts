// Pull-the-plug tests: a real child process is killed with SIGKILL in the middle of a step, and the
// resumed run must continue from the last finished step without repeating any work before it.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { verifyLedger } from "../src/evidence/ledger.ts";
import { NightFeed } from "../src/observe/feed.ts";
import { startRun } from "../src/run/driver.ts";
import type { RunState } from "../src/run/state.ts";
import { isLiveRun, orphansOf } from "../src/util/orphans.ts";
import { createRepo, makeWorld, PROJECT, worldConfig } from "./helpers/world.ts";

const events = (runDir: string) => readFileSync(join(runDir, "events.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as { type: string; at: string; pid: number; data: Record<string, unknown> });

/** Starts a run in a child process, waits for `marker` in its log, kills it with SIGKILL, returns its folder. */
async function crashAt(dir: string, mode: string, marker: string): Promise<string> {
  const child = spawn(process.execPath, [fileURLToPath(new URL("./helpers/crash-child.ts", import.meta.url)), dir, mode], { stdio: ["ignore", "ignore", "pipe"] });
  let stderr = "";
  child.stderr.on("data", (d: Buffer) => (stderr += d.toString()));
  const runsDir = join(dir, "runs");
  const findRun = () => (existsSync(runsDir) ? readdirSync(runsDir).find((d) => d !== "repos") : undefined);
  const started = Date.now();
  for (;;) {
    const run = findRun();
    if (run && existsSync(join(runsDir, run, "events.jsonl")) && readFileSync(join(runsDir, run, "events.jsonl"), "utf8").includes(marker)) break;
    if (child.exitCode !== null) throw new Error(`the child exited early: ${stderr}`);
    if (Date.now() - started > 90_000) throw new Error(`the child never reached ${marker}: ${stderr}`);
    await new Promise((r) => setTimeout(r, 100));
  }
  child.kill("SIGKILL");
  await new Promise((r) => child.once("exit", r));
  return join(runsDir, findRun()!);
}

const resume = async (dir: string, runDir: string) => {
  const world = makeWorld({}, "2026-12-20T23:00:00.000Z");
  const { state } = await startRun({ config: worldConfig(dir, createRepo(dir)), resumeDir: runDir, ports: world.ports, handleSignals: false, print: () => undefined, observe: { console: null } });
  const v = verifyLedger(join(runDir, "events.jsonl"));
  assert.equal(v.ok, true, v.errors.join("; "));
  assert.deepEqual(["ISSUE-A", "ISSUE-B", "ISSUE-C"].map((k) => state.issues[k]?.status), ["verified", "verified", "verified"]);
  return { world, state, log: events(runDir) };
};

test("killed during setup, the run continues the same setup at the interrupted step and repeats nothing before it", { timeout: 180_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "oracle-crash-setup-"));
  const runDir = await crashAt(dir, "baseline-scan", '"step":"baseline-scan"');
  const { world, state, log } = await resume(dir, runDir);
  assert.equal(world.testRuns.some((r) => r.label.startsWith("baseline")), false, "the finished test runs are not repeated");
  assert.equal(world.calls.scans.filter((s) => s === `${PROJECT}@main`).length, 1, "only the interrupted scan runs again");
  assert.deepEqual(state.baselines.map((b) => b.epoch), ["baseline-1"], "it is the same setup, not a second one");
  const recovery = log.find((e) => e.type === "run.recovery")!;
  assert.deepEqual(recovery.data, { epoch: "baseline-1", alreadyDone: ["clone", "baseline", "baseline-worktree", "baseline-tests", "sonar-main-branch"], startingAgain: ["baseline-scan"] });
  assert.equal(log.filter((e) => e.type === "step.finished" && e.data.step === "baseline-tests").length, 1);
});

test("killed while a finished repair was being checked, the run checks it again without paying for a new repair", { timeout: 180_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "oracle-crash-verify-"));
  const runDir = await crashAt(dir, "verify", '"scope":"attempt","step":"verify"');
  const { world, state, log } = await resume(dir, runDir);
  assert.deepEqual(world.calls.tirion.map((c) => c.issue), ["ISSUE-B", "ISSUE-C"], "Tirion is not called again for ISSUE-A");
  assert.equal(state.issues["ISSUE-A"]!.attempts.length, 1);
  assert.equal(world.testRuns.filter((r) => r.label === "repair").length, 2, "nor are its tests run again");
  const resumed = log.find((e) => e.type === "attempt.resumed")!;
  assert.deepEqual([resumed.data.takeOver, (resumed.data.alreadyDone as string[]).includes("repair")], [["verify"], true]);
});

test("killed after the planning team answered, the resumed run replays the work order and asks the team nothing again", { timeout: 180_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "oracle-crash-triage-"));
  const runDir = await crashAt(dir, "triage", '"type":"tirion.started"');
  const { ORDER, traceOf } = await import("./helpers/team.ts");
  const world = makeWorld({}, "2026-12-20T23:00:00.000Z");
  const asked: string[] = [];
  world.ports.team.prepare = async (finding) => {
    asked.push(finding.task.issueKey);
    return { kind: "work_order", order: ORDER, trace: traceOf(["scout"]) };
  };
  const { state } = await startRun({ config: worldConfig(dir, createRepo(dir)), resumeDir: runDir, ports: world.ports, handleSignals: false, print: () => undefined, observe: { console: null } });
  assert.equal(asked.includes("ISSUE-A"), false, "the team is not asked again for the interrupted attempt");
  assert.deepEqual(asked, ["ISSUE-B", "ISSUE-C"], "only the issues that had not started are triaged");
  const a = state.issues["ISSUE-A"]!;
  assert.equal(a.status, "verified");
  assert.equal(a.attempts.length, 1);
  assert.deepEqual(a.attempts[0]!.team?.triage?.order, ORDER);
  assert.match(readFileSync(join(a.attempts[0]!.evidenceDir, "task.md"), "utf8"), /Work order from the planning team/, "the replayed order reached Tirion's prompt");
  const log = events(runDir);
  assert.equal(log.filter((e) => e.type === "step.finished" && e.data.step === "triage" && e.data.issue === "ISSUE-A").length, 1);
  assert.equal(log.filter((e) => e.type === "agent.turn" && e.data.issue === "ISSUE-A" && e.data.step === "triage").length, 3, "the three turns the child's team took are logged once; the resumed run replayed instead of asking");
  assert.equal(verifyLedger(join(runDir, "events.jsonl")).ok, true);
});

test("killed in the middle of a team call, the step is asked again after the resume, and the dashboard shows the agent as cut off", { timeout: 180_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "oracle-crash-team-"));
  const runDir = await crashAt(dir, "team", '"type":"agent.started"');
  const { world, log } = await resume(dir, runDir);
  assert.equal(world.calls.team.prepare.filter((key) => key === "ISSUE-A").length, 1, "the interrupted triage is asked again, like any step that did not finish");
  const triage = log.filter((e) => e.type.startsWith("agent.") && e.data.issue === "ISSUE-A" && e.data.step === "triage").map((e) => e.type);
  assert.deepEqual(triage, ["agent.started", "agent.unavailable"], "the child's start stays in the log as it happened; the resumed call is a call of its own");
  const feed = new NightFeed({ runDir, now: () => Date.parse(log.at(-1)!.at) });
  for (const e of log) feed.apply({ type: e.type, at: e.at, data: e.data as never });
  const lines = feed.items.flatMap((item) => item.lines).filter((line) => line.step?.startsWith("agent:"));
  assert.deepEqual(lines.map((l) => [l.tone, l.text]), [["warn", "Cut off here: Scout is working"]], "the agent that never finished its turn is cut off, not left spinning");
});

test("a crash between pinning a baseline and building its queue loses no work", { timeout: 180_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "oracle-crash-queue-"));
  const runDir = await crashAt(dir, "repair", '"type":"tirion.started"');
  const path = join(runDir, "state.json");
  const state = JSON.parse(readFileSync(path, "utf8"));
  Object.assign(state, { queue: [], issues: {}, deferred: [] });
  delete state.queueEpoch;
  writeFileSync(path, JSON.stringify(state));
  await resume(dir, runDir);
});

test("leftover processes are matched by the run's own folders only", () => {
  const id = "20261222-103720Z-efy9";
  const list = [
    { pid: 11, command: `C:/envs/python.exe -m pytest --junitxml=C:\\runs\\${id}\\baselines\\baseline-1\\x.xml` },
    { pid: 12, command: `node bin/oracle.mjs resume runs/${id}` },
    { pid: 13, command: `powershell.exe -Command cat runs/${id}/attempts/a.log` },
    { pid: 14, command: "python.exe -m pytest --junitxml=C:\\runs\\20261222-000000Z-aaaa\\baselines\\x.xml" }
  ];
  assert.deepEqual(orphansOf(id, list).map((p) => p.pid), [11]);
  assert.equal(isLiveRun(12, list), true);
  assert.equal(isLiveRun(14, list), false, "a reused process number is not a running O.R.A.C.L.E");
});

/** Runs the child until it pauses itself (Ctrl+P) in the middle of a step; returns the run's folder. */
async function pauseAt(dir: string, mode: string): Promise<string> {
  const child = spawn(process.execPath, [fileURLToPath(new URL("./helpers/crash-child.ts", import.meta.url)), dir, mode, "pause"], { stdio: ["ignore", "ignore", "pipe"] });
  let stderr = "";
  child.stderr.on("data", (d: Buffer) => (stderr += d.toString()));
  const code = await new Promise((done) => child.once("exit", done));
  assert.equal(code, 0, stderr);
  return join(dir, "runs", readdirSync(join(dir, "runs")).find((d) => d !== "repos")!);
}

test("killed mid-repair with SIGKILL, the same attempt goes on in the same Tirion session with its edits kept", { timeout: 180_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "oracle-crash-"));
  const runDir = await crashAt(dir, "repair", '"type":"tirion.started"');
  const { world, state, log } = await resume(dir, runDir);
  assert.deepEqual(world.calls.tirion.map((c) => [c.issue, c.resume]), [["ISSUE-A", true], ["ISSUE-B", false], ["ISSUE-C", false]]);
  const a = state.issues["ISSUE-A"]!;
  assert.deepEqual([a.attempts.length, a.attempts[0]!.counted, a.attempts[0]!.tirion?.continued], [1, true, 1], "no new attempt, and nothing planned again");
  assert.match(readFileSync(join(a.attempts[0]!.evidenceDir, "repair.patch"), "utf8"), /half of the fix/, "what was written before the crash is part of the fix");
  assert.equal(log.filter((e) => e.type === "step.finished" && e.data.step === "plan" && e.data.issue === "ISSUE-A").length, 1);
  assert.equal(state.pauses![0]!.kind, "crash");
  assert.equal(verifyLedger(join(runDir, "events.jsonl")).writers.length, 2);
});

test("Ctrl+P in the middle of a fix pauses at once, and resume continues that fix; paused time is not working time", { timeout: 180_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "oracle-pause-"));
  const runDir = await pauseAt(dir, "repair");
  const before = JSON.parse(readFileSync(join(runDir, "state.json"), "utf8")) as RunState;
  assert.equal(before.status, "running", "a paused run is not a finished one");
  assert.equal(existsSync(join(runDir, "report.md")), false);
  const paused = events(runDir).at(-1)!;
  assert.equal(paused.type, "run.paused");
  const during = paused.data.during as Record<string, unknown>;
  assert.deepEqual([during.step, during.issue, during.file, during.agent], ["repair", "ISSUE-A", "app/service.py", { reads: 1, edits: 1, files: ["app/service.py"], midEdit: true }], "an edit that had only started is not counted as made");

  const { world, state, log } = await resume(dir, runDir);
  assert.deepEqual(world.calls.tirion[0], { issue: "ISSUE-A", tier: "pro", behaviour: "fix", resume: true });
  assert.equal(world.testRuns.some((r) => r.label.startsWith("baseline")), false);
  const back = log.find((e) => e.type === "run.resumed")!;
  assert.equal(back.data.how, "pause");
  assert.deepEqual(back.data.during, during);
  assert.equal(Date.parse(state.deadline) - Date.parse(before.deadline), Date.parse(back.at) - Date.parse(paused.at), "the deadline moves by exactly the time away");
  assert.deepEqual(log.find((e) => e.type === "tirion.resumed")!.data.before, during.agent);
  assert.match(readFileSync(join(runDir, "report.md"), "utf8"), /## Pauses[\s\S]*paused by a person \| app\/service.py: Tirion was writing the fix \(read 1 file, made 1 edit, was in the middle of another edit\)/);
  assert.match(readFileSync(join(runDir, "report.html"), "utf8"), /Paused 1 time/);
});

test("paused in the second baseline test round, only that round starts again", { timeout: 180_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "oracle-pause-round-"));
  const runDir = await pauseAt(dir, "round-2");
  const { world, state, log } = await resume(dir, runDir);
  assert.deepEqual(world.testRuns.filter((r) => r.label.startsWith("baseline")).map((r) => r.label), ["baseline-2"]);
  assert.equal(state.baseline?.tests?.runs, 2, "both rounds count");
  const during = log.find((e) => e.type === "run.paused")!.data.during as Record<string, unknown>;
  assert.deepEqual([during.step, during.round, during.percent], ["baseline-tests", 2, 35]);
});
