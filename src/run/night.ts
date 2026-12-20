// The run: Discover → Prioritise → Plan → Repair → Verify → Decide → Report, coordinated by
// Omega's durable-task journal.
//
// Every step is an Omega durable-task "activity" under an idempotency key: once it has succeeded,
// a crash and resume replays its journaled result instead of running it again. That holds for side
// effects (a scan, a Tirion repair, a push) and for decisions alike, so a resumed run can never
// reach a different verdict from the same evidence. Each repair attempt is
// its own epoch (attempt-1, attempt-2, ...): Omega makes a failed step terminal for its epoch, so a
// retry is always a fresh, fully recorded attempt. A Tirion step that was interrupted mid-run is
// never re-driven blindly (it may already have spent model quota); the attempt is marked
// interrupted and a new one starts.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  FileOmegaDurableTaskJournalStore,
  planOmegaDurableTaskRecovery,
  runOmegaDurableTaskEpoch,
  type OmegaDurableTaskEpochReceipt,
  type OmegaDurableTaskStepDefinition,
  type OmegaDurableTaskStepHandlerContext
} from "@future-agi/omega-core";
import type { OracleConfig, ProviderTier } from "../config.ts";
import { prRepoOf } from "../config.ts";
import type { Ledger } from "../evidence/ledger.ts";
import { decideFinal, decideLocal, type Decision, type RepairEvidence, type ScanEvidence, type TestEvidence } from "../pipeline/decide.ts";
import { planRepair, renderRepairPrompt, REPAIR_OUTPUT_SCHEMA, type PreviousAttempt, type RepairTask } from "../pipeline/plan.ts";
import { prioritise, type FileCoverage } from "../pipeline/prioritise.ts";
import { chooseTier, nextRepairNotBefore, pacingSeconds, recordTierOutcome } from "../repair/providers.ts";
import type { TirionRunSummary } from "../repair/tirion.ts";
import { componentPath, type SonarIssue, type SonarRule } from "../sonar/client.ts";
import type { ScanResult } from "../sonar/scanner.ts";
import { isObject, toJson, type JsonValue } from "../util/json.ts";
import { checkDiff } from "../verify/scope.ts";
import { newlyFailing, type TestRun } from "../verify/tests.ts";
import { renderPrBody, renderPrVerdictComment } from "../report/pr.ts";
import type { Ports } from "./ports.ts";
import { saveState, type AttemptRecord, type IssueRecord, type RunState } from "./state.ts";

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
}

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
        const started = run.ports.now().getTime();
        run.ledger.append("step.started", { scope, step: step.stepId, ...labels });
        try {
          const out = await handler(ctx);
          const skipped = isObject(out.result) && out.result.skipped === true ? String(out.result.reason ?? "skipped") : undefined;
          run.ledger.append("step.finished", { scope, step: step.stepId, ok: true, durationMs: run.ports.now().getTime() - started, ...(skipped ? { skipped } : {}), ...labels });
          return out;
        } catch (error) {
          run.ledger.append("step.finished", { scope, step: step.stepId, ok: false, durationMs: run.ports.now().getTime() - started, error: (error as Error).message.slice(0, 500), ...labels });
          throw error;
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
  while (!run.stop.requested) {
    const left = target.getTime() - run.ports.now().getTime();
    if (left <= 0) break;
    await run.ports.sleep(Math.min(left, run.config.run.heartbeatSeconds * 1000));
    if (run.ports.now() < target) run.ledger.append("heartbeat", { activity: "waiting", reason, until: target.toISOString() });
  }
  run.ledger.append("wait.ended", { reason });
}

// ---------------------------------------------------------------------------------------------
// Stage 01 · Discover (and 02 · Prioritise): pin the baseline, test it, scan it, read the issues.
// ---------------------------------------------------------------------------------------------

interface SetupResult {
  cloneDir: string;
  baselineDir: string;
  baseline: { sha: string; subject: string; committedAt: string };
  sonarMainBranch: string;
  baselineTests: Pick<TestRun, "configured" | "ran" | "total" | "failing" | "ids" | "error"> & { coverage?: [string, number][] };
  scan: ScanResult;
  issues: SonarIssue[];
  rules: { key: string; name: string }[];
  prioritised: { ranked: RankedSummary[]; deferred: { key: string; reason: string }[] };
}

export async function discover(run: RunContext, journal: FileOmegaDurableTaskJournalStore): Promise<SetupResult> {
  const { config, ports } = run;
  const epochId = `baseline-${run.state.resumes.length + 1}`;
  const existing = await journal.list({ taskId: "setup" });
  // Reuse the last setup epoch that succeeded (a resumed run keeps its baseline).
  const succeededEpoch = [...new Set(existing.map((r) => r.epochId))].find((id) => existing.filter((r) => r.epochId === id).some((r) => r.stepId === "issues" && r.status === "succeeded"));
  const useEpoch = succeededEpoch ?? epochId;
  const workDir = config.run.workDir;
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
        const dir = join(run.runDir, "worktrees", "baseline");
        await ports.git.addWorktree(cloneDir, dir, `oracle/${run.state.runId}/baseline`, sha);
        return ok({ baselineDir: dir });
      }
    },
    {
      stepId: "baseline-tests",
      stepKind: "activity",
      handler: async (ctx) => {
        const dir = prior<{ baselineDir: string }>(ctx, "baseline-worktree")!.baselineDir;
        const evidenceDir = join(run.runDir, "baseline");
        mkdirSync(evidenceDir, { recursive: true });
        const result = await withHeartbeat(run, "baseline tests", () =>
          ports.tests({ command: config.tests.command, cwd: dir, evidenceDir, label: "baseline", timeoutSec: config.tests.timeoutSec })
        );
        return ok({
          configured: result.configured,
          ran: result.ran,
          total: result.total,
          failing: result.failing,
          ids: result.ids,
          ...(result.error ? { error: result.error } : {}),
          ...(result.coverage ? { coverage: [...result.coverage.entries()].map(([file, c]) => [file, c.lineRate]) } : {})
        });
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
        const tests = prior<{ coverage?: unknown }>(ctx, "baseline-tests");
        const properties = { ...config.sonar.properties };
        if (tests?.coverage && config.tests.coverageProperty) properties[config.tests.coverageProperty] = join(run.runDir, "baseline", "baseline-coverage.xml");
        const result = await withHeartbeat(run, "baseline SonarQube analysis", () =>
          ports.scan({ baseDir: dir, revision: sha, scope: { kind: "main" }, properties, evidenceDir: join(run.runDir, "baseline", "scan") })
        );
        if (!result.ok) throw new Error(`baseline analysis failed: ${result.error}`);
        return ok(result);
      }
    },
    {
      stepId: "issues",
      stepKind: "activity",
      handler: async () => {
        const found = await ports.sonar.searchIssues({ projectKey: config.sonar.projectKey, issueStatuses: ["OPEN", "CONFIRMED"] });
        writeFileSync(join(run.runDir, "baseline", "issues.json"), JSON.stringify(found, null, 2), "utf8");
        return ok({ issues: found.issues, rules: found.rules.map((r) => ({ key: r.key, name: r.name })) });
      }
    },
    {
      stepId: "prioritise",
      stepKind: "activity",
      handler: (ctx) => {
        const issues = prior<{ issues: SonarIssue[] }>(ctx, "issues")!.issues;
        const tests = prior<SetupResult["baselineTests"]>(ctx, "baseline-tests")!;
        const coverage = tests.coverage ? new Map<string, FileCoverage>(tests.coverage.map(([f, r]) => [f, { lineRate: r }])) : undefined;
        const { ranked, deferred } = prioritise(issues, config, coverage);
        return ok({ ranked: ranked.map((r) => ({ key: r.issue.key, score: r.score, factors: r.factors, notes: r.notes, scopeFiles: r.scopeFiles, severity: r.worstSeverity, qualities: r.qualities })), deferred: deferred.map((d) => ({ key: d.issue.key, reason: d.reason })) });
      }
    }
  ];
  const receipt = await runOmegaDurableTaskEpoch({ taskId: "setup", epochId: useEpoch, steps: instrument(run, "setup", { epoch: useEpoch }, steps), journal, claimLeaseMs: CLAIM_LEASE_MS });
  for (const step of receipt.steps) {
    run.ledger.append("setup.step", { epoch: useEpoch, step: step.stepId, status: step.status, replayed: step.replayed, ...(step.error ? { error: step.error } : {}) });
  }
  if (receipt.status !== "succeeded") {
    const failed = receipt.steps.find((s) => s.status === "failed");
    throw new Error(`Discovery failed at step "${failed?.stepId}": ${failed?.error ?? "unknown error"}`);
  }
  const r = <T>(id: string) => receipt.steps.find((step) => step.stepId === id)!.result as unknown as T;
  const issuesResult = r<{ issues: SonarIssue[]; rules: { key: string; name: string }[] }>("issues");
  return {
    cloneDir: r<{ cloneDir: string }>("clone").cloneDir,
    baselineDir: r<{ baselineDir: string }>("baseline-worktree").baselineDir,
    baseline: r<SetupResult["baseline"]>("baseline"),
    sonarMainBranch: r<{ name: string }>("sonar-main-branch").name,
    baselineTests: r<SetupResult["baselineTests"]>("baseline-tests"),
    scan: r<ScanResult>("baseline-scan"),
    issues: issuesResult.issues,
    rules: issuesResult.rules,
    prioritised: r<SetupResult["prioritised"]>("prioritise")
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

/** Records the baseline and builds the repair queue in the run state (first time only). */
export function recordDiscovery(run: RunContext, setup: SetupResult): void {
  const { config, state, ports } = run;
  const project = config.sonar.projectKey;
  state.target.sonarMainBranch = setup.sonarMainBranch;
  if (!state.baseline) {
    state.baseline = {
      sha: setup.baseline.sha,
      subject: setup.baseline.subject,
      committedAt: setup.baseline.committedAt,
      ...(setup.scan.analysisId ? { analysisId: setup.scan.analysisId } : {}),
      ...(setup.scan.ceTaskId ? { ceTaskId: setup.scan.ceTaskId } : {}),
      ...(setup.scan.executedAt ? { analysedAt: setup.scan.executedAt } : {}),
      ...(setup.scan.gate ? { gate: setup.scan.gate.status } : {}),
      openIssues: setup.issues.length,
      tests: {
        configured: setup.baselineTests.configured,
        ran: setup.baselineTests.ran,
        total: setup.baselineTests.total,
        failing: setup.baselineTests.failing.length,
        ...(setup.baselineTests.error ? { error: setup.baselineTests.error } : {})
      }
    };
    run.ledger.append("baseline.pinned", {
      sha: setup.baseline.sha,
      subject: setup.baseline.subject,
      committedAt: setup.baseline.committedAt,
      sonarAnalysisId: setup.scan.analysisId ?? null,
      sonarCeTaskId: setup.scan.ceTaskId ?? null,
      sonarSubmittedAt: setup.scan.submittedAt ?? null,
      sonarExecutedAt: setup.scan.executedAt ?? null,
      gate: setup.scan.gate?.status ?? null,
      openIssues: setup.issues.length,
      tests: state.baseline.tests ?? null
    });
  }
  if (state.queue.length === 0 && Object.keys(state.issues).length === 0) {
    const byKey = new Map(setup.issues.map((i) => [i.key, i]));
    const ruleNames = new Map(setup.rules.map((r) => [r.key, r.name]));
    for (const ranked of setup.prioritised.ranked.slice(0, config.run.maxRepairs)) {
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
        issueUrl: ports.sonar.issueUrl(project, issue.key)
      };
      state.queue.push(issue.key);
    }
    const beyondBudget = setup.prioritised.ranked.slice(config.run.maxRepairs).map((r) => ({ key: r.key, reason: `ranked below the run's repair budget of ${config.run.maxRepairs}` }));
    for (const d of [...setup.prioritised.deferred, ...beyondBudget]) {
      const issue = byKey.get(d.key)!;
      state.deferred.push({
        issueKey: issue.key,
        rule: issue.rule,
        file: componentPath(issue.component, project),
        ...(issue.line !== undefined ? { line: issue.line } : {}),
        message: issue.message,
        reason: d.reason,
        issueUrl: ports.sonar.issueUrl(project, issue.key)
      });
    }
    run.ledger.append("queue.ranked", {
      candidates: setup.issues.length,
      queued: state.queue.map((key) => ({ key, rule: state.issues[key]!.rule, file: state.issues[key]!.file, score: state.issues[key]!.score, factors: toJson(state.issues[key]!.factors) })),
      deferred: state.deferred.length,
      formula: "score = impact × verifiability ÷ risk"
    });
  }
  persist(run);
}

// ---------------------------------------------------------------------------------------------
// Stages 03-06 for one attempt: Plan → Repair (Tirion) → Verify → Decide, then the draft PR.
// ---------------------------------------------------------------------------------------------

interface AttemptContext {
  setup: SetupResult;
  item: IssueRecord;
  issue: SonarIssue;
  rule?: SonarRule;
  task: RepairTask;
  tier: ProviderTier;
  attempt: AttemptRecord;
  previous: PreviousAttempt[];
}

const branchFor = (runId: string, issueKey: string, n: number) => `oracle/${runId}/${issueKey.slice(-10).replace(/[^A-Za-z0-9_-]/g, "")}-a${n}`;

function attemptSteps(run: RunContext, a: AttemptContext): OmegaDurableTaskStepDefinition[] {
  const { config, ports } = run;
  const project = config.sonar.projectKey;
  const prRepo = prRepoOf(config);
  const dir = a.attempt.evidenceDir;
  const worktree = join(run.runDir, "worktrees", `${a.item.issueKey}-a${a.attempt.n}`);
  const sonarBase = a.setup.sonarMainBranch;
  const baseSha = a.setup.baseline.sha;
  const tirionOf = (ctx: { priorResults: Prior }) => prior<TirionRunSummary>(ctx, "repair")!;
  const testsEvidence = (ctx: { priorResults: Prior }): TestEvidence | undefined => {
    const t = prior<TestEvidence & { skipped?: boolean }>(ctx, "tests");
    if (!t || t.skipped) return undefined;
    return t;
  };
  const evidenceOf = (ctx: { priorResults: Prior }): RepairEvidence => {
    const t = tirionOf(ctx);
    const scope = prior<RepairEvidence["diff"]>(ctx, "scope");
    const tests = testsEvidence(ctx);
    const branch = prior<ScanEvidence & { skipped?: boolean }>(ctx, "branch-scan");
    const pr = prior<RepairEvidence["pr"] & { skipped?: boolean }>(ctx, "pr-scan");
    return {
      tirion: {
        outcome: t.outcome,
        ...(t.detail ? { detail: t.detail } : {}),
        ...(t.claim?.fixed !== undefined ? { claimFixed: t.claim.fixed } : {}),
        ...(t.claim?.summary ? { claimSummary: t.claim.summary } : {})
      },
      ...(scope ? { diff: scope } : {}),
      ...(tests ? { tests } : {}),
      ...(branch && !branch.skipped ? { branchScan: branch } : {}),
      ...(pr && !pr.skipped ? { pr } : {})
    };
  };
  // Counted attempts before this one (this attempt is already in the list).
  const countedSoFar = a.item.attempts.filter((x) => x.counted && x !== a.attempt).length;
  const localOk = (ctx: { priorResults: Prior }) => decideLocal(evidenceOf(ctx), countedSoFar + 1, a.task.maxAttempts).verdict === "pass_local";
  const skipped = (reason: string) => ok({ skipped: true, reason });

  const scanNewIssues = async (scope: { branch?: string; pullRequest?: string }): Promise<ScanEvidence["newIssues"]> => {
    const found = await ports.sonar.searchIssues({ projectKey: project, ...scope, issueStatuses: ["OPEN", "CONFIRMED"] });
    return found.issues.map((i) => ({ key: i.key, rule: i.rule, message: i.message, file: componentPath(i.component, project), ...(i.line !== undefined ? { line: i.line } : {}) }));
  };

  return [
    {
      stepId: "worktree",
      stepKind: "activity",
      input: { sha: baseSha, branch: a.attempt.branch },
      handler: async () => {
        await ports.git.addWorktree(a.setup.cloneDir, worktree, a.attempt.branch, baseSha);
        return ok({ worktree });
      }
    },
    {
      stepId: "plan",
      stepKind: "activity",
      handler: () => {
        const code = readCode(worktree, a.task.file, a.task.startLine - 4, a.task.endLine + 4);
        const prompt = renderRepairPrompt(a.task, { ...(a.rule ? { rule: a.rule } : {}), code, testCommand: config.tests.command, previous: a.previous });
        return ok({ task: a.task, prompt });
      }
    },
    {
      stepId: "repair",
      stepKind: "activity",
      input: { tier: a.tier.name, model: a.tier.model },
      handler: async (ctx) => {
        const { prompt } = prior<{ prompt: string }>(ctx, "plan")!;
        run.ledger.append("tirion.started", { issue: a.item.issueKey, attempt: a.attempt.n, tier: a.tier.name, provider: a.tier.providerProfile, model: a.tier.model, sessionAlias: `oracle-${run.state.runId}-${a.item.issueKey}-a${a.attempt.n}` });
        const summary = await withHeartbeat(run, `Tirion repair of ${a.item.issueKey} (attempt ${a.attempt.n})`, () =>
          ports.tirion({ worktree, attemptDir: dir, prompt, outputSchema: REPAIR_OUTPUT_SCHEMA, sessionId: `oracle-${run.state.runId}-${a.item.issueKey}-a${a.attempt.n}`.slice(0, 128), tier: a.tier })
        );
        return ok(summary);
      }
    },
    {
      stepId: "diff",
      stepKind: "activity",
      handler: async () => {
        const diff = await ports.git.captureDiff(worktree, baseSha);
        writeFileSync(join(dir, "repair.patch"), diff.patch, "utf8");
        return ok({ files: diff.files, added: diff.added, removed: diff.removed });
      }
    },
    {
      stepId: "scope",
      stepKind: "activity",
      handler: (ctx) => {
        const diff = prior<{ files: never[]; added: number; removed: number }>(ctx, "diff")!;
        return ok(checkDiff({ ...diff, patch: "" }, a.task, config.tests.protectedPaths));
      }
    },
    {
      stepId: "tests",
      stepKind: "activity",
      handler: async (ctx) => {
        if (!localOk(ctx)) return skipped("an earlier check already failed");
        if (config.tests.command.length === 0) return ok({ configured: false, ran: false, total: 0, failing: [], baselineFailing: [], newlyFailing: [] } satisfies TestEvidence);
        const result = await withHeartbeat(run, `tests for ${a.item.issueKey}`, () =>
          ports.tests({ command: config.tests.command, cwd: worktree, evidenceDir: dir, label: "repair", timeoutSec: config.tests.timeoutSec })
        );
        const baseline = a.setup.baselineTests;
        const evidence: TestEvidence = {
          configured: result.configured,
          ran: result.ran,
          ...(result.error ? { error: result.error } : !baseline.ran && baseline.configured ? { error: `the baseline test run failed too (${baseline.error ?? "unknown"}), so there is nothing to compare against` } : {}),
          total: result.total,
          failing: result.failing,
          baselineFailing: baseline.failing,
          newlyFailing: result.ran && baseline.ran ? newlyFailing(result, baseline) : []
        };
        // Without a baseline to compare with, "no new failures" cannot be shown.
        if (!baseline.ran && baseline.configured) evidence.ran = false;
        return ok(evidence);
      }
    },
    {
      stepId: "branch-scan",
      stepKind: "activity",
      handler: async (ctx) => {
        if (!config.sonar.preScanBranch) return skipped("pre-push branch analysis is turned off");
        if (!localOk(ctx)) return skipped("an earlier check already failed");
        const scan = await withHeartbeat(run, `SonarQube analysis of ${a.attempt.branch}`, () =>
          ports.scan({ baseDir: worktree, revision: baseSha, scope: { kind: "branch", branch: a.attempt.branch, target: sonarBase }, properties: config.sonar.properties, evidenceDir: join(dir, "branch-scan") })
        );
        if (!scan.ok) return ok({ ok: false, error: scan.error ?? "analysis failed", newIssues: [] });
        const newIssues = await scanNewIssues({ branch: a.attempt.branch });
        return ok({ ok: true, analysisId: scan.analysisId, ceTaskId: scan.ceTaskId, executedAt: scan.executedAt, gate: scan.gate?.status, newIssues });
      }
    },
    {
      stepId: "local-decision",
      stepKind: "activity",
      handler: (ctx) => ok(decideLocal(evidenceOf(ctx), countedSoFar + 1, a.task.maxAttempts))
    },
    {
      stepId: "commit",
      stepKind: "activity",
      handler: async (ctx) => {
        if (prior<Decision>(ctx, "local-decision")!.verdict !== "pass_local") return skipped("local checks did not pass");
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
        writeFileSync(bodyFile, renderPrBody({ run: run.state, item: a.item, task: a.task, attempt: a.attempt, tier: a.tier, tirion: tirionOf(ctx), evidence: evidenceOf(ctx), branchScan: prior(ctx, "branch-scan"), sonarHost: config.sonar.hostUrl, projectKey: project, stage: "draft" }), "utf8");
        const pr = await ports.github.openPullRequest({
          repo: prRepo,
          head: a.attempt.branch,
          base: config.target.baseBranch,
          title: `fix(${a.item.rule}): ${a.item.message}`.slice(0, 200),
          bodyFile,
          draft: config.github.draftPrs,
          labels: config.github.labels
        });
        return ok(pr);
      }
    },
    {
      stepId: "pr-scan",
      stepKind: "activity",
      handler: async (ctx) => {
        const pr = prior<{ number?: number; skipped?: boolean }>(ctx, "pr");
        if (!pr?.number) return skipped("no pull request");
        const key = String(pr.number);
        const scan = await withHeartbeat(run, `SonarQube analysis of PR #${key}`, () =>
          ports.scan({ baseDir: worktree, revision: prior<{ commit: string }>(ctx, "commit")!.commit, scope: { kind: "pullRequest", key, branch: a.attempt.branch, base: sonarBase }, properties: config.sonar.properties, evidenceDir: join(dir, "pr-scan") })
        );
        if (!scan.ok) return ok({ ok: false, error: scan.error ?? "analysis failed", newIssues: [], targetFixed: "unknown" });
        const newIssues = await scanNewIssues({ pullRequest: key });
        let targetFixed: boolean | "unknown" = "unknown";
        let targetCheck = "";
        try {
          const fixed = await ports.sonar.searchIssues({ projectKey: project, fixedInPullRequest: key, issues: [a.item.issueKey] });
          targetFixed = fixed.issues.some((i) => i.key === a.item.issueKey);
          targetCheck = `api/issues/search?fixedInPullRequest=${key}&issues=${a.item.issueKey} returned ${fixed.issues.length} issue(s)`;
        } catch (error) {
          targetCheck = `fixedInPullRequest could not be checked: ${(error as Error).message}`;
        }
        return ok({ ok: true, analysisId: scan.analysisId, ceTaskId: scan.ceTaskId, executedAt: scan.executedAt, gate: scan.gate?.status, newIssues, targetFixed, targetCheck });
      }
    },
    {
      stepId: "final-decision",
      stepKind: "activity",
      handler: (ctx) => {
        const local = prior<Decision>(ctx, "local-decision")!;
        if (local.verdict !== "pass_local") return ok(local);
        return ok(decideFinal(evidenceOf(ctx), countedSoFar + 1, a.task.maxAttempts));
      }
    },
    {
      stepId: "pr-finalize",
      stepKind: "activity",
      handler: async (ctx) => {
        const pr = prior<{ number?: number }>(ctx, "pr");
        if (!pr?.number) return skipped("no pull request");
        const decision = prior<Decision>(ctx, "final-decision")!;
        const commentFile = join(dir, "pr-verdict.md");
        writeFileSync(commentFile, renderPrVerdictComment({ decision, prScan: prior(ctx, "pr-scan"), runId: run.state.runId }), "utf8");
        await ports.github.commentPullRequest(prRepo, pr.number, commentFile);
        if (decision.verdict === "accept") {
          if (config.github.draftPrs) await ports.github.markReady(prRepo, pr.number);
          return ok({ finalState: "ready" });
        }
        if (decision.verdict === "escalate") return ok({ finalState: "draft" });
        await ports.github.closePullRequest(prRepo, pr.number, `O.R.A.C.L.E closed this attempt: ${decision.reasons.join("; ")}`);
        return ok({ finalState: "closed" });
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
  const t = result<TirionRunSummary>("repair");
  if (t) {
    attempt.tirion = {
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
  const decision = result<Decision>("final-decision") ?? result<Decision>("local-decision");
  if (decision) attempt.decision = decision;
  const commit = result<{ commit?: string }>("commit");
  if (commit?.commit) attempt.commit = commit.commit;
  const branchScan = result<{ analysisId?: string }>("branch-scan");
  if (branchScan?.analysisId) attempt.branchAnalysisId = branchScan.analysisId;
  const prScan = result<{ analysisId?: string }>("pr-scan");
  if (prScan?.analysisId) attempt.prAnalysisId = prScan.analysisId;
  const pr = result<{ number?: number; url?: string; createdAt?: string }>("pr");
  if (pr?.number && pr.url) attempt.pr = { number: pr.number, url: pr.url, createdAt: pr.createdAt ?? "" };
  const finalize = result<{ finalState?: "ready" | "closed" | "draft" }>("pr-finalize");
  if (attempt.pr && finalize?.finalState) attempt.pr.finalState = finalize.finalState;
}

function evidenceSummary(receipt: OmegaDurableTaskEpochReceipt): RepairEvidence | undefined {
  const result = <T>(id: string) => receipt.steps.find((s) => s.stepId === id && s.status === "succeeded")?.result as T | undefined;
  const t = result<TirionRunSummary>("repair");
  if (!t) return undefined;
  const evidence: RepairEvidence = { tirion: { outcome: t.outcome, ...(t.detail ? { detail: t.detail } : {}) } };
  const scope = result<RepairEvidence["diff"]>("scope");
  if (scope) evidence.diff = scope;
  const tests = result<TestEvidence & { skipped?: boolean }>("tests");
  if (tests && !tests.skipped) evidence.tests = tests;
  const branch = result<ScanEvidence & { skipped?: boolean }>("branch-scan");
  if (branch && !branch.skipped) evidence.branchScan = branch;
  const pr = result<RepairEvidence["pr"] & { skipped?: boolean }>("pr-scan");
  if (pr && !pr.skipped) evidence.pr = pr;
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
    metadata: { runId: run.state.runId, issueKey: a.item.issueKey, attempt: a.attempt.n, tier: a.tier.name }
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
      return toJson({ outcome: r.outcome, exitCode: r.exitCode, sessionId: r.sessionId, model: r.model, provider: r.provider, modelSteps: r.modelSteps, providerRequests: r.providerRequests, tokens: r.tokens, durationMs: r.durationMs, claimFixed: (r.claim as { fixed?: boolean } | undefined)?.fixed });
    case "scope":
      return toJson({ files: r.files, added: r.added, removed: r.removed, violations: r.violations });
    case "tests":
      return toJson({ ran: r.ran, total: r.total, failing: (r.failing as unknown[] | undefined)?.length, newlyFailing: r.newlyFailing, error: r.error });
    case "branch-scan":
    case "pr-scan":
      return toJson({ ok: r.ok, analysisId: r.analysisId, ceTaskId: r.ceTaskId, executedAt: r.executedAt, gate: r.gate, newIssues: (r.newIssues as unknown[] | undefined)?.length, targetFixed: r.targetFixed, targetCheck: r.targetCheck, error: r.error });
    case "local-decision":
    case "final-decision":
      return toJson({ verdict: r.verdict, failed: r.failed, unchecked: r.unchecked, reasons: r.reasons });
    case "commit":
      return toJson({ commit: r.commit });
    case "push":
      return toJson({ pushed: r.pushed, repo: r.repo });
    case "pr":
      return toJson({ number: r.number, url: r.url, createdAt: r.createdAt });
    case "pr-finalize":
      return toJson({ finalState: r.finalState });
    default:
      return {};
  }
}

// ---------------------------------------------------------------------------------------------
// The repair loop.
// ---------------------------------------------------------------------------------------------

export async function repairLoop(run: RunContext, journal: FileOmegaDurableTaskJournalStore, setup: SetupResult): Promise<void> {
  const { config, state, ports } = run;
  const issuesByKey = new Map(setup.issues.map((i) => [i.key, i]));
  const rules = new Map<string, SonarRule | undefined>();
  const pace = pacingSeconds(config.run);
  run.ledger.append("loop.started", { queued: state.queue.length, pacingSeconds: pace, deadline: state.deadline, tiers: config.tirion.providers.map((t) => `${t.name} (${t.providerProfile}/${t.model})`) });

  for (const key of state.queue) {
    const item = state.issues[key]!;
    if (item.status !== "queued" && item.status !== "in_progress") continue;
    const issue = issuesByKey.get(key);
    if (!issue) {
      item.status = "escalated";
      item.finalReasons = ["the issue is no longer in the baseline analysis"];
      continue;
    }
    if (!rules.has(issue.rule)) rules.set(issue.rule, await ports.sonar.rule(issue.rule));
    const rule = rules.get(issue.rule);
    const ranked = { issue, file: item.file, scopeFiles: item.scopeFiles, effortMinutes: 0, worstSeverity: item.severity, qualities: item.qualities, score: item.score, factors: item.factors, notes: item.notes };
    const task = planRepair(ranked, rule, config);

    while (item.status === "queued" || item.status === "in_progress") {
      if (run.stop.requested) return;
      if (ports.now() >= new Date(state.deadline)) {
        run.stop.requested = true;
        run.stop.reason = "the run's time limit was reached";
        return;
      }
      const counted = item.attempts.filter((x) => x.counted).length;
      const uncounted = item.attempts.filter((x) => !x.counted).length;
      const infraErrors = item.attempts.filter((x) => x.interrupted?.startsWith("error")).length;
      if (uncounted >= MAX_UNCOUNTED_ATTEMPTS || infraErrors >= MAX_INFRA_ERRORS) {
        item.status = "escalated";
        item.finalReasons = [infraErrors >= MAX_INFRA_ERRORS ? "repeated infrastructure errors while repairing (see the evidence log)" : "no model provider could take the repair"];
        persist(run);
        break;
      }

      // Resume an attempt that a crash interrupted, or start the next one.
      const open = item.attempts.find((x) => !x.endedAt);
      let attempt: AttemptRecord;
      let tier: ProviderTier;
      let takeOver: string[] = [];
      let pacingBefore: string | undefined = state.lastRepairStartAt;
      if (open) {
        attempt = open;
        tier = config.tirion.providers.find((t) => t.name === open.tier) ?? config.tirion.providers[0]!;
        const plan = await planOmegaDurableTaskRecovery({ taskId: `repair:${key}`, epochId: open.epochId, journal, staleAfterMs: 0 });
        const unsafe = [...(plan.unsafeStartedStepIds ?? [])];
        if (unsafe.includes("repair")) {
          open.endedAt = ports.now().toISOString();
          open.counted = false;
          open.interrupted = "interrupted: the run stopped while Tirion was repairing; the attempt is abandoned rather than re-run";
          run.ledger.append("attempt.interrupted", { issue: key, attempt: open.n, reason: open.interrupted });
          await ports.git.removeWorktree(setup.cloneDir, join(run.runDir, "worktrees", `${key}-a${open.n}`), open.branch);
          persist(run);
          continue;
        }
        takeOver = unsafe;
        run.ledger.append("attempt.resumed", { issue: key, attempt: open.n, recovery: plan.decision, takeOver });
      } else {
        // Pace the run, then pick a model tier.
        const notBefore = nextRepairNotBefore(state.lastRepairStartAt ? new Date(state.lastRepairStartAt) : undefined, pace);
        if (notBefore && notBefore > ports.now()) {
          await waitUntil(run, notBefore, "pacing: spreading repairs across the run");
          continue;
        }
        const choice = chooseTier(config.tirion.providers, state.providers, ports.now());
        if (choice.kind === "wait") {
          await waitUntil(run, choice.until, `every model tier is resting: ${choice.reason}`);
          continue;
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
          evidenceDir: join(run.runDir, "attempts", key, `a${n}`)
        };
        item.attempts.push(attempt);
        item.status = "in_progress";
        pacingBefore = state.lastRepairStartAt;
        state.lastRepairStartAt = attempt.startedAt;
        persist(run);
        run.ledger.append("attempt.started", { issue: key, rule: item.rule, file: item.file, attempt: n, countedAttempt: counted + 1, maxAttempts: task.maxAttempts, tier: tier.name, model: tier.model, branch: attempt.branch });
      }

      const previous: PreviousAttempt[] = item.attempts
        .filter((x) => x !== attempt && x.decision && x.counted)
        .map((x) => ({ attempt: x.n, outcome: x.decision!.verdict, reasons: x.decision!.reasons }));
      let receipt: OmegaDurableTaskEpochReceipt;
      try {
        receipt = await runAttempt(run, journal, { setup, item, issue, ...(rule ? { rule } : {}), task, tier, attempt, previous }, takeOver);
      } catch (error) {
        receipt = { status: "failed", steps: [], summary: (error as Error).message } as unknown as OmegaDurableTaskEpochReceipt;
      }
      absorbReceipt(attempt, receipt);
      const evidence = evidenceSummary(receipt);
      if (evidence) attempt.evidence = evidence;
      attempt.endedAt = ports.now().toISOString();

      // Provider bookkeeping.
      const t = receipt.steps.find((s) => s.stepId === "repair" && s.status === "succeeded")?.result as TirionRunSummary | undefined;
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
        if (decision.verdict === "provider_retry") {
          attempt.counted = false;
          // The provider failed before doing the work: the next tier may start without a pacing wait.
          if (pacingBefore === undefined) delete state.lastRepairStartAt;
          else state.lastRepairStartAt = pacingBefore;
        }
        run.ledger.append("attempt.finished", { issue: key, attempt: attempt.n, verdict: decision.verdict, failed: decision.failed, unchecked: decision.unchecked, reasons: decision.reasons, pr: attempt.pr ? toJson(attempt.pr) : null });
        if (decision.verdict === "accept") {
          item.status = "verified";
          item.finalReasons = decision.reasons;
        } else if (decision.verdict === "reject") {
          item.status = "rejected";
          item.finalReasons = decision.reasons;
        } else if (decision.verdict === "escalate") {
          item.status = "escalated";
          item.finalReasons = decision.reasons;
        }
      }
      // A pushed branch lives on in its PR; the local worktree is no longer needed.
      await ports.git.removeWorktree(setup.cloneDir, join(run.runDir, "worktrees", `${key}-a${attempt.n}`), attempt.branch).catch(() => undefined);
      persist(run);
    }
  }
}

/** Marks every issue that never got a final verdict, at the end of the run. */
export function closeOut(run: RunContext, reason: string): void {
  for (const key of run.state.queue) {
    const item = run.state.issues[key]!;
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
