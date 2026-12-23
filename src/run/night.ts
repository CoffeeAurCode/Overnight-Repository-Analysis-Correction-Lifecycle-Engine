// The run: Discover → Prioritise → Plan → Repair → Verify → Decide → Report, coordinated by
// Omega's durable-task journal.
//
// Every step is an Omega durable-task "activity" under an idempotency key: once it has succeeded,
// a crash and resume replays its journaled result instead of running it again. That holds for side
// effects (a scan, a Tirion repair, a push) and for decisions alike, so a resumed run can never
// reach a different verdict from the same evidence.
//
// - Each baseline is its own "setup" epoch (baseline-1, baseline-2, ...). The run re-fetches the
//   base branch every run.resyncMinutes; when it has moved, the new commit is pinned, tested and
//   analysed, and its issues are merged into the queue (new code first).
// - Each repair attempt is its own epoch (attempt-1, attempt-2, ...): Omega makes a failed step
//   terminal for its epoch, so a retry is always a fresh, fully recorded attempt.
// - The Omega agent team takes part in two short steps of each attempt: `triage` (before the plan: a
//   work order for Tirion, or the Scout's word that a person should look at the issue) and `review`
//   (after the checks: a second opinion that can only make the verdict stricter, or a new work order
//   for the next attempt). Both are journaled like any step, so a resumed run never asks a model twice.
// - A Tirion step that was interrupted mid-run (a pause or a crash) continues in the same Tirion
//   session and the same worktree: what it had read and changed is kept, nothing is paid for twice.
// - Verification never needs branch data: the repaired code and the baseline are analysed as the
//   main branch of the same public verification project and compared (see verify/sonar-diff.ts).
//   Only a repair that passes everything is committed, pushed and opened as a pull request.

import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  FileOmegaDurableTaskJournalStore,
  planOmegaDurableTaskRecovery,
  runOmegaDurableTaskEpoch,
  type OmegaDurableTaskEpochReceipt,
  type OmegaDurableTaskStepDefinition,
  type OmegaDurableTaskStepHandlerContext
} from "@future-agi/omega-core";
import type { WorkOrder } from "../agents/answers.ts";
import { teamUnavailable, type PrepareResult, type RepairFinding, type ReviewInput, type ReviewResult, type TeamEvent, type TeamEventSink, type TeamTrace } from "../agents/team.ts";
import { CLAUDE_VENDOR } from "../agents/claude-code.ts";
import { scrub, vendorOf } from "../agents/models.ts";
import { readCodeAfter, readReach } from "../agents/wide.ts";
import { isUnderReview } from "../report/review.ts";
import { finalVerdict } from "../agents/verdict.ts";
import type { OracleConfig, ProviderTier } from "../config.ts";
import { prRepoOf } from "../config.ts";
import type { Ledger } from "../evidence/ledger.ts";
import { agentProgress, type ActiveStep } from "./progress.ts";
import { blockedBefore, decide, type Decision, type RepairEvidence, type SonarEvidence, type TestEvidence } from "../pipeline/decide.ts";
import { planRepair, renderRepairPrompt, REPAIR_OUTPUT_SCHEMA, type PreviousAttempt, type RepairTask } from "../pipeline/plan.ts";
import type { OpenPullRequest } from "../github.ts";
import { prioritise, pullRequestsByIssue, type FileCoverage } from "../pipeline/prioritise.ts";
import { chooseTier, nextRepairNotBefore, pacingSeconds, recordTierOutcome } from "../repair/providers.ts";
import type { TirionRunSummary } from "../repair/tirion.ts";
import { componentPath, ruleGuidance, type SonarIssue, type SonarRule } from "../sonar/client.ts";
import type { ScanResult } from "../sonar/scanner.ts";
import { isObject, toJson, type JsonValue } from "../util/json.ts";
import { byCodeUnit } from "../util/text.ts";
import { checkDiff } from "../verify/scope.ts";
import { compareIssueSets } from "../verify/sonar-diff.ts";
import { newlyFailing, type TestRun } from "../verify/tests.ts";
import { renderPrBody } from "../report/pr.ts";
import type { Ports } from "./ports.ts";
import { saveState, type AttemptRecord, type BaselineRecord, type IssueRecord, type RecordedDecision, type RunState, type TeamModel, type TeamReview, type TeamTriage } from "./state.ts";

const CLAIM_LEASE_MS = 4 * 60 * 60 * 1000;
const MAX_UNCOUNTED_ATTEMPTS = 8;
const MAX_INFRA_ERRORS = 2;

export interface RunContext {
  config: OracleConfig;
  runDir: string;
  ledger: Ledger;
  state: RunState;
  statePath: string;
  ports: Ports;
  token: string;
  stop: { requested: boolean; reason?: string };
  print: (message: string) => void;
  /** The step (or wait) going on right now, so a pause can say what it interrupted. */
  active?: ActiveStep;
  /** Set when a pause has to wait for a step that must not be cut (a commit, a push). */
  pause?: { requested: boolean; now: () => never };
}

/** Steps that can be cut anywhere and continued or started again. The others take seconds. */
export const CAN_PAUSE_DURING = new Set(["baseline-tests", "baseline-scan", "verify-baseline", "repair", "tests", "verify", "wait"]);

type Prior = Readonly<Record<string, JsonValue>>;
const prior = <T>(ctx: OmegaDurableTaskStepHandlerContext | { priorResults: Prior }, id: string): T | undefined => ctx.priorResults[id] as T | undefined;
const ok = (result: unknown) => ({ result: toJson(result) });

function persist(run: RunContext): void {
  saveState(run.statePath, run.state);
}

/**
 * Observability: wraps each step's handler so the evidence log gets a `step.started` line when it
 * begins and a `step.finished` line with its duration (on the run's clock) when it ends. A step
 * replayed from the journal runs no handler, so it gets neither: the receipt records the replay.
 */
function instrument(run: RunContext, scope: string, labels: Record<string, JsonValue>, steps: OmegaDurableTaskStepDefinition[]): OmegaDurableTaskStepDefinition[] {
  return steps.map((step) => {
    const handler = step.handler;
    if (!handler) return step;
    return {
      ...step,
      handler: async (ctx: OmegaDurableTaskStepHandlerContext) => {
        // Every step before this one is in the journal now: the safest moment to pause.
        if (run.pause?.requested) run.pause.now();
        const started = run.ports.now().getTime();
        run.active = { scope, step: step.stepId, since: new Date(started).toISOString(), ...(labels as { epoch?: string; issue?: string; attempt?: number }) };
        run.ledger.append("step.started", { scope, step: step.stepId, ...labels });
        try {
          const out = await handler(ctx);
          const skipped = isObject(out.result) && out.result.skipped === true ? String(out.result.reason ?? "skipped") : undefined;
          run.ledger.append("step.finished", { scope, step: step.stepId, ok: true, durationMs: run.ports.now().getTime() - started, ...(skipped ? { skipped } : {}), ...labels });
          return out;
        } catch (error) {
          run.ledger.append("step.finished", { scope, step: step.stepId, ok: false, durationMs: run.ports.now().getTime() - started, error: (error as Error).message.slice(0, 500), ...labels });
          throw error;
        } finally {
          delete run.active;
        }
      }
    };
  });
}

/** Runs `fn` while writing a heartbeat to the evidence log every heartbeatSeconds. */
async function withHeartbeat<T>(run: RunContext, activity: string, fn: () => Promise<T>): Promise<T> {
  const started = run.ports.now().getTime();
  const timer = setInterval(() => {
    run.ledger.append("heartbeat", { activity, runningForSeconds: Math.round((run.ports.now().getTime() - started) / 1000) });
  }, run.config.run.heartbeatSeconds * 1000);
  timer.unref?.();
  try {
    return await fn();
  } finally {
    clearInterval(timer);
  }
}

/** Waits until `until`, writing heartbeats; returns early when a stop is requested or the deadline passes. */
async function waitUntil(run: RunContext, until: Date, reason: string): Promise<void> {
  const deadline = new Date(run.state.deadline);
  const target = until < deadline ? until : deadline;
  run.ledger.append("wait.started", { until: target.toISOString(), reason });
  run.active = { scope: "wait", step: "wait", since: run.ports.now().toISOString() };
  while (!run.stop.requested) {
    const left = target.getTime() - run.ports.now().getTime();
    if (left <= 0) break;
    await run.ports.sleep(Math.min(left, run.config.run.heartbeatSeconds * 1000));
    if (run.ports.now() < target) run.ledger.append("heartbeat", { activity: "waiting", reason, until: target.toISOString() });
  }
  delete run.active;
  run.ledger.append("wait.ended", { reason });
}

// ---------------------------------------------------------------------------------------------
// Stage 01 · Discover (and 02 · Prioritise): pin a baseline, test it, analyse it, read the issues.
// ---------------------------------------------------------------------------------------------

export interface BaselineTests {
  configured: boolean;
  ran: boolean;
  runs: number;
  total: number;
  /** Failing in ANY baseline run: never blamed on a repair. */
  failing: string[];
  /** Failing in some baseline runs but not all. */
  flaky: string[];
  ids: string[];
  error?: string;
  coverage?: [string, number][];
}

export interface Baseline {
  epoch: string;
  cloneDir: string;
  baselineDir: string;
  commit: { sha: string; subject: string; committedAt: string };
  sonarMainBranch: string;
  tests: BaselineTests;
  scan: ScanResult;
  verify: { analysisId?: string; issues: SonarIssue[] };
  issues: SonarIssue[];
  rules: { key: string; name: string }[];
  prioritised: {
    ranked: RankedSummary[];
    deferred: { key: string; reason: string; /** The open pull requests that kept it out of the queue. */ pullRequests?: { number: number; url: string }[] }[];
    /** Whether the open pull requests could be read. Absent in journals from before the check existed. */
    pullRequestCheck?: { checked: true; open: number } | { checked: false; error: string };
  };
}

interface RankedSummary {
  key: string;
  score: number;
  factors: IssueRecord["factors"];
  notes: string[];
  scopeFiles: string[];
  severity: string;
  qualities: string[];
}

/** The id for the next setup epoch: one more than the epochs the journal already has. */
export async function nextBaselineEpoch(journal: FileOmegaDurableTaskJournalStore): Promise<string> {
  const epochs = new Set((await journal.list({ taskId: "setup" })).map((r) => r.epochId));
  return `baseline-${epochs.size + 1}`;
}

const roundFile = (evidenceDir: string, n: number) => join(evidenceDir, `round-${n}.json`);

function keptRound(evidenceDir: string, n: number): TestRun | undefined {
  try {
    const { coverage, ...rest } = JSON.parse(readFileSync(roundFile(evidenceDir, n), "utf8")) as Omit<TestRun, "coverage"> & { coverage?: [string, FileCoverage][] };
    return { ...rest, ...(coverage ? { coverage: new Map(coverage) } : {}) };
  } catch {
    return undefined; // not finished, or cut off while it was written
  }
}

/** Omega's journal, flushed to disk after every record so a power cut cannot take back a finished step. */
export class DurableJournal extends FileOmegaDurableTaskJournalStore {
  private readonly path: string;

  constructor(path: string) {
    super(path);
    this.path = path;
  }

  override async save(...args: Parameters<FileOmegaDurableTaskJournalStore["save"]>): ReturnType<FileOmegaDurableTaskJournalStore["save"]> {
    const saved = await super.save(...args);
    const fd = openSync(this.path, "r+");
    try {
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    return saved;
  }
}

export interface OpenEpoch {
  epoch: string;
  /** Steps with a recorded result: they are replayed, never run again. */
  done: string[];
  /** The step that was running when the run died: it starts again from its beginning. */
  interrupted: string[];
}

/**
 * The setup epoch a crash cut short, if there is one. It is continued under the same id, so its
 * finished steps (test runs, scans) are not repeated. An epoch with a failed step is terminal for
 * Omega and gets a fresh epoch instead. Every setup step is safe to start again.
 */
export async function openSetupEpoch(journal: FileOmegaDurableTaskJournalStore, state: RunState): Promise<OpenEpoch | undefined> {
  const last = [...new Set((await journal.list({ taskId: "setup" })).map((r) => r.epochId))].sort((a, b) => Number(a.split("-")[1]) - Number(b.split("-")[1])).at(-1);
  if (!last || state.baselines.some((b) => b.epoch === last)) return undefined;
  const plan = await planOmegaDurableTaskRecovery({ taskId: "setup", epochId: last, journal, staleAfterMs: 0 });
  if (plan.failedStepIds.length > 0) return undefined;
  return { epoch: last, done: await inRunOrder(journal, "setup", last, plan.completedStepIds), interrupted: [...plan.unsafeStartedStepIds] };
}

/** Omega lists steps by name; people read them in the order they ran. */
async function inRunOrder(journal: FileOmegaDurableTaskJournalStore, taskId: string, epochId: string, ids: readonly string[]): Promise<string[]> {
  const at = new Map((await journal.list({ taskId, epochId })).map((r) => [r.stepId, Number((r.metadata as { sequence?: number } | undefined)?.sequence ?? 0)]));
  return [...ids].sort((a, b) => (at.get(a) ?? 0) - (at.get(b) ?? 0));
}

/** Notes in the evidence log what a resumed run keeps and what it has to start again. */
export function logRecovery(run: RunContext, open: OpenEpoch): void {
  run.ledger.append("run.recovery", { epoch: open.epoch, alreadyDone: open.done, startingAgain: open.interrupted });
}

export async function pinBaseline(run: RunContext, journal: FileOmegaDurableTaskJournalStore, epoch: string, takeOver: string[] = []): Promise<Baseline> {
  const { config, ports } = run;
  const workDir = config.run.workDir;
  const evidenceDir = join(run.runDir, "baselines", epoch);
  const verifyKey = config.sonar.verifyProjectKey;
  const steps: OmegaDurableTaskStepDefinition[] = [
    {
      stepId: "clone",
      stepKind: "activity",
      input: { repo: config.target.repo },
      handler: async () => ok({ cloneDir: await ports.git.ensureClone(config.target.repo, workDir, config.target.localClone) })
    },
    {
      stepId: "baseline",
      stepKind: "activity",
      input: { branch: config.target.baseBranch },
      handler: async (ctx) => ok(await ports.git.fetchBaseline(prior<{ cloneDir: string }>(ctx, "clone")!.cloneDir, config.target.baseBranch))
    },
    {
      stepId: "baseline-worktree",
      stepKind: "activity",
      handler: async (ctx) => {
        const cloneDir = prior<{ cloneDir: string }>(ctx, "clone")!.cloneDir;
        const sha = prior<{ sha: string }>(ctx, "baseline")!.sha;
        const dir = join(run.runDir, "worktrees", epoch);
        await ports.git.addWorktree(cloneDir, dir, `oracle/${run.state.runId}/${epoch}`, sha);
        return ok({ baselineDir: dir });
      }
    },
    {
      stepId: "baseline-tests",
      stepKind: "activity",
      handler: async (ctx) => {
        const dir = prior<{ baselineDir: string }>(ctx, "baseline-worktree")!.baselineDir;
        mkdirSync(evidenceDir, { recursive: true });
        const runs: TestRun[] = [];
        for (let n = 1; n <= Math.max(1, config.tests.baselineRuns); n++) {
          // A finished round survives a pause: only the round that was cut starts again.
          const kept = takeOver.includes("baseline-tests") ? keptRound(evidenceDir, n) : undefined;
          if (kept) {
            run.ledger.append("tests.round_kept", { epoch, round: n, total: kept.total, failing: kept.failing.length });
            runs.push(kept);
            continue;
          }
          const result = await withHeartbeat(run, `baseline tests (run ${n} of ${config.tests.baselineRuns})`, () =>
            ports.tests({ command: config.tests.command, cwd: dir, evidenceDir, label: n === 1 ? "baseline" : `baseline-${n}`, timeoutSec: config.tests.timeoutSec })
          );
          runs.push(result);
          if (!result.configured || !result.ran) break;
          writeFileSync(roundFile(evidenceDir, n), JSON.stringify({ ...result, coverage: result.coverage ? [...result.coverage] : undefined }), "utf8");
        }
        const first = runs[0]!;
        const ran = runs.filter((r) => r.ran);
        const union = [...new Set(ran.flatMap((r) => r.failing))].sort(byCodeUnit);
        const flaky = union.filter((id) => !ran.every((r) => r.failing.includes(id)));
        const tests: BaselineTests = {
          configured: first.configured,
          ran: ran.length > 0,
          runs: ran.length,
          total: first.total,
          failing: union,
          flaky,
          ids: [...new Set(ran.flatMap((r) => r.ids))].sort(byCodeUnit),
          ...(first.error ? { error: first.error } : {}),
          ...(first.coverage ? { coverage: [...first.coverage.entries()].map(([file, c]) => [file, c.lineRate] as [string, number]) } : {})
        };
        return ok(tests);
      }
    },
    {
      stepId: "sonar-main-branch",
      stepKind: "activity",
      handler: async () => ok({ name: (await ports.sonar.mainBranchName(config.sonar.projectKey)) ?? config.target.baseBranch })
    },
    {
      stepId: "baseline-scan",
      stepKind: "activity",
      handler: async (ctx) => {
        const dir = prior<{ baselineDir: string }>(ctx, "baseline-worktree")!.baselineDir;
        const sha = prior<{ sha: string }>(ctx, "baseline")!.sha;
        const tests = prior<BaselineTests>(ctx, "baseline-tests");
        const properties = { ...config.sonar.properties };
        if (tests?.coverage && config.tests.coverageProperty) properties[config.tests.coverageProperty] = join(evidenceDir, "baseline-coverage.xml");
        const result = await withHeartbeat(run, "baseline SonarQube analysis", () =>
          ports.scan({ baseDir: dir, revision: sha, scope: { kind: "main" }, properties, evidenceDir: join(evidenceDir, "scan") })
        );
        if (!result.ok) throw new Error(`baseline analysis failed: ${result.error}`);
        return ok(result);
      }
    },
    {
      stepId: "verify-project",
      stepKind: "activity",
      input: { key: verifyKey },
      handler: async () => ok(await ports.sonar.ensureProject(verifyKey, `${config.sonar.projectKey} (O.R.A.C.L.E verification)`))
    },
    {
      stepId: "verify-baseline",
      stepKind: "activity",
      handler: async (ctx) => {
        const dir = prior<{ baselineDir: string }>(ctx, "baseline-worktree")!.baselineDir;
        const sha = prior<{ sha: string }>(ctx, "baseline")!.sha;
        const result = await withHeartbeat(run, "baseline analysis in the verification project", () =>
          ports.scan({ projectKey: verifyKey, baseDir: dir, revision: sha, scope: { kind: "main" }, properties: config.sonar.properties, evidenceDir: join(evidenceDir, "verify-scan") })
        );
        if (!result.ok) throw new Error(`baseline analysis in the verification project failed: ${result.error}`);
        const found = await ports.sonar.searchIssues({ projectKey: verifyKey, issueStatuses: ["OPEN", "CONFIRMED"] });
        writeFileSync(join(evidenceDir, "verify-issues.json"), JSON.stringify(found.issues, null, 2), "utf8");
        return ok({ analysisId: result.analysisId, issues: found.issues });
      }
    },
    {
      stepId: "issues",
      stepKind: "activity",
      handler: async () => {
        const found = await ports.sonar.searchIssues({ projectKey: config.sonar.projectKey, issueStatuses: ["OPEN", "CONFIRMED"] });
        writeFileSync(join(evidenceDir, "issues.json"), JSON.stringify(found, null, 2), "utf8");
        return ok({ issues: found.issues, rules: found.rules.map((r) => ({ key: r.key, name: r.name })) });
      }
    },
    {
      stepId: "prioritise",
      stepKind: "activity",
      handler: async (ctx) => {
        const issues = prior<{ issues: SonarIssue[] }>(ctx, "issues")!.issues;
        const tests = prior<BaselineTests>(ctx, "baseline-tests")!;
        const coverage = tests.coverage ? new Map<string, FileCoverage>(tests.coverage.map(([f, r]) => [f, { lineRate: r }])) : undefined;
        // Asked inside this step, so a resumed run replays the answer instead of asking again; a re-sync pins a
        // new baseline and so asks again. An answer GitHub cannot give must not stop the run: it goes on as before.
        let openPullRequests: OpenPullRequest[] = [];
        let pullRequestCheck: Baseline["prioritised"]["pullRequestCheck"];
        try {
          openPullRequests = await ports.github.listOpenPullRequests(prRepoOf(config));
          pullRequestCheck = { checked: true, open: openPullRequests.length };
        } catch (error) {
          pullRequestCheck = { checked: false, error: (error instanceof Error ? error.message : String(error)).slice(0, 500) };
        }
        const { ranked, deferred } = prioritise(issues, config, coverage, ports.now(), pullRequestsByIssue(openPullRequests));
        return ok({
          ranked: ranked.map((r) => ({ key: r.issue.key, score: r.score, factors: r.factors, notes: r.notes, scopeFiles: r.scopeFiles, severity: r.worstSeverity, qualities: r.qualities })),
          deferred: deferred.map((d) => ({ key: d.issue.key, reason: d.reason, ...(d.pullRequests ? { pullRequests: d.pullRequests } : {}) })),
          pullRequestCheck
        });
      }
    }
  ];
  mkdirSync(evidenceDir, { recursive: true });
  const receipt = await runOmegaDurableTaskEpoch({ taskId: "setup", epochId: epoch, steps: instrument(run, "setup", { epoch }, steps), journal, claimLeaseMs: CLAIM_LEASE_MS, ...(takeOver.length > 0 ? { takeOverStepIds: takeOver } : {}) });
  for (const step of receipt.steps) {
    run.ledger.append("setup.step", { epoch, step: step.stepId, status: step.status, replayed: step.replayed, ...(step.error ? { error: step.error } : {}) });
  }
  if (receipt.status !== "succeeded") {
    const failed = receipt.steps.find((s) => s.status === "failed");
    throw new Error(`Discovery (${epoch}) failed at step "${failed?.stepId}": ${failed?.error ?? "unknown error"}`);
  }
  const r = <T>(id: string) => receipt.steps.find((step) => step.stepId === id)!.result as unknown as T;
  const issuesResult = r<{ issues: SonarIssue[]; rules: { key: string; name: string }[] }>("issues");
  return {
    epoch,
    cloneDir: r<{ cloneDir: string }>("clone").cloneDir,
    baselineDir: r<{ baselineDir: string }>("baseline-worktree").baselineDir,
    commit: r<Baseline["commit"]>("baseline"),
    sonarMainBranch: r<{ name: string }>("sonar-main-branch").name,
    tests: r<BaselineTests>("baseline-tests"),
    scan: r<ScanResult>("baseline-scan"),
    verify: r<Baseline["verify"]>("verify-baseline"),
    issues: issuesResult.issues,
    rules: issuesResult.rules,
    prioritised: r<Baseline["prioritised"]>("prioritise")
  };
}

/** Records a newly pinned baseline in the state and the evidence log (idempotent per epoch). */
export function recordBaseline(run: RunContext, b: Baseline): void {
  const { state } = run;
  state.target.sonarMainBranch = b.sonarMainBranch;
  if (state.baselines.some((x) => x.epoch === b.epoch)) {
    state.baseline = state.baselines.find((x) => x.epoch === b.epoch)!;
    return;
  }
  const previous = state.baseline;
  const previousKeys = new Set(previous ? Object.keys(state.issues) : []);
  const record: BaselineRecord = {
    epoch: b.epoch,
    sha: b.commit.sha,
    subject: b.commit.subject,
    committedAt: b.commit.committedAt,
    pinnedAt: run.ports.now().toISOString(),
    ...(b.scan.analysisId ? { analysisId: b.scan.analysisId } : {}),
    ...(b.scan.ceTaskId ? { ceTaskId: b.scan.ceTaskId } : {}),
    ...(b.scan.executedAt ? { analysedAt: b.scan.executedAt } : {}),
    ...(b.scan.gate ? { gate: b.scan.gate.status } : {}),
    openIssues: b.issues.length,
    ...(b.verify.analysisId ? { verifyAnalysisId: b.verify.analysisId } : {}),
    verifyIssues: b.verify.issues.length,
    tests: { configured: b.tests.configured, ran: b.tests.ran, runs: b.tests.runs, total: b.tests.total, failing: b.tests.failing.length, flaky: b.tests.flaky.length, ...(b.tests.error ? { error: b.tests.error } : {}) },
    newIssues: previous ? b.issues.filter((i) => !previousKeys.has(i.key) && !state.deferred.some((d) => d.issueKey === i.key)).length : b.issues.length
  };
  state.baselines.push(record);
  state.baseline = record;
  run.ledger.append("baseline.pinned", {
    epoch: b.epoch,
    sha: b.commit.sha,
    subject: b.commit.subject,
    committedAt: b.commit.committedAt,
    previousSha: previous?.sha ?? null,
    sonarAnalysisId: b.scan.analysisId ?? null,
    sonarCeTaskId: b.scan.ceTaskId ?? null,
    sonarSubmittedAt: b.scan.submittedAt ?? null,
    sonarExecutedAt: b.scan.executedAt ?? null,
    gate: b.scan.gate?.status ?? null,
    openIssues: b.issues.length,
    verifyProject: run.config.sonar.verifyProjectKey,
    verifyAnalysisId: b.verify.analysisId ?? null,
    verifyIssues: b.verify.issues.length,
    tests: toJson(record.tests),
    flakyTests: b.tests.flaky
  });
  persist(run);
}

/**
 * Builds or refreshes the repair queue from a baseline. Issues already attempted keep their place
 * (their location is refreshed); issues not yet started are re-ranked together with any new ones,
 * and the best fill the remaining repair budget. Issues that disappeared upstream are closed out.
 */
export function mergeQueue(run: RunContext, b: Baseline): void {
  const { config, state, ports } = run;
  const project = config.sonar.projectKey;
  const byKey = new Map(b.issues.map((i) => [i.key, i]));
  const ruleNames = new Map(b.rules.map((r) => [r.key, r.name]));
  const rankedByKey = new Map(b.prioritised.ranked.map((r) => [r.key, r]));
  const previousQueue = new Set(state.queue);
  const dropped: { key: string; reason: string }[] = [];

  // 1. Issues already worked on: refresh their location, or close them if the code moved on.
  const started = Object.values(state.issues).filter((item) => item.attempts.length > 0 || !["queued"].includes(item.status));
  for (const item of started) {
    if (item.status !== "queued" && item.status !== "in_progress") continue;
    const issue = byKey.get(item.issueKey);
    if (!issue) {
      if (!item.attempts.some((a) => !a.endedAt)) {
        item.status = "not_reached";
        item.finalReasons = [`no longer reported at ${b.commit.sha.slice(0, 12)} (fixed or changed upstream)`];
        dropped.push({ key: item.issueKey, reason: item.finalReasons[0]! });
      }
      continue;
    }
    item.message = issue.message;
    if (issue.line !== undefined) item.line = issue.line;
    const ranked = rankedByKey.get(item.issueKey);
    if (ranked) item.scopeFiles = ranked.scopeFiles;
    item.seenAt = b.epoch;
  }

  // 2. Not yet started: drop them and re-rank with everything else that is new.
  for (const key of [...state.queue]) {
    const item = state.issues[key]!;
    if (item.status === "queued" && item.attempts.length === 0) delete state.issues[key];
  }
  const startedCount = Object.keys(state.issues).length;
  const slots = Math.max(0, config.run.maxRepairs - startedCount);
  const candidates = b.prioritised.ranked.filter((r) => !state.issues[r.key]);
  const take = candidates.slice(0, slots);
  for (const ranked of take) {
    const issue = byKey.get(ranked.key)!;
    state.issues[issue.key] = {
      issueKey: issue.key,
      rule: issue.rule,
      ruleName: ruleNames.get(issue.rule) ?? issue.rule,
      message: issue.message,
      file: componentPath(issue.component, project),
      ...(issue.line !== undefined ? { line: issue.line } : {}),
      severity: ranked.severity,
      qualities: ranked.qualities,
      score: ranked.score,
      factors: ranked.factors,
      notes: ranked.notes,
      scopeFiles: ranked.scopeFiles,
      status: "queued",
      attempts: [],
      finalReasons: [],
      issueUrl: ports.sonar.issueUrl(project, issue.key),
      ...(issue.creationDate ? { introducedAt: issue.creationDate } : {}),
      seenAt: b.epoch
    };
  }
  state.queue = [...state.queue.filter((key) => state.issues[key]), ...take.map((r) => r.key).filter((key) => !state.queue.includes(key))];

  // 3. Everything else is deferred, with its reason.
  const beyond = candidates.slice(slots).map((r) => ({ key: r.key, reason: `ranked below the run's repair budget of ${config.run.maxRepairs}` }));
  // (An issue this run already handled keeps its record, even if a pull request, perhaps its own, is open for it.)
  const everyDeferred: Baseline["prioritised"]["deferred"] = [...b.prioritised.deferred, ...beyond];
  state.deferred = everyDeferred
    .filter((d) => !state.issues[d.key])
    .map((d) => {
      const issue = byKey.get(d.key)!;
      return {
        issueKey: issue.key,
        rule: issue.rule,
        file: componentPath(issue.component, project),
        ...(issue.line !== undefined ? { line: issue.line } : {}),
        message: issue.message,
        reason: d.reason,
        issueUrl: ports.sonar.issueUrl(project, issue.key),
        ...(d.pullRequests?.length ? { pullRequests: d.pullRequests } : {})
      };
    });
  const check = b.prioritised.pullRequestCheck;
  if (check && !check.checked) {
    run.ledger.append("queue.pull_requests_unchecked", { epoch: b.epoch, note: "the open pull requests could not be read, so no issue was skipped for having one", error: check.error });
  }

  const added = take.map((r) => r.key).filter((key) => !previousQueue.has(key));
  run.ledger.append("queue.ranked", {
    epoch: b.epoch,
    candidates: b.issues.length,
    queued: state.queue
      .filter((key) => state.issues[key]!.status === "queued" || state.issues[key]!.status === "in_progress")
      .map((key) => ({ key, rule: state.issues[key]!.rule, file: state.issues[key]!.file, score: state.issues[key]!.score, factors: toJson(state.issues[key]!.factors), newCode: state.issues[key]!.notes.some((n) => n.startsWith("new code")) })),
    added,
    dropped,
    deferred: state.deferred.length,
    awaitingPullRequest: state.deferred.filter((d) => d.pullRequests?.length).length,
    openPullRequests: check ? (check.checked ? check.open : null) : null,
    pullRequestCheck: check ? (check.checked ? "read" : "not possible") : "not made",
    budget: config.run.maxRepairs,
    formula: "score = impact × verifiability ÷ risk (impact ×newCodeBoost for new code)"
  });
  state.queueEpoch = b.epoch;
  persist(run);
}

// ---------------------------------------------------------------------------------------------
// Stages 03-06 for one attempt: Plan → Repair (Tirion) → Verify → Decide → pull request.
// ---------------------------------------------------------------------------------------------

interface AttemptContext {
  baseline: Baseline;
  item: IssueRecord;
  issue: SonarIssue;
  rule?: SonarRule;
  task: RepairTask;
  tier: ProviderTier;
  attempt: AttemptRecord;
  previous: PreviousAttempt[];
  /** The repair step was cut off: continue its Tirion session. */
  continueRepair?: boolean;
  /** The work order the verifier of an earlier attempt asked for; used in place of a fresh triage. */
  inherited?: WorkOrder;
}

/** The journaled result of `triage`: the team's answer, or the order an earlier attempt's review left behind. */
type TriageResult =
  | { kind: "work_order"; order: WorkOrder; source: "team" | "rework"; trace?: TeamTrace }
  | { kind: "needs_person"; reason: string; trace?: TeamTrace }
  | { kind: "unavailable"; reason: string; trace?: TeamTrace };

/** The journaled result of `review`: the verifier's answer, or why nobody was asked. */
type ReviewStepResult = ReviewResult | { skipped: true; reason: string };

/**
 * What the evidence log shows of one call of the team. The team reports as it goes (`sink`): an agent's
 * turn begins, a model fails, a turn ends, a handoff is carried out, the team answers. Each of those is
 * written the moment it is heard, and only then; `rest` writes what the call did not report (a team that
 * cannot be asked, a stand-in, an error on the way) from the result's trace, so every event is in the log
 * exactly once. Both run when the step runs, never on a replay.
 */
function teamLog(run: RunContext, step: "triage" | "review", a: AttemptContext): { sink: TeamEventSink; rest: (result: PrepareResult | ReviewResult) => void } {
  const labels = { step, issue: a.item.issueKey, attempt: a.attempt.n };
  const reported = { turns: 0, handoffs: 0, unavailable: 0 };
  const turn = (t: TeamTrace["agents"][number]) => ({
    ...labels,
    agent: t.agent,
    model: t.model,
    requests: t.requests,
    failedRequests: t.failedRequests,
    inputTokens: t.inputTokens,
    outputTokens: t.outputTokens,
    totalTokens: t.totalTokens,
    durationMs: t.durationMs,
    ...(t.fallbacks.length > 0 ? { fallbacks: toJson(t.fallbacks) } : {})
  });
  const handoff = (h: TeamTrace["handoffs"][number]) => ({ ...labels, from: h.from, to: h.to, reason: h.reason });
  const sink = (event: TeamEvent): void => {
    switch (event.type) {
      case "agent.started":
        run.ledger.append("agent.started", { ...labels, agent: event.agent, model: event.model });
        break;
      case "agent.fallback":
        run.ledger.append("agent.fallback", { ...labels, agent: event.agent, model: event.model, ...(event.next ? { next: event.next } : {}), reason: event.reason });
        break;
      case "agent.turn":
        run.ledger.append("agent.turn", turn(event.turn));
        reported.turns += 1;
        break;
      case "agent.handoff":
        run.ledger.append("agent.handoff", handoff(event));
        reported.handoffs += 1;
        break;
      case "agent.answer":
        run.ledger.append("agent.answer", { ...labels, agent: event.agent, ...toJson(event.answer) as Record<string, JsonValue> });
        break;
      case "agent.unavailable":
        run.ledger.append("agent.unavailable", { ...labels, reason: scrub(event.reason, MAX_REASON_CHARS) });
        reported.unavailable += 1;
        break;
    }
  };
  const rest = (result: PrepareResult | ReviewResult): void => {
    for (const t of result.trace.agents.slice(reported.turns)) run.ledger.append("agent.turn", turn(t));
    for (const h of result.trace.handoffs.slice(reported.handoffs)) run.ledger.append("agent.handoff", handoff(h));
    if (result.kind === "unavailable" && reported.unavailable === 0) run.ledger.append("agent.unavailable", { ...labels, reason: result.reason });
  };
  return { sink, rest };
}

/** An `unavailable` reason may end with the start of the answer that was refused (see team.ts), so it is allowed more than `scrub`'s default. */
const MAX_REASON_CHARS = 800;

const modelsOf = (trace: TeamTrace | undefined): TeamModel[] | undefined => (trace && trace.agents.length > 0 ? trace.agents.map((t) => ({ agent: t.agent, model: t.model })) : undefined);

/** What the run state keeps of a triage: its answer and who gave it, not the whole trace. */
function recordTriage(triage: TriageResult): TeamTriage {
  const { trace, ...kept } = triage;
  const agents = modelsOf(trace);
  return { ...kept, ...(agents ? { agents } : {}) } as TeamTriage;
}

/** Asks the team; whatever goes wrong comes back as `unavailable`, because the run must go on without it. */
async function askTeam<T extends PrepareResult | ReviewResult>(ask: () => Promise<T>): Promise<T | ReturnType<typeof teamUnavailable>> {
  try {
    const result = await ask();
    // The journal and the state file keep this text, and only the evidence log has a redactor: scrub it here too.
    return result.kind === "unavailable" ? { ...result, reason: scrub(result.reason, MAX_REASON_CHARS) } : result;
  } catch (error) {
    return teamUnavailable(`the agent team failed: ${(error as Error).message.slice(0, 300)}`);
  }
}

/**
 * The work order an earlier attempt of this issue left for the next one, read from the recorded state
 * (never from memory, so it survives a crash): the order its review asked for, or, when that attempt
 * did not count (a provider failure, so there was no repair to review), the one it was itself given:
 * the planning team is not asked twice about the same work.
 */
function inheritedOrder(item: IssueRecord, current: AttemptRecord): WorkOrder | undefined {
  for (const earlier of item.attempts.filter((x) => x.n < current.n).reverse()) {
    const review = earlier.decision?.review;
    if (review?.kind === "rework" && review.order) return review.order;
    const triage = earlier.team?.triage;
    if (!earlier.counted && triage?.kind === "work_order" && triage.order) return triage.order;
    if (earlier.counted) return undefined;
  }
  return undefined;
}

/** The order the fixed plan amounts to, for a reviewer when no team work order was given. */
function fixedPlanOrder(task: RepairTask): WorkOrder {
  return {
    approach: `No work order from a planning team: Tirion got the fixed plan for ${task.rule} (${task.message}) at ${task.file}, lines ${task.startLine}-${task.endLine}.`,
    steps: ["Make the smallest correct change that resolves the issue."],
    files: task.allowedFiles,
    watchOutFor: [`at most ${task.maxChangedLines} changed lines in total`, "existing tests are protected", "keep behaviour and public signatures"]
  };
}

const branchFor = (runId: string, issueKey: string, n: number) => `oracle/${runId}/${issueKey.slice(-10).replace(/[^A-Za-z0-9_-]/g, "")}-a${n}`;

function attemptSteps(run: RunContext, a: AttemptContext): OmegaDurableTaskStepDefinition[] {
  const { config, ports } = run;
  const prRepo = prRepoOf(config);
  const verifyKey = config.sonar.verifyProjectKey;
  const dir = a.attempt.evidenceDir;
  const worktree = join(run.runDir, "worktrees", `${a.item.issueKey}-a${a.attempt.n}`);
  const baseSha = a.baseline.commit.sha;
  const tirionOf = (ctx: { priorResults: Prior }) => prior<TirionRunSummary>(ctx, "repair")!;
  const evidenceOf = (ctx: { priorResults: Prior }): RepairEvidence => {
    const t = tirionOf(ctx);
    const scope = prior<RepairEvidence["diff"]>(ctx, "scope");
    const tests = prior<TestEvidence & { skipped?: boolean }>(ctx, "tests");
    const sonar = prior<SonarEvidence & { skipped?: boolean }>(ctx, "verify");
    return {
      tirion: {
        outcome: t.outcome,
        ...(t.detail ? { detail: t.detail } : {}),
        ...(t.claim?.fixed !== undefined ? { claimFixed: t.claim.fixed } : {}),
        ...(t.claim?.summary ? { claimSummary: t.claim.summary } : {})
      },
      ...(scope ? { diff: scope } : {}),
      ...(tests && !tests.skipped ? { tests } : {}),
      ...(sonar && !sonar.skipped ? { sonar } : {})
    };
  };
  // Counted attempts before this one (this attempt is already in the list).
  const countedSoFar = a.item.attempts.filter((x) => x.counted && x !== a.attempt).length;
  const skipped = (reason: string) => ok({ skipped: true, reason });
  /** Why the Scout stopped this attempt before any repair, if it did: every step after `triage` is then skipped. */
  const halted = (ctx: { priorResults: Prior }): string | undefined => {
    const triage = prior<TriageResult>(ctx, "triage");
    return triage?.kind === "needs_person" ? "the Scout says a person should look at this" : undefined;
  };
  /** The lowest line coverage of the files in scope, or unset when no test run reported any. */
  const coverage = (): number | undefined => {
    const known = (a.baseline.tests.coverage ?? []).filter(([file]) => a.task.allowedFiles.includes(file)).map(([, rate]) => rate);
    return known.length > 0 ? Math.min(...known) : undefined;
  };
  const finding = (code: RepairFinding["code"]): RepairFinding => {
    const guidance = ruleGuidance(a.rule, 1500);
    const lowest = coverage();
    return { task: a.task, severity: a.item.severity, ...(guidance ? { ruleText: guidance } : {}), code, ...(lowest !== undefined ? { coverage: lowest } : {}), ...(a.previous.length > 0 ? { previous: a.previous } : {}) };
  };
  // The team sees more of the code than Tirion's prompt shows; the prompt keeps its own, narrower window.
  const TEAM_CONTEXT = 15;
  const PROMPT_CONTEXT = 4;

  return [
    {
      stepId: "worktree",
      stepKind: "activity",
      input: { sha: baseSha, branch: a.attempt.branch },
      handler: async () => {
        await ports.git.addWorktree(a.baseline.cloneDir, worktree, a.attempt.branch, baseSha);
        return ok({ worktree });
      }
    },
    {
      // The planning team's work order, asked for once per attempt and journaled: a resumed run replays
      // the answer. An earlier attempt's review can have left a new order; then no model is asked at all.
      stepId: "triage",
      stepKind: "activity",
      handler: async () => {
        if (!config.agents.enabled) return ok({ kind: "unavailable", reason: "the agent team is switched off (agents.enabled is false)" } satisfies TriageResult);
        if (a.inherited) return ok({ kind: "work_order", order: a.inherited, source: "rework" } satisfies TriageResult);
        const code = readCode(worktree, a.task.file, a.task.startLine - TEAM_CONTEXT, a.task.endLine + TEAM_CONTEXT);
        const log = teamLog(run, "triage", a);
        const result = await askTeam(() => ports.team.prepare(finding(code), log.sink));
        log.rest(result);
        return ok(result.kind === "work_order" ? { ...result, source: "team" } : result);
      }
    },
    {
      stepId: "plan",
      stepKind: "activity",
      handler: (ctx) => {
        if (halted(ctx)) return skipped(halted(ctx)!);
        const rows = readCode(worktree, a.task.file, a.task.startLine - TEAM_CONTEXT, a.task.endLine + TEAM_CONTEXT);
        const triage = prior<TriageResult>(ctx, "triage");
        const prompt = renderRepairPrompt(a.task, {
          ...(a.rule ? { rule: a.rule } : {}),
          code: rows.filter((row) => row.line >= a.task.startLine - PROMPT_CONTEXT && row.line <= a.task.endLine + PROMPT_CONTEXT),
          testCommand: config.tests.command,
          previous: a.previous,
          knownFailing: a.baseline.tests.failing,
          ...(triage?.kind === "work_order" ? { workOrder: triage.order } : {})
        });
        // The code is kept for the review, which must show the code as it was before the repair.
        return ok({ task: a.task, prompt, code: rows });
      }
    },
    {
      stepId: "repair",
      stepKind: "activity",
      input: { tier: a.tier.name, model: a.tier.model },
      handler: async (ctx) => {
        if (halted(ctx)) return skipped(halted(ctx)!);
        const { prompt } = prior<{ prompt: string }>(ctx, "plan")!;
        const before = a.continueRepair ? agentProgress(join(dir, "tirion-events.jsonl")) : undefined;
        run.ledger.append(before ? "tirion.resumed" : "tirion.started", {
          ...(before ? { before: toJson(before) } : {}), issue: a.item.issueKey, attempt: a.attempt.n, tier: a.tier.name, provider: a.tier.providerProfile, model: a.tier.model, sessionAlias: `oracle-${run.state.runId}-${a.item.issueKey}-a${a.attempt.n}` });
        const summary = await withHeartbeat(run, `Tirion repair of ${a.item.issueKey} (attempt ${a.attempt.n})`, () =>
          ports.tirion({ worktree, attemptDir: dir, prompt, outputSchema: REPAIR_OUTPUT_SCHEMA, sessionId: `oracle-${run.state.runId}-${a.item.issueKey}-a${a.attempt.n}`.slice(0, 128), tier: a.tier, ...(a.continueRepair ? { resume: true } : {}) })
        );
        return ok(summary);
      }
    },
    {
      stepId: "diff",
      stepKind: "activity",
      handler: async (ctx) => {
        if (halted(ctx)) return skipped(halted(ctx)!);
        const diff = await ports.git.captureDiff(worktree, baseSha);
        writeFileSync(join(dir, "repair.patch"), diff.patch, "utf8");
        return ok({ files: diff.files, added: diff.added, removed: diff.removed });
      }
    },
    {
      stepId: "scope",
      stepKind: "activity",
      handler: (ctx) => {
        if (halted(ctx)) return skipped(halted(ctx)!);
        const diff = prior<{ files: never[]; added: number; removed: number }>(ctx, "diff")!;
        return ok(checkDiff({ ...diff, patch: "" }, a.task, config.tests.protectedPaths));
      }
    },
    {
      stepId: "tests",
      stepKind: "activity",
      handler: async (ctx) => {
        if (halted(ctx)) return skipped(halted(ctx)!);
        const blocked = blockedBefore(evidenceOf(ctx), "tests");
        if (blocked) return skipped(blocked);
        const baseline = a.baseline.tests;
        if (config.tests.command.length === 0) return ok({ configured: false, ran: false, total: 0, failing: [], baselineFailing: [], newlyFailing: [] } satisfies TestEvidence);
        const result = await withHeartbeat(run, `tests for ${a.item.issueKey}`, () =>
          ports.tests({ command: config.tests.command, cwd: worktree, evidenceDir: dir, label: "repair", timeoutSec: config.tests.timeoutSec })
        );
        const evidence: TestEvidence = {
          configured: result.configured,
          ran: result.ran && baseline.ran,
          ...(result.error
            ? { error: result.error }
            : !baseline.ran && baseline.configured
              ? { error: `the baseline test run failed too (${baseline.error ?? "unknown"}), so there is nothing to compare against` }
              : {}),
          total: result.total,
          failing: result.failing,
          baselineFailing: baseline.failing,
          newlyFailing: result.ran && baseline.ran ? newlyFailing(result, baseline) : []
        };
        return ok(evidence);
      }
    },
    {
      stepId: "verify",
      stepKind: "activity",
      handler: async (ctx) => {
        if (halted(ctx)) return skipped(halted(ctx)!);
        const blocked = blockedBefore(evidenceOf(ctx), "sonar");
        if (blocked) return skipped(blocked);
        const scan = await withHeartbeat(run, `SonarQube analysis of the repair of ${a.item.issueKey}`, () =>
          ports.scan({ projectKey: verifyKey, baseDir: worktree, revision: baseSha, scope: { kind: "main" }, properties: config.sonar.properties, evidenceDir: join(dir, "verify-scan") })
        );
        if (!scan.ok) return ok({ ok: false, error: scan.error ?? "analysis failed", targetFixed: "unknown", newIssues: [] } satisfies SonarEvidence);
        const after = await ports.sonar.searchIssues({ projectKey: verifyKey, issueStatuses: ["OPEN", "CONFIRMED"] });
        writeFileSync(join(dir, "verify-issues.json"), JSON.stringify(after.issues, null, 2), "utf8");
        if (after.issues.length === 0 && a.baseline.verify.issues.length > 0) {
          return ok({ ok: false, error: "the analysis of the repair returned no issues at all (the result may not be indexed yet)", analysisId: scan.analysisId, targetFixed: "unknown", newIssues: [] } satisfies SonarEvidence);
        }
        const diff = compareIssueSets(a.baseline.verify.issues, after.issues, verifyKey, { rule: a.item.rule, file: a.item.file });
        return ok({
          ok: true,
          ...(scan.analysisId ? { analysisId: scan.analysisId } : {}),
          ...(a.baseline.verify.analysisId ? { baselineAnalysisId: a.baseline.verify.analysisId } : {}),
          targetFixed: diff.targetFixed,
          target: diff.target,
          newIssues: diff.newIssues,
          alsoFixed: diff.alsoFixed
        } satisfies SonarEvidence);
      }
    },
    {
      // A second opinion on the finished checks. No evidence, no request: a provider failure or an empty
      // diff gives the verifier nothing to judge. It can only make the verdict stricter (see `decision`).
      stepId: "review",
      stepKind: "activity",
      handler: async (ctx) => {
        if (halted(ctx)) return skipped(halted(ctx)!);
        if (!config.agents.enabled) return skipped("the agent team is switched off (agents.enabled is false)");
        const evidence = evidenceOf(ctx);
        const policy = decide(evidence, countedSoFar + 1, a.task.maxAttempts);
        if (policy.verdict === "provider_retry") return skipped("model provider problem: there is no repair to review");
        if (!evidence.diff || evidence.diff.files.length === 0) return skipped("the repair made no change: there is nothing to review");
        let diff: string;
        try {
          diff = readFileSync(join(dir, "repair.patch"), "utf8");
        } catch (error) {
          const result = teamUnavailable(`the diff could not be read: ${(error as Error).message.slice(0, 200)}`);
          teamLog(run, "review", a).rest(result);
          return ok(result);
        }
        const triage = prior<TriageResult>(ctx, "triage");
        // A Claude verifier also reads the repaired code around each change. It comes from the worktree, because
        // the change is not committed yet; the Groq models never get it (their free tier takes far less).
        const claudeVerifies = config.agents.models.verifier.some((model) => vendorOf(model) === CLAUDE_VENDOR);
        const after = claudeVerifies ? readCodeAfter(worktree, diff) : [];
        // ...and the imports and the callers of what it changed, which the diff does not show.
        const reach = claudeVerifies ? await readReach(worktree, diff, after) : undefined;
        const input: ReviewInput = {
          ...finding(prior<{ code?: RepairFinding["code"] }>(ctx, "plan")?.code ?? []),
          order: triage?.kind === "work_order" ? triage.order : fixedPlanOrder(a.task),
          diff,
          ...(after.length > 0 ? { after } : {}),
          ...(reach ? { reach } : {}),
          // A handoff plans another try after a failed repair. When every check passed, there is nothing to plan.
          ...(policy.verdict === "accept" ? { allowHandoff: false } : {}),
          diffEvidence: evidence.diff,
          ...(evidence.tests ? { tests: evidence.tests } : {}),
          ...(evidence.sonar ? { sonar: evidence.sonar } : {}),
          attemptsUsed: countedSoFar + 1,
          maxAttempts: a.task.maxAttempts
        };
        const log = teamLog(run, "review", a);
        const result = await askTeam(() => ports.team.review(input, log.sink));
        log.rest(result);
        return ok(result);
      }
    },
    {
      // The fixed policy decides; the review can only make that stricter (finalVerdict). Both are kept, so
      // the log shows who said what. A Scout that sent the issue to a person ends the attempt here.
      stepId: "decision",
      stepKind: "activity",
      handler: (ctx) => {
        const triage = prior<TriageResult>(ctx, "triage");
        if (triage?.kind === "needs_person") {
          const stopped: Decision = { verdict: "escalate", failed: [], unchecked: [], reasons: [`the planning team's Scout judged that no safe automatic repair is realistic, so a person should look at this: ${triage.reason}`] };
          return ok({ ...stopped, policy: stopped } satisfies RecordedDecision);
        }
        const policy = decide(evidenceOf(ctx), countedSoFar + 1, a.task.maxAttempts);
        const review = prior<ReviewStepResult & { skipped?: boolean }>(ctx, "review");
        if (!review || review.skipped === true) return ok({ ...policy, policy } satisfies RecordedDecision);
        const asked = review as ReviewResult;
        const agents = modelsOf(asked.trace);
        const who = agents ? { agents } : {};
        const said: TeamReview = asked.kind === "rework" ? { kind: "rework", ...who, order: asked.order } : asked.kind === "unavailable" ? { kind: "unavailable", ...who, reason: asked.reason } : { kind: asked.kind, ...who, reasons: asked.reasons };
        return ok({ ...finalVerdict(policy, asked), policy, review: said } satisfies RecordedDecision);
      }
    },
    {
      stepId: "commit",
      stepKind: "activity",
      handler: async (ctx) => {
        if (prior<Decision>(ctx, "decision")!.verdict !== "accept") return skipped("not verified");
        const message = [
          `fix(${a.item.rule}): ${a.item.message}`.slice(0, 120),
          "",
          `Repairs SonarQube issue ${a.item.issueKey} in ${a.item.file}.`,
          "",
          `Oracle-Run: ${run.state.runId}`,
          `Oracle-Issue: ${a.item.issueKey}`,
          `Oracle-Attempt: ${a.attempt.n}`,
          `Repaired-By: Tirion (${a.tier.providerProfile}/${a.tier.model})`
        ].join("\n");
        return ok({ commit: await ports.git.commitAll(worktree, message) });
      }
    },
    {
      stepId: "push",
      stepKind: "activity",
      handler: async (ctx) => {
        const commit = prior<{ commit?: string; skipped?: boolean }>(ctx, "commit")!;
        if (!commit.commit) return skipped("nothing to push");
        const remote = await ports.git.remoteBranchSha(worktree, prRepo, a.attempt.branch);
        if (remote !== commit.commit) {
          if (remote) throw new Error(`remote branch ${a.attempt.branch} exists at ${remote}, not ${commit.commit}`);
          await ports.git.pushBranch(worktree, prRepo, a.attempt.branch);
        }
        return ok({ pushed: a.attempt.branch, repo: prRepo, commit: commit.commit });
      }
    },
    {
      stepId: "pr",
      stepKind: "activity",
      handler: async (ctx) => {
        if (!prior<{ pushed?: string }>(ctx, "push")?.pushed) return skipped("nothing was pushed");
        const bodyFile = join(dir, "pr-body.md");
        const triage = prior<TriageResult>(ctx, "triage");
        const decision = prior<RecordedDecision>(ctx, "decision")!;
        const team = { ...(triage ? { triage: recordTriage(triage) } : {}), ...(decision.review ? { review: decision.review } : {}) };
        writeFileSync(
          bodyFile,
          renderPrBody({ run: run.state, baseline: a.baseline, item: a.item, task: a.task, attempt: a.attempt, tier: a.tier, tirion: tirionOf(ctx), evidence: evidenceOf(ctx), decision, team, verifyProjectKey: verifyKey, sonarHost: config.sonar.hostUrl }),
          "utf8"
        );
        const pr = await ports.github.openPullRequest({
          repo: prRepo,
          head: a.attempt.branch,
          base: config.target.baseBranch,
          title: `fix(${a.item.rule}): ${a.item.message}`.slice(0, 200),
          bodyFile,
          draft: config.github.draftPrs,
          labels: config.github.labels
        });
        return ok({ ...pr, finalState: config.github.draftPrs ? "draft" : "ready" });
      }
    }
  ];
}

function readCode(worktree: string, file: string, from: number, to: number): { line: number; text: string }[] {
  try {
    const lines = readFileSync(join(worktree, file), "utf8").split(/\r?\n/);
    const out: { line: number; text: string }[] = [];
    for (let n = Math.max(1, from); n <= Math.min(lines.length, to); n++) out.push({ line: n, text: lines[n - 1]! });
    return out;
  } catch {
    return [];
  }
}

/** Folds an attempt's journal receipt into its record. */
function absorbReceipt(attempt: AttemptRecord, receipt: OmegaDurableTaskEpochReceipt): void {
  const result = <T>(id: string) => receipt.steps.find((s) => s.stepId === id && s.status === "succeeded")?.result as T | undefined;
  const t = tirionSummary(receipt);
  if (t) {
    attempt.tirion = {
      ...(t.continued ? { continued: t.continued } : {}),
      outcome: t.outcome,
      exitCode: t.exitCode,
      durationMs: t.durationMs,
      ...(t.sessionId ? { sessionId: t.sessionId } : {}),
      ...(t.modelSteps !== undefined ? { modelSteps: t.modelSteps } : {}),
      ...(t.providerRequests !== undefined ? { providerRequests: t.providerRequests } : {}),
      ...(t.tokens ? { tokens: t.tokens } : {}),
      ...(t.claim ? { claim: { ...(t.claim.summary ? { summary: t.claim.summary } : {}), ...(t.claim.fixed !== undefined ? { fixed: t.claim.fixed } : {}) } } : {})
    };
    if (t.model) attempt.model = t.model;
  }
  const triage = result<TriageResult>("triage");
  if (triage) attempt.team = { triage: recordTriage(triage) };
  const decision = result<RecordedDecision>("decision");
  if (decision) attempt.decision = decision;
  const commit = result<{ commit?: string }>("commit");
  if (commit?.commit) attempt.commit = commit.commit;
  const verify = result<{ analysisId?: string; baselineAnalysisId?: string }>("verify");
  if (verify?.analysisId) attempt.verifyAnalysisId = verify.analysisId;
  if (verify?.baselineAnalysisId) attempt.verifyBaselineAnalysisId = verify.baselineAnalysisId;
  const pr = result<{ number?: number; url?: string; createdAt?: string; finalState?: "ready" | "draft" }>("pr");
  if (pr?.number && pr.url) attempt.pr = { number: pr.number, url: pr.url, createdAt: pr.createdAt ?? "", ...(pr.finalState ? { finalState: pr.finalState } : {}) };
}

/** Tirion's summary, unless the repair step was skipped (the Scout sent the issue to a person). */
function tirionSummary(receipt: OmegaDurableTaskEpochReceipt): TirionRunSummary | undefined {
  const t = receipt.steps.find((s) => s.stepId === "repair" && s.status === "succeeded")?.result as (TirionRunSummary & { skipped?: boolean }) | undefined;
  return t && t.skipped !== true ? t : undefined;
}

function evidenceSummary(receipt: OmegaDurableTaskEpochReceipt): RepairEvidence | undefined {
  const result = <T>(id: string) => receipt.steps.find((s) => s.stepId === id && s.status === "succeeded")?.result as T | undefined;
  const t = tirionSummary(receipt);
  if (!t) return undefined;
  const evidence: RepairEvidence = { tirion: { outcome: t.outcome, ...(t.detail ? { detail: t.detail } : {}) } };
  const scope = result<RepairEvidence["diff"]>("scope");
  if (scope) evidence.diff = scope;
  const tests = result<TestEvidence & { skipped?: boolean }>("tests");
  if (tests && !tests.skipped) evidence.tests = tests;
  const sonar = result<SonarEvidence & { skipped?: boolean }>("verify");
  if (sonar && !sonar.skipped) evidence.sonar = sonar;
  return evidence;
}

async function runAttempt(run: RunContext, journal: FileOmegaDurableTaskJournalStore, a: AttemptContext, takeOver: string[] = []): Promise<OmegaDurableTaskEpochReceipt> {
  mkdirSync(a.attempt.evidenceDir, { recursive: true });
  const receipt = await runOmegaDurableTaskEpoch({
    taskId: `repair:${a.item.issueKey}`,
    epochId: a.attempt.epochId,
    steps: instrument(run, "attempt", { issue: a.item.issueKey, attempt: a.attempt.n }, attemptSteps(run, a)),
    journal,
    claimLeaseMs: CLAIM_LEASE_MS,
    ...(takeOver.length > 0 ? { takeOverStepIds: takeOver } : {}),
    metadata: { runId: run.state.runId, issueKey: a.item.issueKey, attempt: a.attempt.n, tier: a.tier.name, baseline: a.baseline.epoch }
  });
  for (const step of receipt.steps) {
    const r = step.result as Record<string, unknown> | undefined;
    run.ledger.append("attempt.step", {
      issue: a.item.issueKey,
      attempt: a.attempt.n,
      step: step.stepId,
      status: step.status,
      replayed: step.replayed,
      ...(step.error ? { error: step.error } : {}),
      ...(summariseStep(step.stepId, r) as Record<string, JsonValue>)
    });
  }
  return receipt;
}

/** What each step's evidence-log line shows (the full results stay in the journal and evidence folder). */
function summariseStep(stepId: string, r: Record<string, unknown> | undefined): JsonValue {
  if (!r) return {};
  if (r.skipped) return { skipped: String(r.reason ?? "") };
  switch (stepId) {
    case "repair":
      return toJson({ outcome: r.outcome, exitCode: r.exitCode, sessionId: r.sessionId, model: r.model, provider: r.provider, modelSteps: r.modelSteps, providerRequests: r.providerRequests, tokens: r.tokens, durationMs: r.durationMs, continued: r.continued, claimFixed: (r.claim as { fixed?: boolean } | undefined)?.fixed, detail: r.detail });
    case "scope":
      return toJson({ files: r.files, added: r.added, removed: r.removed, violations: r.violations });
    case "tests":
      return toJson({ ran: r.ran, total: r.total, failing: (r.failing as unknown[] | undefined)?.length, newlyFailing: r.newlyFailing, error: r.error });
    case "verify":
      return toJson({ ok: r.ok, analysisId: r.analysisId, baselineAnalysisId: r.baselineAnalysisId, targetFixed: r.targetFixed, target: r.target, newIssues: r.newIssues, alsoFixed: r.alsoFixed, error: r.error });
    case "triage":
      return toJson({ kind: r.kind, source: r.source, reason: r.reason, files: (r.order as WorkOrder | undefined)?.files });
    case "review":
      return toJson({ kind: r.kind, reasons: r.reasons, reason: r.reason, files: (r.order as WorkOrder | undefined)?.files });
    case "decision":
      return toJson({ verdict: r.verdict, failed: r.failed, unchecked: r.unchecked, reasons: r.reasons, policy: (r.policy as Decision | undefined)?.verdict, review: (r.review as TeamReview | undefined)?.kind });
    case "commit":
      return toJson({ commit: r.commit });
    case "push":
      return toJson({ pushed: r.pushed, repo: r.repo });
    case "pr":
      return toJson({ number: r.number, url: r.url, createdAt: r.createdAt, finalState: r.finalState });
    default:
      return {};
  }
}

// ---------------------------------------------------------------------------------------------
// The loop: re-sync when due, pick the best queued issue, make one attempt, repeat.
// ---------------------------------------------------------------------------------------------

/** Re-fetches the base branch; when it moved, pins, tests and analyses the new commit. */
async function resync(run: RunContext, journal: FileOmegaDurableTaskJournalStore, current: Baseline): Promise<Baseline | undefined> {
  const { config, state, ports } = run;
  state.lastSyncAt = ports.now().toISOString();
  persist(run);
  let tip: { sha: string; subject: string };
  try {
    tip = await ports.git.fetchBaseline(current.cloneDir, config.target.baseBranch);
  } catch (error) {
    run.ledger.append("sync.failed", { error: (error as Error).message.slice(0, 300) });
    return undefined;
  }
  if (tip.sha === current.commit.sha) {
    run.ledger.append("sync.checked", { sha: tip.sha, changed: false });
    return undefined;
  }
  run.ledger.append("sync.new_commits", { from: current.commit.sha, to: tip.sha, subject: tip.subject });
  try {
    const open = await openSetupEpoch(journal, state);
    if (open) logRecovery(run, open);
    const next = await pinBaseline(run, journal, open?.epoch ?? (await nextBaselineEpoch(journal)), open?.interrupted);
    recordBaseline(run, next);
    mergeQueue(run, next);
    await ports.git.removeWorktree(current.cloneDir, current.baselineDir, `oracle/${state.runId}/${current.epoch}`).catch(() => undefined);
    return next;
  } catch (error) {
    run.ledger.append("sync.failed", { to: tip.sha, error: (error as Error).message.slice(0, 500), note: "keeping the previous baseline" });
    return undefined;
  }
}

/** The issue to work on next: one with an attempt under way, else the best-scored queued one. */
function nextItem(state: RunState): IssueRecord | undefined {
  const open = state.queue.map((k) => state.issues[k]!).filter((i) => i && (i.status === "queued" || i.status === "in_progress"));
  return open.find((i) => i.status === "in_progress") ?? [...open].sort((x, y) => y.score - x.score)[0];
}

export async function repairLoop(run: RunContext, journal: FileOmegaDurableTaskJournalStore, initial: Baseline): Promise<void> {
  const { config, state, ports } = run;
  let current = initial;
  const rules = new Map<string, SonarRule | undefined>();
  const pace = pacingSeconds(config.run);
  const syncEvery = config.run.resyncMinutes * 60_000;
  run.ledger.append("loop.started", {
    queued: state.queue.length,
    pacingSeconds: pace,
    resyncMinutes: config.run.resyncMinutes,
    deadline: state.deadline,
    verifyProject: config.sonar.verifyProjectKey,
    tiers: config.tirion.providers.map((t) => `${t.name} (${t.providerProfile}/${t.model})`)
  });

  for (;;) {
    if (run.pause?.requested) run.pause.now();
    if (run.stop.requested) return;
    if (ports.now() >= new Date(state.deadline)) {
      run.stop.requested = true;
      run.stop.reason = "the run's time limit was reached";
      return;
    }
    const syncDue = syncEvery > 0 && (!state.lastSyncAt || ports.now().getTime() - Date.parse(state.lastSyncAt) >= syncEvery);
    const item = nextItem(state);
    if (syncDue && !item?.attempts.some((a) => !a.endedAt)) {
      const updated = await resync(run, journal, current);
      if (updated) current = updated;
      continue;
    }
    if (!item) {
      if (syncEvery > 0) {
        const nextSync = new Date(Date.parse(state.lastSyncAt ?? ports.now().toISOString()) + syncEvery);
        await waitUntil(run, nextSync, "every queued issue is handled: waiting for new commits on the base branch");
        continue;
      }
      run.stop.reason = "every queued issue was handled";
      return;
    }
    const issue = current.issues.find((i) => i.key === item.issueKey);
    if (!issue) {
      item.status = "not_reached";
      item.finalReasons = [`no longer reported at ${current.commit.sha.slice(0, 12)}`];
      persist(run);
      continue;
    }
    if (!rules.has(issue.rule)) rules.set(issue.rule, await ports.sonar.rule(issue.rule));
    await oneAttempt(run, journal, current, item, issue, rules.get(issue.rule), pace);
  }
}

/** One attempt at one issue (or a wait for pacing / a model tier). Updates the item's status. */
async function oneAttempt(run: RunContext, journal: FileOmegaDurableTaskJournalStore, baseline: Baseline, item: IssueRecord, issue: SonarIssue, rule: SonarRule | undefined, pace: number): Promise<void> {
  const { config, state, ports } = run;
  const key = item.issueKey;
  const ranked = { issue, file: item.file, scopeFiles: item.scopeFiles, effortMinutes: 0, worstSeverity: item.severity, qualities: item.qualities, score: item.score, factors: item.factors, notes: item.notes };
  const task = planRepair(ranked, rule, config);
  const counted = item.attempts.filter((x) => x.counted).length;
  const uncounted = item.attempts.filter((x) => !x.counted).length;
  const infraErrors = item.attempts.filter((x) => x.interrupted?.startsWith("error")).length;
  if (uncounted >= MAX_UNCOUNTED_ATTEMPTS || infraErrors >= MAX_INFRA_ERRORS) {
    item.status = "escalated";
    item.finalReasons = [infraErrors >= MAX_INFRA_ERRORS ? `repeated infrastructure errors while repairing: ${item.attempts.at(-1)?.interrupted ?? "see the evidence log"}` : "no model provider could take the repair"];
    persist(run);
    return;
  }

  // Resume an attempt that a crash interrupted, or start the next one.
  const open = item.attempts.find((x) => !x.endedAt);
  let attempt: AttemptRecord;
  let tier: ProviderTier;
  let takeOver: string[] = [];
  let pacingBefore: string | undefined = state.lastRepairStartAt;
  let attemptBaseline = baseline;
  if (open) {
    attempt = open;
    tier = config.tirion.providers.find((t) => t.name === open.tier) ?? config.tirion.providers[0]!;
    const plan = await planOmegaDurableTaskRecovery({ taskId: `repair:${key}`, epochId: open.epochId, journal, staleAfterMs: 0 });
    const unsafe = [...(plan.unsafeStartedStepIds ?? [])];
    if (open.baselineSha !== baseline.commit.sha) {
      open.endedAt = ports.now().toISOString();
      open.counted = false;
      open.interrupted = "interrupted: the attempt's baseline is no longer current";
      run.ledger.append("attempt.interrupted", { issue: key, attempt: open.n, reason: open.interrupted });
      await ports.git.removeWorktree(baseline.cloneDir, join(run.runDir, "worktrees", `${key}-a${open.n}`), open.branch);
      persist(run);
      return;
    }
    takeOver = unsafe;
    attemptBaseline = baseline;
    run.ledger.append("attempt.resumed", { issue: key, attempt: open.n, recovery: plan.decision, takeOver, alreadyDone: await inRunOrder(journal, `repair:${key}`, open.epochId, plan.completedStepIds) });
  } else {
    // Pace the run, then pick a model tier.
    const notBefore = nextRepairNotBefore(state.lastRepairStartAt ? new Date(state.lastRepairStartAt) : undefined, pace);
    if (notBefore && notBefore > ports.now()) {
      await waitUntil(run, notBefore, "pacing: spreading repairs across the run");
      return;
    }
    const choice = chooseTier(config.tirion.providers, state.providers, ports.now());
    if (choice.kind === "wait") {
      await waitUntil(run, choice.until, `every model tier is resting: ${choice.reason}`);
      return;
    }
    if (choice.kind === "none") {
      run.stop.requested = true;
      run.stop.reason = `no model provider is usable: ${choice.reason}`;
      return;
    }
    tier = choice.tier;
    const n = item.attempts.length + 1;
    attempt = {
      n,
      epochId: `attempt-${n}`,
      counted: true,
      tier: tier.name,
      startedAt: ports.now().toISOString(),
      branch: branchFor(state.runId, key, n),
      evidenceDir: join(run.runDir, "attempts", key, `a${n}`),
      baselineEpoch: baseline.epoch,
      baselineSha: baseline.commit.sha
    };
    item.attempts.push(attempt);
    item.status = "in_progress";
    state.lastRepairStartAt = attempt.startedAt;
    persist(run);
    run.ledger.append("attempt.started", { issue: key, rule: item.rule, file: item.file, attempt: n, countedAttempt: counted + 1, maxAttempts: task.maxAttempts, tier: tier.name, model: tier.model, branch: attempt.branch, baseline: baseline.epoch, baselineSha: baseline.commit.sha });
  }

  const previous: PreviousAttempt[] = item.attempts
    .filter((x) => x !== attempt && x.decision && x.counted)
    .map((x) => ({ attempt: x.n, outcome: x.decision!.verdict, reasons: x.decision!.reasons }));
  let receipt: OmegaDurableTaskEpochReceipt;
  try {
    const inherited = inheritedOrder(item, attempt);
    receipt = await runAttempt(run, journal, { baseline: attemptBaseline, item, issue, ...(rule ? { rule } : {}), task, tier, attempt, previous, continueRepair: takeOver.includes("repair"), ...(inherited ? { inherited } : {}) }, takeOver);
  } catch (error) {
    receipt = { status: "failed", steps: [], summary: (error as Error).message } as unknown as OmegaDurableTaskEpochReceipt;
  }
  absorbReceipt(attempt, receipt);
  const evidence = evidenceSummary(receipt);
  if (evidence) attempt.evidence = evidence;
  attempt.endedAt = ports.now().toISOString();

  // Provider bookkeeping.
  const t = tirionSummary(receipt);
  if (t) {
    const kind = t.outcome === "quota" || t.outcome === "provider_unavailable" || t.outcome === "config_error" ? t.outcome : t.outcome === "success" || t.outcome === "invalid_output" ? "success" : "other";
    const note = recordTierOutcome(tier, state.providers, kind, t.providerRequests ?? t.modelSteps ?? 0, ports.now(), t.detail);
    if (kind !== "success" && kind !== "other") run.ledger.append("provider.status", { tier: tier.name, note });
  }

  if (receipt.status !== "succeeded") {
    const failed = receipt.steps.find((s) => s.status === "failed");
    attempt.counted = false;
    attempt.interrupted = `error at step ${failed?.stepId ?? "?"}: ${failed?.error ?? receipt.summary}`;
    run.ledger.append("attempt.error", { issue: key, attempt: attempt.n, reason: attempt.interrupted });
  } else {
    const decision = attempt.decision!;
    // A Scout that sent the issue to a person ended the attempt before any repair: nothing failed, and
    // no repair was started, so it counts neither against the issue's attempts nor against the pacing.
    const handedToPerson = attempt.team?.triage?.kind === "needs_person";
    if (decision.verdict === "provider_retry" || handedToPerson) {
      attempt.counted = false;
      // The provider failed before doing the work: the next tier may start without a pacing wait.
      if (pacingBefore === undefined) delete state.lastRepairStartAt;
      else state.lastRepairStartAt = pacingBefore;
    }
    run.ledger.append("attempt.finished", { issue: key, attempt: attempt.n, verdict: decision.verdict, failed: decision.failed, unchecked: decision.unchecked, reasons: decision.reasons, pr: attempt.pr ? toJson(attempt.pr) : null, ...(isUnderReview(decision) ? { underReview: true } : {}) });
    if (decision.verdict === "accept") {
      item.status = attempt.pr ? "verified" : "escalated";
      item.finalReasons = attempt.pr ? decision.reasons : [...decision.reasons, "verified, but the pull request could not be opened"];
    } else if (decision.verdict === "reject") {
      item.status = "rejected";
      item.finalReasons = decision.reasons;
    } else if (decision.verdict === "escalate") {
      item.status = "escalated";
      item.finalReasons = decision.reasons;
    }
  }
  // A pushed branch lives on in its PR; the local worktree is no longer needed.
  await ports.git.removeWorktree(baseline.cloneDir, join(run.runDir, "worktrees", `${key}-a${attempt.n}`), attempt.branch).catch(() => undefined);
  persist(run);
}

/** Marks every issue that never got a final verdict, at the end of the run. */
export function closeOut(run: RunContext, reason: string): void {
  for (const key of run.state.queue) {
    const item = run.state.issues[key];
    if (!item) continue;
    if (item.status === "queued") {
      item.status = "not_reached";
      item.finalReasons = [reason];
    } else if (item.status === "in_progress") {
      item.status = "not_reached";
      item.finalReasons = [`${reason} before this issue's repair finished`];
    }
  }
  persist(run);
}
