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

test("killed mid-repair with SIGKILL, the run resumes from Omega's journal without re-running the interrupted repair", { timeout: 180_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "oracle-crash-"));
  const runDir = await crashAt(dir, "repair", '"type":"tirion.started"');
  const before = JSON.parse(readFileSync(join(runDir, "state.json"), "utf8")) as RunState;
  assert.equal(before.issues["ISSUE-A"]!.status, "in_progress");

  const repo = createRepo(dir);
  const world = makeWorld({ "ISSUE-A": ["fix"], "ISSUE-B": ["fix"], "ISSUE-C": ["fix"] }, "2026-12-20T23:00:00.000Z");
  const lines: string[] = [];
  const { state } = await startRun({ config: worldConfig(dir, repo), resumeDir: runDir, ports: world.ports, handleSignals: false, print: () => undefined, observe: { console: (l) => lines.push(l) } });
  assert.ok(lines.some((l) => /run resumed/.test(l)));

  const a = state.issues["ISSUE-A"]!;
  assert.equal(a.attempts[0]!.counted, false);
  assert.match(a.attempts[0]!.interrupted!, /abandoned rather than re-run/);
  assert.equal(a.attempts[1]!.decision?.verdict, "accept");
  assert.equal(a.status, "verified");
  assert.deepEqual(world.calls.tirion.map((c) => c.issue), ["ISSUE-A", "ISSUE-B", "ISSUE-C"], "the interrupted repair was not re-sent");
  assert.equal(world.calls.scans.includes(`${PROJECT}@main`), false, "the baseline analyses were replayed from the journal, not repeated");
  assert.equal(world.testRuns.some((r) => r.label.startsWith("baseline")), false, "so were the baseline test runs");

  const v = verifyLedger(join(runDir, "events.jsonl"));
  assert.equal(v.ok, true, v.errors.join("; "));
  assert.equal(v.writers.length, 2);
  assert.ok(events(runDir).some((e) => e.type === "attempt.interrupted"));
});
