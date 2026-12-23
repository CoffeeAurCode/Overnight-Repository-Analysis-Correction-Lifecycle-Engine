// Runs a whole night: preflight → discover → repair loop → close out → report, with stop handling
// (Ctrl+C or a STOP file in the run folder) and resume after a crash.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
import { checkClaude, CLAUDE_VENDOR, vendorOf } from "../agents/index.ts";
import type { ClaudeOptions } from "../agents/claude-code.ts";
import { renderMarkdown } from "../report/morning.ts";
import { renderHtml } from "../report/page.ts";
import { SonarClient } from "../sonar/client.ts";
import { stableStringify, toJson } from "../util/json.ts";
import { keepAwake } from "../util/awake.ts";
import { endProcessTree, isLiveRun, listProcesses, orphansOf, type ProcessInfo } from "../util/orphans.ts";
import { run as runProcess } from "../util/proc.ts";
import { duringText, lastActiveStep, pausedSeconds, progressOf, type During } from "./progress.ts";
import { CAN_PAUSE_DURING, closeOut, DurableJournal, logRecovery, mergeQueue, nextBaselineEpoch, openSetupEpoch, pinBaseline, recordBaseline, repairLoop, type RunContext } from "./night.ts";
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

const GROQ_MODELS_URL = "https://api.groq.com/openai/v1/models";

async function checkGroq(env: NodeJS.ProcessEnv, fetchImpl: typeof fetch, alsoClaude: boolean): Promise<{ ok: boolean; detail: string }> {
  const ended = alsoClaude ? "the Groq models are skipped" : "the run goes on without the agent team";
  const key = env.GROQ_API_KEY;
  if (!key) return { ok: false, detail: `GROQ_API_KEY is not set: ${ended}` };
  try {
    const response = await fetchImpl(GROQ_MODELS_URL, { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(10_000) });
    if (response.status === 401 || response.status === 403) return { ok: false, detail: `Groq rejected GROQ_API_KEY (HTTP ${response.status}): ${ended}` };
    if (!response.ok) return { ok: false, detail: `Groq answered HTTP ${response.status} when listing models: the agent team may be unavailable` };
    const body = (await response.json().catch(() => undefined)) as { data?: unknown } | undefined;
    const count = Array.isArray(body?.data) ? body.data.length : undefined;
    return { ok: true, detail: `Groq accepts GROQ_API_KEY${count !== undefined ? ` (${count} models listed)` : ""}` };
  } catch (error) {
    const why = (error as { name?: string }).name === "TimeoutError" ? "no answer within 10 s" : "it could not be reached";
    return { ok: false, detail: `Groq ${why}: ${alsoClaude ? "the Groq models are skipped" : "the run goes on without the agent team"} if it stays down` };
  }
}

/**
 * The agent team's one preflight check (never fatal: without the team a run works as before). It looks only
 * at the vendors the configured chains name. Groq: its model list with the key, which costs no chat request,
 * within 10 s; the key is sent in a header and appears in no message. Claude: `claude --version` and
 * `claude auth status`, which cost no model request; the account's details are not printed.
 */
export async function checkAgentTeam(config: OracleConfig, env: NodeJS.ProcessEnv = process.env, fetchImpl: typeof fetch = fetch, claude: ClaudeOptions = {}): Promise<Check> {
  const check = (ok: boolean, detail: string): Check => ({ name: "agent team", ok, detail, fatal: false });
  if (!config.agents.enabled) return check(true, "switched off (agents.enabled is false)");
  const vendors = new Set(Object.values(config.agents.models).flat().map(vendorOf));
  const parts: { ok: boolean; detail: string }[] = [];
  if (vendors.has("groq")) parts.push(await checkGroq(env, fetchImpl, vendors.has(CLAUDE_VENDOR)));
  let claudeOk = false;
  if (vendors.has(CLAUDE_VENDOR)) {
    const result = await checkClaude({ command: config.agents.claudeBinary, env, ...claude });
    claudeOk = result.ok;
    parts.push(result);
  }
  if (parts.length === 0) return check(true, "no model chain names a vendor to check");
  // A Verifier that cannot be asked gives no opinion, and a fix that passed every check then waits for a person.
  const verifierUsable = config.agents.models.verifier.some((model) => (vendorOf(model) === "groq" ? Boolean(env.GROQ_API_KEY) : vendorOf(model) === CLAUDE_VENDOR ? claudeOk : true));
  const warning = verifierUsable ? "" : ". No model can be used for the Verifier, so every fix that passes its checks will wait for a person (set agents.enabled to false to accept on the checks alone)";
  return check(parts.every((p) => p.ok) && verifierUsable, `${parts.map((p) => p.detail).join("; ")}${warning}`);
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
  const team = await checkAgentTeam(config, env);
  add(team.name, team.ok, team.detail, team.fatal);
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
    attach?: (run: { runDir: string; issue: (key: string) => IssueRecord | undefined; pause: (by: string) => void }) => RunView;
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
  let back: { how: "pause" | "crash"; pausedAt: string; pausedForSeconds: number; during?: During; previousDeadline: string } | undefined;
  let needsPreflight = !options.resumeDir;
  if (options.resumeDir) {
    runDir = options.resumeDir;
    const loaded = loadState(join(runDir, "state.json"));
    if (!loaded) throw new Error(`No run state in ${runDir}`);
    if (loaded.status === "finished") throw new Error(`Run ${loaded.runId} already finished; its report is in ${runDir}`);
    const events = existsSync(join(runDir, "events.jsonl")) ? readEvents(join(runDir, "events.jsonl")) : [];
    if (!options.ports) {
      const processes = listProcesses();
      const writer = events.at(-1)?.pid;
      if (writer && isLiveRun(writer, processes)) throw new ConfigError(`Run ${loaded.runId} is still going (process ${writer}). Stop it first, or follow it with: oracle watch`);
      orphans = orphansOf(loaded.runId, processes);
      for (const p of orphans) endProcessTree(p.pid);
    }
    state = loaded;
    state.baselines ??= [];
    state.resumes.push(now().toISOString());
    // Being paused (or dead) is not working time: the deadline moves by as much.
    const last = events.at(-1);
    needsPreflight = !options.ports && !events.some((e) => e.type === "preflight");
    if (last) {
      const pausedAt = last.at;
      const gap = Math.max(0, now().getTime() - Date.parse(pausedAt));
      const open = (state.pauses ??= []).at(-1);
      const how = last.type === "run.paused" ? "pause" : "crash";
      if (how === "pause" && open && !open.resumedAt) open.resumedAt = now().toISOString();
      else {
        const active = lastActiveStep(events);
        state.pauses.push({ kind: "crash", pausedAt, resumedAt: now().toISOString(), ...(active ? { during: progressOf(runDir, active, new Date(pausedAt), (k) => state.issues[k]?.file) } : {}) });
      }
      const during = state.pauses.at(-1)?.during;
      back = { how, pausedAt, pausedForSeconds: Math.round(gap / 1000), ...(during ? { during } : {}), previousDeadline: state.deadline };
      state.deadline = new Date(Date.parse(state.deadline) + gap).toISOString();
    }
    for (const name of ["STOP", "PAUSE"]) rmSync(join(runDir, name), { force: true });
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
  let requestPause: (by: string) => void = () => undefined; // set once there is something to pause
  const view = options.observe?.attach?.({ runDir, issue: (key) => state.issues[key], pause: (by) => requestPause(by) });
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
    redactor: Redactor.fromEnv(["SONAR_TOKEN", "GITHUB_TOKEN", "GH_TOKEN", "GROQ_API_KEY"]),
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
    ...(back ? (toJson(back) as Record<string, never>) : {}),
    deadline: state.deadline,
    target: toJson(state.target),
    environment: toJson(environment),
    configFingerprint: state.configFingerprint,
    config: toJson({ run: config.run, selection: config.selection, tests: config.tests, tirion: { ...config.tirion, providers: config.tirion.providers }, sonar: { ...config.sonar }, agents: config.agents })
  });
  if (orphans.length > 0) ledger.append("run.orphans_ended", { count: orphans.length, pids: orphans.map((p) => p.pid) });
  print(`${resuming ? "resuming" : "starting"} run ${state.runId} in ${runDir} (until ${state.deadline})`);

  // Ctrl+P (or `oracle pause`) pauses: the work is cut where it is (or right after a step that must not be cut), the
  // journal and the state are already on disk, and `oracle resume` goes on from there.
  let ctx: RunContext | undefined;
  const pauseNow = (by: string): never => {
    const at = now();
    const during = ctx?.active ? progressOf(runDir, ctx.active, at, (k) => state.issues[k]?.file) : undefined;
    (state.pauses ??= []).push({ kind: "pause", pausedAt: at.toISOString(), ...(during ? { during } : {}) });
    saveState(statePath, state);
    const counts = Object.values(state.issues).reduce<Record<string, number>>((acc, i) => ((acc[i.status] = (acc[i.status] ?? 0) + 1), acc), {});
    ledger.append("run.paused", { by, ...(during ? { during: toJson(during) } : {}), counts, workedForSeconds: Math.round((at.getTime() - Date.parse(state.startedAt)) / 1000 - pausedSeconds(state.pauses)) });
    print(`paused: ${duringText(during)}`);
    process.exit(0); // ends the programs this run started, too
  };
  requestPause = (by) => {
    // Some steps must not be cut (a commit, a push), and no step under way means a result is being
    // saved. Then the pause comes a moment later, before the next step. Asking twice does not wait.
    if (ctx && !ctx.pause?.requested && !CAN_PAUSE_DURING.has(ctx.active?.step ?? "")) {
      ctx.pause = { requested: true, now: () => pauseNow(by) };
      ledger.append("run.pause_requested", { by, finishingFirst: ctx.active?.step ?? null });
      return;
    }
    pauseNow(by);
  };
  // Ctrl+C quits: the current fix is finished, the report is written and the run is over.
  let interrupts = 0;
  const onSignal = (signal: string) => {
    interrupts += 1;
    if (!ctx || interrupts > 1) {
      ledger.append("run.killed", { signal, note: "quit at once; `oracle resume` can still continue from the journal" });
      process.exit(130);
    }
    ctx.stop.requested = true;
    ctx.stop.reason = `it was interrupted (${signal})`;
    ledger.append("run.stop_requested", { by: signal, note: "finishing the current fix, then writing the report; interrupt again to quit at once" });
    print("quitting after the current fix (interrupt again to quit at once)");
  };
  // Closing the terminal window leaves no time to finish anything.
  const onHangup = () => pauseNow("the terminal was closed");
  if (options.handleSignals !== false) {
    process.on("SIGHUP", onHangup);
    process.on("SIGINT", onSignal);
    process.on("SIGTERM", onSignal);
  }
  const releaseSignals = () => {
    process.off("SIGHUP", onHangup);
    process.off("SIGINT", onSignal);
    process.off("SIGTERM", onSignal);
  };

  if (!options.skipPreflight && needsPreflight) {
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
      releaseSignals();
      awake.release();
      const reportPath = writeReport(config, runDir, state);
      return { runDir, state, reportPath };
    }
  }

  const ports = options.ports ?? realPorts(config, new SonarClient({ hostUrl: config.sonar.hostUrl, organization: config.sonar.organization, token }), token);
  const work: RunContext = { config, runDir, ledger, state, statePath, ports, token, stop: { requested: false }, print };
  ctx = work;

  const stopFile = join(runDir, "STOP");
  const pauseFile = join(runDir, "PAUSE");
  const stopWatch = setInterval(() => {
    if (existsSync(pauseFile)) {
      rmSync(pauseFile, { force: true });
      requestPause("oracle pause");
    }
    if (!work.stop.requested && existsSync(stopFile)) {
      work.stop.requested = true;
      work.stop.reason = "a STOP file was created";
      ledger.append("run.stop_requested", { by: "STOP file" });
    }
  }, 1000);
  stopWatch.unref?.();
  const journal = new DurableJournal(join(runDir, "journal.jsonl"));
  try {
    // A new run pins baseline-1. A resumed run replays its newest pinned baseline from the journal;
    // a setup that was cut short continues at the step that was running.
    const pinned = state.baselines.at(-1)?.epoch;
    const open = resuming ? await openSetupEpoch(journal, state) : undefined;
    let baseline;
    if (pinned) {
      baseline = await pinBaseline(work, journal, pinned);
      if (resuming) logRecovery(work, { epoch: pinned, done: SETUP_DONE, interrupted: [] });
      if (open) delete state.lastSyncAt; // the newer commit's setup continues straight away
    } else {
      if (open) logRecovery(work, open);
      baseline = await pinBaseline(work, journal, open?.epoch ?? (await nextBaselineEpoch(journal)), open?.interrupted);
    }
    recordBaseline(work, baseline);
    // Runs from before queueEpoch existed have a queue whenever it was built.
    if (state.queueEpoch ? state.queueEpoch !== baseline.epoch : state.queue.length + state.deferred.length === 0) mergeQueue(work, baseline);
    print(`baseline ${baseline.commit.sha.slice(0, 12)}: ${baseline.issues.length} open issues, ${state.queue.length} queued, ${state.deferred.length} deferred`);
    await ports.github.ensureLabels(prRepoOf(config), config.github.labels).catch(() => undefined);
    await repairLoop(work, journal, baseline);
    if (!work.stop.requested) work.stop.reason = "every queued issue was handled";
  } catch (error) {
    work.stop.reason = `of an error: ${(error as Error).message}`;
    ledger.append("run.error", { message: (error as Error).message });
    print(`error: ${(error as Error).message}`);
  } finally {
    clearInterval(stopWatch);
    releaseSignals();
  }

  const reason = work.stop.reason ?? "the run ended";
  closeOut(work, `not reached: the run stopped because ${reason}`);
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
