// Child process for the crash test: starts a run whose first repair never returns, so the parent
// can kill it with SIGKILL in the middle of a Tirion step.
import { startRun } from "../../src/run/driver.ts";
import { createRepo, makeWorld, worldConfig } from "./world.ts";

const dir = process.argv[2]!;
const repo = createRepo(dir);
const world = makeWorld({ "ISSUE-A": ["hang"] });
await startRun({ config: worldConfig(dir, repo), ports: world.ports, skipPreflight: true, handleSignals: false, print: () => undefined, observe: { console: null } });
