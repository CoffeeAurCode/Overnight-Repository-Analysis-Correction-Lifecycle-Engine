// Child process for the crash tests: starts a run in which one step never returns, so the parent can
// kill it with SIGKILL in the middle of that step: "repair" (Tirion), "baseline-scan" (setup, after
// the tests), or "verify" (the scan that checks a finished repair).
import { startRun } from "../../src/run/driver.ts";
import { createRepo, makeWorld, worldConfig } from "./world.ts";

const dir = process.argv[2]!;
const repo = createRepo(dir);
const mode = process.argv[3] ?? "repair";
const world = makeWorld({ "ISSUE-A": [mode === "repair" ? "hang" : "fix"] });
const scan = world.ports.scan;
let scans = 0;
const hangAt = { "baseline-scan": 1, verify: 3 }[mode];
world.ports.scan = async (request) => {
  scans += 1;
  if (scans === hangAt) await new Promise(() => setInterval(() => undefined, 1000));
  return scan(request);
};
await startRun({ config: worldConfig(dir, repo), ports: world.ports, skipPreflight: true, handleSignals: false, print: () => undefined, observe: { console: null } });
