// The run's state file (runs/<runId>/state.json): an index of what happened to every issue and
// every attempt, written atomically after each change. Omega's durable-task journal holds the
// step results themselves; this file is what the report and a resumed run read.

import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { WorkOrder } from "../agents/answers.ts";
import type { Decision, RepairEvidence } from "../pipeline/decide.ts";
import type { PauseRecord } from "./progress.ts";
import type { RankFactors } from "../pipeline/prioritise.ts";
import type { ProviderState } from "../repair/providers.ts";

export type IssueStatus = "queued" | "in_progress" | "verified" | "rejected" | "escalated" | "not_reached";

/** Which model answered for which agent, as the team's trace says (kept so the report can name them). */
export interface TeamModel {
  agent: string;
  model: string;
}

/** What the planning team (Scout, Planner, Engineer) said before the repair. The rest of the trace stays in the journal and the evidence log. */
export interface TeamTriage {
  kind: "work_order" | "needs_person" | "unavailable";
  /** The agents that took part and their models. Absent when no model was asked (a rework order) and in older runs. */
  agents?: TeamModel[];
  /** `rework`: the order came from the verifier of an earlier attempt, so no model was asked for it. */
  source?: "team" | "rework";
  order?: WorkOrder;
  reason?: string;
}

/** What the verifier said after the repair; a `rework` carries the work order for the next attempt. */
export interface TeamReview {
  kind: "confirm" | "doubt" | "rework" | "unavailable";
  /** The agents that took part and their models (absent in older runs). */
  agents?: TeamModel[];
  reasons?: string[];
  reason?: string;
  order?: WorkOrder;
}

/**
 * The recorded decision: the final verdict (what the run acted on) and, beside it, who said what.
 * `policy` is the fixed policy's own verdict from decide(); `review` is the team's, when it was asked.
 */
export interface RecordedDecision extends Decision {
  policy?: Decision;
  review?: TeamReview;
}

export interface AttemptRecord {
  n: number;
  epochId: string;
  /** Whether it counts against the issue's attempt budget (provider failures and crashes do not). */
  counted: boolean;
  tier?: string;
  model?: string;
  startedAt: string;
  endedAt?: string;
  branch: string;
  evidenceDir: string;
  /** The baseline (setup epoch and commit) this attempt repaired. */
  baselineEpoch: string;
  baselineSha: string;
  tirion?: {
    outcome: string;
    exitCode: number | null;
    sessionId?: string;
    /** How often the repair was paused and continued in the same session. */
    continued?: number;
    modelSteps?: number;
    providerRequests?: number;
    tokens?: { input: number; output: number; cachedInput: number };
    durationMs: number;
    claim?: { summary?: string; fixed?: boolean };
  };
  evidence?: RepairEvidence;
  /** The planning team's triage of this attempt (absent when the team was not asked, or in runs from before it existed). */
  team?: { triage?: TeamTriage };
  decision?: RecordedDecision;
  commit?: string;
  /** Analysis of the repaired code in the verification project, and the baseline analysis it was compared with. */
  verifyAnalysisId?: string;
  verifyBaselineAnalysisId?: string;
  pr?: { number: number; url: string; createdAt: string; finalState?: "ready" | "closed" | "draft" };
  /** Set when the attempt ended without a decision (crash, infrastructure error). */
  interrupted?: string;
}

export interface IssueRecord {
  issueKey: string;
  rule: string;
  ruleName: string;
  message: string;
  file: string;
  line?: number;
  severity: string;
  qualities: string[];
  score: number;
  factors: RankFactors;
  notes: string[];
  scopeFiles: string[];
  status: IssueStatus;
  attempts: AttemptRecord[];
  finalReasons: string[];
  issueUrl: string;
  /** When SonarQube dates the issue (its introducing commit), if known. */
  introducedAt?: string;
  /** The baseline epoch whose analysis this record reflects (refreshed on re-sync while queued). */
  seenAt: string;
}

export interface BaselineRecord {
  epoch: string;
  sha: string;
  subject: string;
  committedAt: string;
  pinnedAt: string;
  analysisId?: string;
  ceTaskId?: string;
  analysedAt?: string;
  gate?: string;
  openIssues: number;
  verifyAnalysisId?: string;
  verifyIssues?: number;
  tests?: { configured: boolean; ran: boolean; runs: number; total: number; failing: number; flaky: number; error?: string };
  newIssues: number;
}

export interface DeferredRecord {
  issueKey: string;
  rule: string;
  file: string;
  line?: number;
  message: string;
  reason: string;
  issueUrl: string;
  /** Set when the issue was left alone because it already has these open pull requests. */
  pullRequests?: { number: number; url: string }[];
}

export interface RunState {
  format: "oracle-run-state/v1";
  runId: string;
  startedAt: string;
  /** The run stops starting new work at this time. */
  deadline: string;
  status: "running" | "finished";
  stopReason?: string;
  finishedAt?: string;
  configFingerprint: string;
  environment: Record<string, string | undefined>;
  target: { repo: string; prRepo: string; baseBranch: string; projectKey: string; sonarMainBranch?: string };
  /** The current baseline (the newest pinned commit). */
  baseline?: BaselineRecord;
  /** Every baseline the run pinned, oldest first (more than one when the base branch moved during the run). */
  baselines: BaselineRecord[];
  lastSyncAt?: string;
  queue: string[];
  /** The baseline epoch the queue was last built from; behind `baselines` only if a crash came in between. */
  queueEpoch?: string;
  issues: Record<string, IssueRecord>;
  deferred: DeferredRecord[];
  providers: ProviderState;
  lastRepairStartAt?: string;
  resumes: string[];
  /** Every pause and crash, with what was going on; absent in runs from before pausing existed. */
  pauses?: PauseRecord[];
}

export function saveState(path: string, state: RunState): void {
  mkdirSync(dirname(path), { recursive: true });
  const temp = `${path}.tmp`;
  // On disk before it replaces the old file: a power cut must never leave an empty state.
  const fd = openSync(temp, "w");
  try {
    writeFileSync(fd, JSON.stringify(state, null, 2), "utf8");
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  renameSync(temp, path);
}

export function loadState(path: string): RunState | undefined {
  if (!existsSync(path)) return undefined;
  return JSON.parse(readFileSync(path, "utf8")) as RunState;
}

export function newRunId(now: Date = new Date()): string {
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z").replace("T", "-");
  return `${stamp}-${Math.random().toString(36).slice(2, 6)}`;
}
