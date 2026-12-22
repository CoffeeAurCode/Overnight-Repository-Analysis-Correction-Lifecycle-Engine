// Child process for the crash and pause tests: starts a run in which one step never returns, so it
// can be killed (or can pause itself) in the middle of that step: "repair" (Tirion), "baseline-scan"
// (setup, after the tests), "round-2" (the second baseline test run), or "verify" (the scan that
// checks a finished repair), or "team" (the planning team, after its first agent started). With a second argument "pause" it is paused there.
import { appendFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startRun } from "../../src/run/driver.ts";
import { ORDER, traceOf } from "./team.ts";
import { createRepo, makeWorld, worldConfig } from "./world.ts";

const dir = process.argv[2]!;
const mode = process.argv[3] ?? "repair";
const pause = process.argv[4] === "pause";
const repo = createRepo(dir);
const world = makeWorld({});
let pauseRun: (by: string) => void = () => undefined;
const hang = async () => {
  if (pause) setTimeout(() => pauseRun("Ctrl+P"), 50);
  await new Promise(() => setInterval(() => undefined, 1000));
};
// "team": the planning team's Scout has started its turn and the call never ends: the crash comes in the middle of `triage`.
if (mode === "team") {
  world.ports.team.prepare = async (_finding, onEvent) => {
    await onEvent?.({ type: "agent.started", agent: "scout", model: "groq:test/scout" });
    return hang().then(() => ({ kind: "unavailable" as const, reason: "unreachable", trace: traceOf([]) }));
  };
}
// "triage": the planning team answers with a work order, and Tirion hangs right after it: the crash comes after `triage` is journaled.
if (mode === "triage") world.ports.team.prepare = async (finding) => ({ kind: "work_order", order: ORDER, trace: traceOf(["scout", "planner", "engineer"]) });
const { scan, tests, tirion } = world.ports;
let scans = 0;
const hangAt = { "baseline-scan": 1, verify: 3 }[mode];
world.ports.scan = async (request) => {
  scans += 1;
  if (scans === hangAt) await hang();
  return scan(request);
};
world.ports.tests = async (options) => {
  if (mode === "round-2" && options.label === "baseline-2") {
    writeFileSync(join(options.evidenceDir, "baseline-2-tests.log"), "..... [ 35%]\n");
    await hang();
  }
  return tests(options);
};
world.ports.tirion = async (request) => {
  if (mode === "triage") await hang();
  if (mode !== "repair") return tirion(request);
  // Half way: one file read, one edit made, and then nothing.
  let id = 0;
  const say = (type: string, data: unknown) => appendFileSync(join(request.attemptDir, "tirion-events.jsonl"), `${JSON.stringify({ type, data })}\n`);
  const call = (name: string, args: unknown, finished = true) => {
    say("tool_call_started", { call_id: String(++id), name, arguments: args });
    if (finished) say("tool_call_completed", { call_id: String(id), status: "Success" });
  };
  call("read_slice", { path: "app/service.py" });
  call("apply_patch", { operations: [{ path: "app/service.py", search: "a", replace: "b" }] });
  appendFileSync(join(request.worktree, "app", "service.py"), "# half of the fix\n");
  call("apply_patch", { operations: [{ path: "app/extra.py", search: "a", replace: "b" }] }, false);
  await hang();
  throw new Error("unreachable");
};
await startRun({ config: worldConfig(dir, repo), ports: world.ports, skipPreflight: true, handleSignals: false, print: () => undefined, observe: { console: null, attach: (run) => ((pauseRun = run.pause), { event() {}, check() {} }) } });
