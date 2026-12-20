// The `oracle` command.

import { existsSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { ConfigError, loadConfig } from "./config.ts";
import { verifyLedger } from "./evidence/ledger.ts";
import { duration } from "./report/morning.ts";
import { ORACLE_VERSION, preflight, startRun, writeReport } from "./run/driver.ts";
import { loadState } from "./run/state.ts";

const HELP = `O.R.A.C.L.E ${ORACLE_VERSION}: Overnight Repository Analysis Correction Lifecycle Engine

Usage:
  oracle doctor   [--config <file>]          check everything a run needs, spending nothing
  oracle run      [--config <file>]          start a run (discover, repair, verify, decide, report)
  oracle resume   <run folder> [--config ..]  continue a run that crashed or was stopped hard
  oracle stop     <run folder>               ask a running run to finish its current step and report
  oracle report   <run folder> [--config ..]  rewrite report.md / report.html from the run's records
  oracle verify-log <run folder | events.jsonl>  recompute the evidence log's hash chain

The config defaults to ./oracle.config.json; secrets come from the environment or a .env next to it.`;

function option(args: string[], name: string): string | undefined {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
}

function positional(args: string[]): string[] {
  return args.filter((arg, i) => !arg.startsWith("--") && !args[i - 1]?.startsWith("--"));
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
      case "run": {
        const { state } = await startRun({ config: loadConfig(configPath) });
        return state.stopReason?.startsWith("preflight failed") ? 1 : 0;
      }
      case "resume": {
        const dir = positional(rest)[0];
        if (!dir) throw new ConfigError("oracle resume needs the run folder");
        await startRun({ config: loadConfig(configPath), resumeDir: resolve(dir) });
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
  main(process.argv.slice(2)).then((code) => process.exit(code));
}
