// Runs a whole night: preflight → discover → repair loop → close out → report, with stop handling
// (Ctrl+C or a STOP file in the run folder) and resume after a crash.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { OracleConfig } from "../config.ts";
import { ConfigError, prRepoOf } from "../config.ts";
import { Ledger, Redactor, verifyLedger, type LedgerEntry } from "../evidence/ledger.ts";
import { computeMetrics } from "../observe/metrics.ts";
import { RunObserver } from "../observe/observer.ts";
import { ghStatus, repoVisibility } from "../github.ts";
import { gitVersion } from "../git.ts";
import { initialProviderState, reconcileProviderState } from "../repair/providers.ts";
import { tirionVersion } from "../repair/tirion.ts";
import { renderMarkdown } from "../report/morning.ts";
import { renderHtml } from "../report/page.ts";
import { SonarClient } from "../sonar/client.ts";
import { stableStringify, toJson } from "../util/json.ts";
import { keepAwake } from "../util/awake.ts";
import { endProcessTree, isLiveRun, listProcesses, orphansOf, type ProcessInfo } from "../util/orphans.ts";
import { run as runProcess } from "../util/proc.ts";
import { closeOut, DurableJournal, logRecovery, mergeQueue, nextBaselineEpoch, openSetupEpoch, pinBaseline, recordBaseline, repairLoop, type RunContext } from "./night.ts";
import { realPorts, type Ports } from "./ports.ts";
import { loadState, newRunId, saveState, type IssueRecord, type RunState } from "./state.ts";

export const ORACLE_VERSION = "0.1.0";

/** What a pinned baseline already has, for the note a resumed run leaves. */
const SETUP_DONE = ["clone", "baseline-tests", "baseline-scan", "verify-baseline", "issues", "prioritise"];

export interface Check {
  name: string;
  ok: boolean;
  detail: string;
  /** A failed fatal check stops the run before it starts. */
  fatal: boolean;
}

/** Preflight: everything a run needs, checked before any work or model quota is spent. */
export async function preflight(config: OracleConfig, env: NodeJS.ProcessEnv = process.env, onCheck?: (check: Check) => void): Promise<Check[]> {
  const checks: Check[] = [];
  const add = (name: string, ok: boolean, detail: string, fatal = true) => {
    const check = { name, ok, detail, fatal };
    checks.push(check);
    onCheck?.(check);
  };
  const [major = 0, minor = 0] = process.versions.node.split(".").map(Number);
  add("Node.js >= 22.18", major > 22 || (major === 22 && minor >= 18), `node ${process.versions.node}`);
  const gitV = await gitVersion();
  add("git", Boolean(gitV), gitV ?? "git not found on PATH");
  const gh = await ghStatus();
  add("GitHub CLI", gh.installed && gh.authenticated, !gh.installed ? "gh not found: install https://cli.github.com" : !gh.authenticated ? "gh is not signed in: run `gh auth login` and `gh auth setup-git`" : gh.version ?? "ok");
  if (gh.authenticated) {
    const target = await repoVisibility(config.target.repo);
    add("target repo is public", target.exists && target.isPrivate === false, !target.exists ? `cannot see ${config.target.repo}` : target.isPrivate ? `${config.target.repo} is private; the SonarQube OSS plan and O.R.A.C.L.E only handle public repos` : `${config.target.repo} (default branch ${target.defaultBranch})`);
    const prRepo = prRepoOf(config);
    const pr = prRepo === config.target.repo ? target : await repoVisibility(prRepo);
    add("can push to the PR repo", pr.exists && pr.canPush === true, pr.exists ? (pr.canPush ? `${prRepo}: write access` : `${prRepo}: no write access; PRs only go to repos you own, maintain or forked`) : `cannot see ${prRepo}`);
    if (prRepo !== config.target.repo) add("fork is in sync", true, `PRs go to the fork ${prRepo}; keep its ${config.target.baseBranch} in sync with ${config.target.repo} (gh repo sync ${prRepo}) so a PR contains only the repair`, false);
  }
  const tv = await tirionVersion(config.tirion.binary);
  add("Tirion", Boolean(tv), tv ?? `${config.tirion.binary} not found: install from https://tirioncode.com or set tirion.binary`);
  if (tv) {
    const list = await runProcess(config.tirion.binary, ["providers", "list"], { timeoutMs: 60_000 });
    for (const profile of [...new Set(config.tirion.providers.map((t) => t.providerProfile))]) {
      const line = list.stdout.split(/\r?\n/).find((l) => l.trim().startsWith(`${profile} `) || l.trim().startsWith(`${profile}\t`));
      const ready = Boolean(line && /\+\s*ok/.test(line));
      const firstTier = config.tirion.providers.find((t) => t.providerProfile === profile) === config.tirion.providers[0];
      add(`Tirion provider ${profile}`, ready, ready ? line!.trim().replace(/\s+/g, " ") : `not configured in Tirion: run \`tirion auth set ${profile}\` or \`tirion auth login\``, firstTier);
    }
  }
  const token = env.SONAR_TOKEN;
  add("SONAR_TOKEN", Boolean(token), token ? "set (value not shown)" : "missing: put SONAR_TOKEN in .env next to the config");
  if (token) {
    const client = new SonarClient({ hostUrl: config.sonar.hostUrl, organization: config.sonar.organization, token });
    try {
      const valid = await client.get<{ valid: boolean }>("authentication/validate", {});
      add("SonarQube token is valid", valid.valid, valid.valid ? config.sonar.hostUrl : "the token was rejected");
      const project = await client.get<{ components?: { key: string; visibility?: string }[] }>("projects/search", { organization: config.sonar.organization, projects: config.sonar.projectKey });
      const found = project.components?.find((c) => c.key === config.sonar.projectKey);
      add("SonarQube project", Boolean(found), found ? `${config.sonar.projectKey} (${found.visibility ?? "?"}); automatic analysis must be OFF for scans to work` : `${config.sonar.projectKey} not found in ${config.sonar.organization}: create it (Analysis Method: manual/CI)`);
      const verify = await client.get<{ components?: { key: string; visibility?: string }[] }>("projects/search", { organization: config.sonar.organization, projects: config.sonar.verifyProjectKey });
      const vp = verify.components?.find((c) => c.key === config.sonar.verifyProjectKey);
      add(
        "verification project",
        !vp || vp.visibility === "public",
        vp ? `${vp.key} (${vp.visibility ?? "?"})${vp.visibility === "public" ? "" : ": must be public"}` : `${config.sonar.verifyProjectKey} will be created as a public project on first use`,
        Boolean(vp && vp.visibility !== "public")
      );
    } catch (error) {
      add("SonarQube reachable", false, (error as Error).message);
    }
  }
  add("tests configured", config.tests.command.length > 0, config.tests.command.length > 0 ? config.tests.command.join(" ") : "no tests.command: repairs can be checked by SonarQube only, so every one needs human review", false);
  return checks;
}

export function configFingerprint(config: OracleConfig): string {
  return createHash("sha256").update(stableStringify(config)).digest("hex").slice(0, 16);
}

export interface StartOptions {
  config: OracleConfig;
  /** Resume this run folder instead of starting a new run. */
  resumeDir?: string;
  ports?: Ports;
  print?: (message: string) => void;
  skipPreflight?: boolean;
  /** Install SIGINT/SIGTERM handlers (off in tests). */
  handleSignals?: boolean;
  /** Live console lines (default: stdout; null for silence) and whether heartbeats are echoed. */
  observe?: {
    console?: ((line: string) => void) | null;
    verbose?: boolean;
    /** Called once the run folder is known; the returned view sees every event and preflight check. */
    attach?: (run: { runDir: string; issue: (key: string) => IssueRecord | undefined }) => RunView;
  };
}

/** A read-only view of a run (the terminal dashboard). Its errors never reach the run. */
export interface RunView {
  event(entry: LedgerEntry): void;
  check(check: Check, at: string): void;
}

export async function startRun(options: StartOptions): Promise<{ runDir: string; state: RunState; reportPath: string }> {
  const { config } = options;
  const print = options.print ?? ((m: string) => console.log(m));
  const token = process.env.SONAR_TOKEN ?? "";
  const resuming = Boolean(options.resumeDir);
  const now = () => (options.ports ? options.ports.now() : new Date());

  let runDir: string;
  let state: RunState;
  let orphans: ProcessInfo[] = [];
  if (options.resumeDir) {
    runDir = options.resumeDir;
    const loaded = loadState(join(runDir, "state.json"));
    if (!loaded) throw new Error(`No run state in ${runDir}`);
    if (loaded.status === "finished") throw new Error(`Run ${loaded.runId} already finished; its report is in ${runDir}`);
    if (!options.ports) {
      const processes = listProcesses();
      const events = existsSync(join(runDir, "events.jsonl")) ? readEvents(join(runDir, "events.jsonl")) : [];
      const writer = events.at(-1)?.pid;
      if (writer && isLiveRun(writer, processes)) throw new ConfigError(`Run ${loaded.runId} is still going (process ${writer}). Stop it first, or follow it with: oracle watch`);
      orphans = orphansOf(loaded.runId, processes);
      for (const p of orphans) endProcessTree(p.pid);
    }
    state = loaded;
    state.baselines ??= [];
    state.resumes.push(now().toISOString());
    state.providers = reconcileProviderState(state.providers, config.tirion.providers);
  } else {
    const runId = newRunId(now());
    runDir = join(config.run.workDir, runId);
    mkdirSync(runDir, { recursive: true });
    const started = now();
    state = {
      format: "oracle-run-state/v1",
      runId,
      startedAt: started.toISOString(),
      deadline: new Date(started.getTime() + config.run.durationHours * 3600_000).toISOString(),
      status: "running",
      configFingerprint: configFingerprint(config),
      environment: {},
      target: { repo: config.target.repo, prRepo: prRepoOf(config), baseBranch: config.target.baseBranch, projectKey: config.sonar.projectKey },
      baselines: [],
      queue: [],
      issues: {},
      deferred: [],
      providers: initialProviderState(config.tirion.providers),
      resumes: []
    };
  }
  const statePath = join(runDir, "state.json");
  const eventsPath = join(runDir, "events.jsonl");
  const observer = new RunObserver({
    runDir,
    runId: state.runId,
    heartbeatSeconds: config.run.heartbeatSeconds,
    getState: () => state,
    ...(options.observe?.console !== undefined ? { console: options.observe.console } : {}),
    ...(options.observe?.verbose ? { verboseConsole: true } : {})
  });
  const view = options.observe?.attach?.({ runDir, issue: (key) => state.issues[key] });
  const safely = (fn: () => void) => {
    try {
      fn();
    } catch {
      // A view must never break the run.
    }
  };
  if (existsSync(eventsPath)) {
    const past = readEvents(eventsPath);
    observer.replay(past);
    if (view) safely(() => past.forEach((entry) => view.event(entry)));
  }
  const ledger = Ledger.open(eventsPath, {
    runId: state.runId,
    redactor: Redactor.fromEnv(["SONAR_TOKEN", "GITHUB_TOKEN", "GH_TOKEN"]),
    onAppend: (entry) => {
      observer.onEvent(entry);
      if (view) safely(() => view.event(entry));
    },
    ...(options.ports ? { now: options.ports.now } : {})
  });
  const awake = options.handleSignals === false ? { method: "not requested", release() {} } : keepAwake();

  const environment = {
    oracle: ORACLE_VERSION,
    node: process.versions.node,
    platform: `${process.platform} ${process.arch}`,
    tirion: options.ports ? "stand-in" : await tirionVersion(config.tirion.binary),
    git: options.ports ? "stand-in" : await gitVersion(),
    omegaCore: "1.5.0",
    keepAwake: awake.method
  };
  state.environment = environment;
  saveState(statePath, state);
  ledger.append(resuming ? "run.resumed" : "run.started", {
    runId: state.runId,
    deadline: state.deadline,
    target: toJson(state.target),
    environment: toJson(environment),
    configFingerprint: state.configFingerprint,
    config: toJson({ run: config.run, selection: config.selection, tests: config.tests, tirion: { ...config.tirion, providers: config.tirion.providers }, sonar: { ...config.sonar } })
  });
  if (orphans.length > 0) ledger.append("run.orphans_ended", { count: orphans.length, pids: orphans.map((p) => p.pid) });
  print(`${resuming ? "resuming" : "starting"} run ${state.runId} in ${runDir} (until ${state.deadline})`);

  if (!options.skipPreflight && !resuming) {
    const checks = await preflight(config, process.env, (check) => view && safely(() => view.check(check, now().toISOString())));
    ledger.append("preflight", toJson(checks));
    for (const c of checks) print(`${c.ok ? "ok  " : c.fatal ? "FAIL" : "warn"} ${c.name}: ${c.detail}`);
    const fatal = checks.filter((c) => !c.ok && c.fatal);
    if (fatal.length > 0) {
      state.status = "finished";
      state.stopReason = `preflight failed: ${fatal.map((c) => c.name).join(", ")}`;
      state.finishedAt = now().toISOString();
      saveState(statePath, state);
      ledger.append("run.finished", { stopReason: state.stopReason });
      ledger.close();
      awake.release();
      const reportPath = writeReport(config, runDir, state);
      return { runDir, state, reportPath };
    }
  }

  const ports = options.ports ?? realPorts(config, new SonarClient({ hostUrl: config.sonar.hostUrl, organization: config.sonar.organization, token }), token);
  const ctx: RunContext = { config, runDir, ledger, state, statePath, ports, token, stop: { requested: false }, print };

  const stopFile = join(runDir, "STOP");
  const stopWatch = setInterval(() => {
    if (!ctx.stop.requested && existsSync(stopFile)) {
      ctx.stop.requested = true;
      ctx.stop.reason = "a STOP file was created";
      ledger.append("run.stop_requested", { by: "STOP file" });
    }
  }, 5000);
  stopWatch.unref?.();
  let interrupts = 0;
  const onSignal = (signal: string) => {
    interrupts += 1;
    if (interrupts > 1) {
      ledger.append("run.killed", { signal, note: "second interrupt: exiting now; `oracle resume` continues from the journal" });
      process.exit(130);
    }
    ctx.stop.requested = true;
    ctx.stop.reason = `it was interrupted (${signal})`;
    ledger.append("run.stop_requested", { by: signal, note: "finishing the current step, then writing the report; interrupt again to exit at once" });
    print("stopping after the current step (interrupt again to exit immediately)");
  };
  // The terminal window was closed: there is no time to finish a step, so leave a clean record.
  const onHangup = () => {
    ledger.append("run.killed", { signal: "SIGHUP", note: "the terminal was closed; `oracle resume` continues from the journal" });
    process.exit(129);
  };
  if (options.handleSignals !== false) {
    process.on("SIGHUP", onHangup);
    process.on("SIGINT", onSignal);
    process.on("SIGTERM", onSignal);
  }

  const journal = new DurableJournal(join(runDir, "journal.jsonl"));
  try {
    // A new run pins baseline-1. A resumed run replays its newest pinned baseline from the journal;
    // a setup that was cut short continues at the step that was running.
    const pinned = state.baselines.at(-1)?.epoch;
    const open = resuming ? await openSetupEpoch(journal, state) : undefined;
    let baseline;
    if (pinned) {
      baseline = await pinBaseline(ctx, journal, pinned);
      if (resuming) logRecovery(ctx, { epoch: pinned, done: SETUP_DONE, interrupted: [] });
      if (open) delete state.lastSyncAt; // the newer commit's setup continues straight away
    } else {
      if (open) logRecovery(ctx, open);
      baseline = await pinBaseline(ctx, journal, open?.epoch ?? (await nextBaselineEpoch(journal)), open?.interrupted);
    }
    recordBaseline(ctx, baseline);
    // Runs from before queueEpoch existed have a queue whenever it was built.
    if (state.queueEpoch ? state.queueEpoch !== baseline.epoch : state.queue.length + state.deferred.length === 0) mergeQueue(ctx, baseline);
    print(`baseline ${baseline.commit.sha.slice(0, 12)}: ${baseline.issues.length} open issues, ${state.queue.length} queued, ${state.deferred.length} deferred`);
    await ports.github.ensureLabels(prRepoOf(config), config.github.labels).catch(() => undefined);
    await repairLoop(ctx, journal, baseline);
    if (!ctx.stop.requested) ctx.stop.reason = "every queued issue was handled";
  } catch (error) {
    ctx.stop.reason = `of an error: ${(error as Error).message}`;
    ledger.append("run.error", { message: (error as Error).message });
    print(`error: ${(error as Error).message}`);
  } finally {
    clearInterval(stopWatch);
    if (options.handleSignals !== false) {
      process.off("SIGHUP", onHangup);
      process.off("SIGINT", onSignal);
      process.off("SIGTERM", onSignal);
    }
  }

  const reason = ctx.stop.reason ?? "the run ended";
  closeOut(ctx, `not reached: the run stopped because ${reason}`);
  state.status = "finished";
  state.stopReason = reason;
  state.finishedAt = now().toISOString();
  saveState(statePath, state);
  const counts = Object.values(state.issues).reduce<Record<string, number>>((acc, i) => ((acc[i.status] = (acc[i.status] ?? 0) + 1), acc), {});
  ledger.append("run.finished", { stopReason: reason, counts, deferred: state.deferred.length });
  ledger.close();
  awake.release();
  const reportPath = writeReport(config, runDir, state);
  print(`report: ${reportPath}`);
  return { runDir, state, reportPath };
}

/** Every complete, parseable line of an evidence log (a torn last line is skipped). */
export function readEvents(path: string): LedgerEntry[] {
  const out: LedgerEntry[] = [];
  for (const line of readFileSync(path, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      out.push(JSON.parse(line) as LedgerEntry);
    } catch {
      // an incomplete line from a crash; Ledger.open quarantines it
    }
  }
  return out;
}

/** Writes report.md and report.html from the state and the verified evidence log. */
export function writeReport(config: OracleConfig, runDir: string, state: RunState): string {
  const ledgerPath = join(runDir, "events.jsonl");
  const verification = existsSync(ledgerPath) ? verifyLedger(ledgerPath) : { ok: false, entries: 0, headHash: "", spanSeconds: 0, writers: [], errors: ["no evidence log"] };
  const metrics = existsSync(ledgerPath) ? computeMetrics(readEvents(ledgerPath)) : undefined;
  const input = { state, ledger: verification, ledgerPath, sonarHost: config.sonar.hostUrl, generatedAt: new Date().toISOString(), ...(metrics ? { metrics } : {}) };
  const md = join(runDir, "report.md");
  writeFileSync(md, renderMarkdown(input), "utf8");
  writeFileSync(join(runDir, "report.html"), renderHtml(input), "utf8");
  return md;
}
