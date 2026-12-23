// The `oracle` command.

import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { ConfigError, loadConfig } from "./config.ts";
import { verifyLedger } from "./evidence/ledger.ts";
import { duration } from "./report/morning.ts";
import { canShowDashboard, Dashboard } from "./observe/dashboard.ts";
import { NightFeed } from "./observe/feed.ts";
import { ORACLE_VERSION, preflight, readEvents, startRun, writeReport, type StartOptions } from "./run/driver.ts";
import { clockOf, describeEvent } from "./observe/describe.ts";
import { renderStatusText, type LiveStatus } from "./observe/observer.ts";
import { loadState, type RunState } from "./run/state.ts";

const HELP = `O.R.A.C.L.E ${ORACLE_VERSION}: Overnight Repository Analysis Correction Lifecycle Engine

Usage:
  oracle doctor   [--config <file>]          check everything a run needs, spending nothing
  oracle run      [--config <file>] [--plain]  start a run; the terminal becomes its live dashboard
  oracle resume   [<run folder>] [--config ..]  continue a paused or crashed run where it was (default: the latest)
  oracle status   <run folder>               what a run is doing right now, in a few lines
  oracle watch    <run folder> [--plain]     the same dashboard for a run in another terminal
  oracle replay   <run folder> [--speed <n>] play a past run back in the dashboard (default 60x)
  oracle pause    [<run folder>]             pause a run from another terminal (default: the latest)
  oracle stop     <run folder>               ask a running run to finish its current fix and report
  oracle report   <run folder> [--config ..]  rewrite report.md / report.html from the run's records
  oracle verify-log <run folder | events.jsonl>  recompute the evidence log's hash chain

In the dashboard, Ctrl+P pauses: the run stops at once and "oracle resume" goes on from the same
point. Ctrl+C quits: the current fix is finished, the report is written and the run is over.

--plain prints simple log lines instead of the dashboard (--verbose adds heartbeats). That is also
what you get when the output is not a terminal, for example when it goes to a file.

The config defaults to ./oracle.config.json; secrets come from the environment or a .env next to it.`;

function option(args: string[], name: string): string | undefined {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
}

const VALUE_FLAGS = new Set(["--config", "--speed"]);
function positional(args: string[]): string[] {
  return args.filter((arg, i) => !arg.startsWith("--") && !VALUE_FLAGS.has(args[i - 1] ?? ""));
}

/** Prints a run's events as they are written, until the run finishes (or Ctrl+C). */
async function watch(dir: string, verbose: boolean): Promise<number> {
  const file = join(dir, "events.jsonl");
  let printed = 0;
  for (;;) {
    if (existsSync(file)) {
      const entries = readEvents(file);
      for (const entry of entries.slice(printed)) {
        const line = describeEvent(entry, { heartbeats: verbose });
        if (line) console.log(`${clockOf(entry.at)}  ${line}`);
        if (entry.type === "run.finished") {
          console.log(`report: ${join(dir, "report.md")}`);
          return 0;
        }
      }
      printed = entries.length;
    }
    await new Promise((done) => setTimeout(done, 1000));
  }
}

/** The newest run folder whose run never finished. Run ids start with their time, so names sort by age. */
function latestUnfinished(workDir: string): string | undefined {
  if (!existsSync(workDir)) return undefined;
  const runs = readdirSync(workDir).filter((name) => /^\d{8}-\d{6}Z-/.test(name)).sort();
  const last = runs.at(-1);
  return last && loadState(join(workDir, last, "state.json"))?.status === "running" ? join(workDir, last) : undefined;
}

const wantsDashboard = (args: string[]) => canShowDashboard() && !args.includes("--plain") && !args.includes("--verbose");

/** Runs (or resumes) a night with the dashboard on screen, or with plain lines when there is none. */
async function runNight(options: StartOptions, args: string[]): Promise<RunState> {
  if (!wantsDashboard(args)) return (await startRun({ ...options, observe: { verbose: args.includes("--verbose") } })).state;
  let dashboard: Dashboard | undefined;
  try {
    const { state } = await startRun({
      ...options,
      print: () => undefined,
      observe: {
        console: null,
        attach: ({ runDir, issue, pause }) => {
          const feed = new NightFeed({ runDir, issue });
          dashboard = new Dashboard({
            feed,
            runDir: () => runDir,
            onPause: () => pause("Ctrl+P"),
            onInterrupt: () => {
              // The run installs its own handler once there is work to finish; before that, just leave.
              if (process.listenerCount("SIGINT") > 0) process.emit("SIGINT", "SIGINT");
              else process.exit(130);
            }
          });
          dashboard.start();
          return { event: (entry) => feed.apply(entry), check: (check, at) => feed.onCheck(check, at) };
        }
      }
    });
    return state;
  } finally {
    dashboard?.close();
  }
}

/** Shows another run in the dashboard: live (speed 0) or played back `speed` times faster. */
async function follow(dir: string, speed: number): Promise<number> {
  const file = join(dir, "events.jsonl");
  if (!existsSync(file)) throw new ConfigError(`No evidence log in ${dir}`);
  let state = loadState(join(dir, "state.json"));
  const issue = (key: string) => {
    if (!state?.issues[key]) state = loadState(join(dir, "state.json"));
    return state?.issues[key];
  };
  const feed = new NightFeed({ runDir: dir, issue });
  let leave = () => {};
  const left = new Promise<"left">((done) => (leave = () => done("left")));
  // In a replay the clock runs `speed` times faster, starting from each event's own time.
  let mark = { run: Date.now(), wall: Date.now() };
  const clock = () => (speed > 0 ? mark.run + (Date.now() - mark.wall) * speed : Date.now());
  const dashboard = new Dashboard({ feed, runDir: () => dir, onInterrupt: leave, clock, watching: true });
  const pause = (ms: number) => Promise.race([left, new Promise<void>((done) => setTimeout(done, ms))]);
  dashboard.start();
  try {
    if (speed > 0) {
      const entries = readEvents(file);
      for (const [i, entry] of entries.entries()) {
        const gap = i === 0 ? 0 : Date.parse(entry.at) - Date.parse(entries[i - 1]!.at);
        if (gap > 0 && (await pause(Math.min(gap / speed, 6000))) === "left") return 0;
        mark = { run: Date.parse(entry.at), wall: Date.now() };
        feed.apply(entry);
      }
    } else {
      for (let seen = 0; !feed.finished && !feed.killed && !feed.paused; ) {
        const entries = readEvents(file);
        for (const entry of entries.slice(seen)) feed.apply(entry);
        seen = entries.length;
        if ((await pause(1000)) === "left") return 0;
      }
    }
    await pause(speed > 0 ? 5000 : 0);
    return 0;
  } finally {
    dashboard.close();
  }
}

export async function main(argv: string[]): Promise<number> {
  const [command, ...rest] = argv;
  const configPath = resolve(option(rest, "--config") ?? "oracle.config.json");
  try {
    switch (command) {
      case "doctor": {
        const checks = await preflight(loadConfig(configPath));
        for (const c of checks) console.log(`${c.ok ? "ok  " : c.fatal ? "FAIL" : "warn"} ${c.name}: ${c.detail}`);
        return checks.some((c) => !c.ok && c.fatal) ? 1 : 0;
      }
      case "status": {
        const dir = positional(rest)[0];
        const file = dir ? join(dir, "status.json") : "";
        if (!dir || !existsSync(file)) throw new ConfigError("oracle status needs a run folder that has a status.json");
        console.log(renderStatusText(JSON.parse(readFileSync(file, "utf8")) as LiveStatus));
        return 0;
      }
      case "watch": {
        const dir = positional(rest)[0];
        if (!dir) throw new ConfigError("oracle watch needs a run folder");
        return wantsDashboard(rest) ? await follow(resolve(dir), 0) : await watch(resolve(dir), rest.includes("--verbose"));
      }
      case "replay": {
        const dir = positional(rest)[0];
        if (!dir) throw new ConfigError("oracle replay needs a run folder");
        if (!canShowDashboard()) throw new ConfigError("oracle replay needs a real terminal; use `oracle watch --plain` for text");
        const speed = Number(option(rest, "--speed") ?? 60);
        if (!(speed > 0)) throw new ConfigError("--speed must be a number above 0");
        return await follow(resolve(dir), speed);
      }
      case "run": {
        const state = await runNight({ config: loadConfig(configPath) }, rest);
        return state.stopReason?.startsWith("preflight failed") ? 1 : 0;
      }
      case "resume": {
        const config = loadConfig(configPath);
        const dir = positional(rest)[0] ?? latestUnfinished(config.run.workDir);
        if (!dir) throw new ConfigError(`No unfinished run in ${config.run.workDir}`);
        await runNight({ config, resumeDir: resolve(dir) }, rest);
        return 0;
      }
      case "pause": {
        const dir = positional(rest)[0] ?? latestUnfinished(loadConfig(configPath).run.workDir);
        if (!dir || loadState(join(dir, "state.json"))?.status !== "running") throw new ConfigError("No run to pause");
        writeFileSync(join(dir, "PAUSE"), `pause requested ${new Date().toISOString()}\n`);
        console.log(`Pausing ${dir}. Go on later with: oracle resume`);
        return 0;
      }
      case "stop": {
        const dir = positional(rest)[0];
        if (!dir || !existsSync(join(dir, "state.json"))) throw new ConfigError("oracle stop needs a run folder");
        writeFileSync(join(dir, "STOP"), `stop requested ${new Date().toISOString()}\n`);
        console.log("Stop requested: the run finishes its current step, then writes its report.");
        return 0;
      }
      case "report": {
        const dir = positional(rest)[0];
        const state = dir ? loadState(join(dir, "state.json")) : undefined;
        if (!dir || !state) throw new ConfigError("oracle report needs a run folder");
        console.log(writeReport(loadConfig(configPath), resolve(dir), state));
        return 0;
      }
      case "verify-log": {
        const target = positional(rest)[0];
        if (!target) throw new ConfigError("oracle verify-log needs a run folder or an events.jsonl file");
        const file = existsSync(target) && statSync(target).isDirectory() ? join(target, "events.jsonl") : target;
        const v = verifyLedger(file);
        console.log(`${v.ok ? "INTACT" : "BROKEN"}: ${v.entries} events in ${file}`);
        console.log(`run ${v.runId ?? "?"} · ${v.firstAt ?? "?"} → ${v.lastAt ?? "?"} (${duration(v.spanSeconds)})`);
        if (v.longestGap) console.log(`longest gap between events: ${duration(v.longestGap.seconds)} after event ${v.longestGap.afterSeq}`);
        console.log(`head hash ${v.headHash} · ${v.writers.length} writing process(es)`);
        for (const error of v.errors.slice(0, 20)) console.log(`  - ${error}`);
        return v.ok ? 0 : 1;
      }
      case undefined:
      case "help":
      case "--help":
      case "-h":
        console.log(HELP);
        return 0;
      case "--version":
      case "-V":
        console.log(ORACLE_VERSION);
        return 0;
      default:
        console.error(`Unknown command "${command}".\n\n${HELP}`);
        return 2;
    }
  } catch (error) {
    if (error instanceof ConfigError) {
      console.error(error.message);
      return 2;
    }
    throw error;
  }
}

if (import.meta.main) {
  main(process.argv.slice(2))
    .then((code) => process.exit(code))
    .catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exit(1);
    });
}
