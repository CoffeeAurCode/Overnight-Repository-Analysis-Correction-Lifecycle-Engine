// Runs a SonarQube analysis of a local checkout and waits until the server has processed it.
//
// "EXECUTION SUCCESS" from the scanner only means the report was uploaded. The analysis is done
// when its background task (ceTaskId, read from this run's own report-task.txt) is SUCCESS; only
// then is there an analysisId, and only an analysisId gives a trustworthy quality-gate answer.

import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { run } from "../util/proc.ts";
import type { CeTask, GateStatus, SonarClient } from "./client.ts";

export type ScanScope =
  | { kind: "main" }
  | { kind: "branch"; branch: string; target: string }
  | { kind: "pullRequest"; key: string; branch: string; base: string };

export interface ScanRequest {
  /** The checkout to analyse. */
  baseDir: string;
  projectKey: string;
  organization: string;
  hostUrl: string;
  /** Commit being analysed (recorded on the analysis as evidence). */
  revision: string;
  scope: ScanScope;
  /** Extra sonar.* properties (sources, exclusions, coverage report paths, ...). */
  properties: Record<string, string>;
  /** Folder for the scanner's output and logs (outside the checkout). */
  evidenceDir: string;
  token: string;
  timeoutSec: number;
}

export interface ScanResult {
  ok: boolean;
  ceTaskId?: string;
  analysisId?: string;
  ceStatus?: CeTask["status"];
  submittedAt?: string;
  executedAt?: string;
  gate?: GateStatus;
  /** Why the gate could not be read, when it could not (e.g. a plan without branch data). */
  gateError?: string;
  dashboardUrl?: string;
  scannerExitCode: number | null;
  durationMs: number;
  error?: string;
}

/** The analysis parameters for a request, as -D arguments. Never contains the token. */
export function scannerArgs(request: ScanRequest, metadataFile: string): string[] {
  const props: Record<string, string> = {
    "sonar.host.url": request.hostUrl,
    "sonar.organization": request.organization,
    "sonar.projectKey": request.projectKey,
    "sonar.projectBaseDir": request.baseDir,
    "sonar.scm.revision": request.revision,
    "sonar.scanner.metadataFilePath": metadataFile,
    "sonar.qualitygate.wait": "false",
    ...request.properties
  };
  const scope = request.scope;
  if (scope.kind === "branch") {
    props["sonar.branch.name"] = scope.branch;
    props["sonar.branch.target"] = scope.target;
  } else if (scope.kind === "pullRequest") {
    props["sonar.pullrequest.key"] = scope.key;
    props["sonar.pullrequest.branch"] = scope.branch;
    props["sonar.pullrequest.base"] = scope.base;
  }
  for (const key of Object.keys(props)) if (/token|login|password/i.test(key)) delete props[key];
  return Object.entries(props).map(([key, value]) => `-D${key}=${value}`);
}

/** Reads ceTaskId (and the dashboard URL) from report-task.txt. */
export function readReportTask(file: string): { ceTaskId?: string; dashboardUrl?: string } {
  if (!existsSync(file)) return {};
  const values: Record<string, string> = {};
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const at = line.indexOf("=");
    if (at > 0) values[line.slice(0, at).trim()] = line.slice(at + 1).trim();
  }
  return { ...(values.ceTaskId ? { ceTaskId: values.ceTaskId } : {}), ...(values.dashboardUrl ? { dashboardUrl: values.dashboardUrl } : {}) };
}

export function npmScannerPath(): string {
  const require = createRequire(import.meta.url);
  return join(dirname(require.resolve("@sonar/scan/package.json")), "bin", "sonar-scanner.js");
}

export async function runScan(request: ScanRequest, client: SonarClient, sleep = (ms: number) => new Promise<void>((d) => setTimeout(d, ms))): Promise<ScanResult> {
  const started = Date.now();
  const evidenceDir = resolve(request.evidenceDir);
  mkdirSync(evidenceDir, { recursive: true });
  // The scanner insists on an absolute path for its metadata file.
  const metadataFile = join(evidenceDir, "report-task.txt");
  rmSync(metadataFile, { force: true });
  const args = [npmScannerPath(), ...scannerArgs(request, metadataFile)];
  const scanner = await run(process.execPath, args, {
    cwd: request.baseDir,
    env: { ...process.env, SONAR_TOKEN: request.token },
    timeoutMs: request.timeoutSec * 1000,
    stdoutFile: join(evidenceDir, "scanner.log"),
    stderrFile: join(evidenceDir, "scanner.err.log")
  });
  const task = readReportTask(metadataFile);
  if (scanner.exitCode !== 0 || !task.ceTaskId) {
    const tail = `${scanner.stdout}\n${scanner.stderr}`.split(/\r?\n/).filter((l) => /ERROR|error/.test(l)).slice(-5).join(" | ");
    return {
      ok: false,
      scannerExitCode: scanner.exitCode,
      durationMs: Date.now() - started,
      error: scanner.spawnError ?? (scanner.timedOut ? "the scanner timed out" : `the scanner failed (exit ${scanner.exitCode}): ${tail || "see scanner.log"}`)
    };
  }
  const deadline = started + request.timeoutSec * 1000;
  let ce: CeTask | undefined;
  for (let wait = 2000; ; wait = Math.min(wait * 1.5, 15_000)) {
    ce = await client.ceTask(task.ceTaskId);
    if (ce.status === "SUCCESS" || ce.status === "FAILED" || ce.status === "CANCELED") break;
    if (Date.now() > deadline) break;
    await sleep(wait);
  }
  const base: ScanResult = {
    ok: false,
    ceTaskId: task.ceTaskId,
    ceStatus: ce.status,
    ...(ce.submittedAt ? { submittedAt: ce.submittedAt } : {}),
    ...(ce.executedAt ? { executedAt: ce.executedAt } : {}),
    ...(task.dashboardUrl ? { dashboardUrl: task.dashboardUrl } : {}),
    scannerExitCode: scanner.exitCode,
    durationMs: Date.now() - started
  };
  if (ce.componentKey && ce.componentKey !== request.projectKey) {
    return { ...base, error: `the background task belongs to ${ce.componentKey}, not ${request.projectKey}` };
  }
  if (ce.status !== "SUCCESS" || !ce.analysisId) {
    return { ...base, error: ce.status === "SUCCESS" ? "the task has no analysisId" : `the server did not finish the analysis (${ce.status}${ce.errorMessage ? `: ${ce.errorMessage}` : ""})` };
  }
  // The gate is informational (verification compares issues); a plan that refuses to show it must
  // not turn a finished analysis into a crash.
  let gate: GateStatus | undefined;
  let gateError: string | undefined;
  try {
    gate = await client.gateForAnalysis(ce.analysisId);
  } catch (error) {
    gateError = (error as Error).message.slice(0, 300);
  }
  return { ...base, ok: true, analysisId: ce.analysisId, ...(gate ? { gate } : {}), ...(gateError ? { gateError } : {}), durationMs: Date.now() - started };
}
