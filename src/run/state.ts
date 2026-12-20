// The run's state file (runs/<runId>/state.json): an index of what happened to every issue and
// every attempt, written atomically after each change. Omega's durable-task journal holds the
// step results themselves; this file is what the report and a resumed run read.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { Decision, RepairEvidence } from "../pipeline/decide.ts";
import type { RankFactors } from "../pipeline/prioritise.ts";
import type { ProviderState } from "../repair/providers.ts";

export type IssueStatus = "queued" | "in_progress" | "verified" | "rejected" | "escalated" | "not_reached";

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
  tirion?: {
    outcome: string;
    exitCode: number | null;
    sessionId?: string;
    modelSteps?: number;
    providerRequests?: number;
    tokens?: { input: number; output: number; cachedInput: number };
    durationMs: number;
    claim?: { summary?: string; fixed?: boolean };
  };
  evidence?: RepairEvidence;
  decision?: Decision;
  commit?: string;
  branchAnalysisId?: string;
  prAnalysisId?: string;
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
}

export interface DeferredRecord {
  issueKey: string;
  rule: string;
  file: string;
  line?: number;
  message: string;
  reason: string;
  issueUrl: string;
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
  baseline?: {
    sha: string;
    subject: string;
    committedAt: string;
    analysisId?: string;
    ceTaskId?: string;
    analysedAt?: string;
    gate?: string;
    openIssues: number;
    tests?: { configured: boolean; ran: boolean; total: number; failing: number; error?: string };
  };
  queue: string[];
  issues: Record<string, IssueRecord>;
  deferred: DeferredRecord[];
  providers: ProviderState;
  lastRepairStartAt?: string;
  resumes: string[];
}

export function saveState(path: string, state: RunState): void {
  mkdirSync(dirname(path), { recursive: true });
  const temp = `${path}.tmp`;
  writeFileSync(temp, JSON.stringify(state, null, 2), "utf8");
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
