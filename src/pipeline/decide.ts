// Stage 06 · Decide. A fixed policy that maps evidence to a verdict. No model is involved, and the
// repairer's own claim never decides anything: only tests, the diff and SonarQube do.
//
// Verdicts:
//   pass_local      local checks passed; push a draft PR and let SonarQube analyse it
//   accept          independently verified, including SonarQube's PR analysis
//   retry           this attempt failed a check; another attempt is allowed
//   reject          failed, and the attempt budget is spent
//   escalate        needs a person (e.g. the evidence could not be collected, or no tests exist)
//   provider_retry  the model provider failed (usage limit, outage); does not count as an attempt

import type { AcceptanceCriterion } from "./plan.ts";

export type TirionOutcomeKind =
  | "success"
  | "quota"
  | "provider_unavailable"
  | "config_error"
  | "permission_denied"
  | "step_limit"
  | "timeout"
  | "invalid_output"
  | "failed";

export type CriterionId = AcceptanceCriterion["id"];

export interface DiffEvidence {
  files: string[];
  added: number;
  removed: number;
  /** Each bound the diff breaks, with the criterion it fails. */
  violations: { criterion: CriterionId; detail: string }[];
}

export interface TestEvidence {
  configured: boolean;
  /** The suite ran to completion (failures allowed). False when it could not run or timed out. */
  ran: boolean;
  error?: string;
  total: number;
  failing: string[];
  baselineFailing: string[];
  newlyFailing: string[];
}

export interface ScanEvidence {
  ok: boolean;
  error?: string;
  gate?: "OK" | "WARN" | "ERROR" | "NONE";
  newIssues: { key: string; rule: string; message: string; file: string; line?: number }[];
}

export interface PrEvidence extends ScanEvidence {
  /** Whether SonarQube lists the targeted issue as fixed by the PR; "unknown" when it could not tell. */
  targetFixed: boolean | "unknown";
}

export interface RepairEvidence {
  tirion: { outcome: TirionOutcomeKind; detail?: string; claimFixed?: boolean; claimSummary?: string };
  diff?: DiffEvidence;
  tests?: TestEvidence;
  branchScan?: ScanEvidence;
  pr?: PrEvidence;
}

export type Verdict = "pass_local" | "accept" | "retry" | "reject" | "escalate" | "provider_retry";

export interface Decision {
  verdict: Verdict;
  /** Criteria the evidence shows as failed. */
  failed: CriterionId[];
  /** Criteria that could not be checked (counted against acceptance, never as passes). */
  unchecked: CriterionId[];
  reasons: string[];
}

const failOrRetry = (failed: CriterionId[], reasons: string[], attemptsUsed: number, maxAttempts: number, unchecked: CriterionId[] = []): Decision => ({
  verdict: attemptsUsed < maxAttempts ? "retry" : "reject",
  failed,
  unchecked,
  reasons
});

/** The decision after the repair and the local checks (diff, tests, optional branch scan). */
export function decideLocal(evidence: RepairEvidence, attemptsUsed: number, maxAttempts: number): Decision {
  const { tirion, diff, tests, branchScan } = evidence;
  if (tirion.outcome === "quota" || tirion.outcome === "provider_unavailable" || tirion.outcome === "config_error") {
    return { verdict: "provider_retry", failed: [], unchecked: [], reasons: [`model provider problem (${tirion.outcome})${tirion.detail ? `: ${tirion.detail}` : ""}`] };
  }
  if (tirion.outcome === "permission_denied") {
    return { verdict: "escalate", failed: [], unchecked: [], reasons: [`the repair needed an action outside its permissions and was stopped${tirion.detail ? `: ${tirion.detail}` : ""}`] };
  }
  if (tirion.outcome === "step_limit" || tirion.outcome === "timeout" || tirion.outcome === "failed") {
    return failOrRetry([], [`the repair did not finish (${tirion.outcome})${tirion.detail ? `: ${tirion.detail}` : ""}`], attemptsUsed, maxAttempts);
  }
  // success or invalid_output: the answer format does not matter, the change is verified on its own.
  if (!diff || diff.files.length === 0) {
    if (tirion.claimFixed === false) {
      return { verdict: "escalate", failed: ["target_fixed"], unchecked: [], reasons: [`no change made; the repairer reported it cannot fix this within the bounds${tirion.claimSummary ? `: ${tirion.claimSummary}` : ""}`] };
    }
    return failOrRetry(["target_fixed"], ["the repair made no change to the code"], attemptsUsed, maxAttempts);
  }
  const failed: CriterionId[] = [];
  const unchecked: CriterionId[] = [];
  const reasons: string[] = [];
  for (const violation of diff.violations) {
    if (!failed.includes(violation.criterion)) failed.push(violation.criterion);
    reasons.push(violation.detail);
  }
  if (!tests || !tests.configured) {
    unchecked.push("no_new_test_failures");
  } else if (!tests.ran) {
    return { verdict: "escalate", failed, unchecked: ["no_new_test_failures"], reasons: [...reasons, `the tests could not be run: ${tests.error ?? "unknown error"}`] };
  } else if (tests.newlyFailing.length > 0) {
    failed.push("no_new_test_failures");
    reasons.push(`${tests.newlyFailing.length} test(s) newly failing: ${tests.newlyFailing.slice(0, 5).join(", ")}${tests.newlyFailing.length > 5 ? ", ..." : ""}`);
  }
  if (branchScan) {
    if (!branchScan.ok) {
      if (failed.length > 0) return failOrRetry(failed, reasons, attemptsUsed, maxAttempts, unchecked);
      return { verdict: "escalate", failed, unchecked: [...unchecked, "no_new_issues", "gate_ok"], reasons: [...reasons, `the SonarQube analysis of the repair failed: ${branchScan.error ?? "unknown error"}`] };
    }
    if (branchScan.newIssues.length > 0) {
      failed.push("no_new_issues");
      reasons.push(`the change introduces ${branchScan.newIssues.length} new SonarQube issue(s): ${branchScan.newIssues.slice(0, 3).map((i) => `${i.rule} at ${i.file}${i.line ? `:${i.line}` : ""}`).join(", ")}`);
    }
    if (branchScan.gate === "ERROR") {
      failed.push("gate_ok");
      reasons.push("the quality gate fails on the changed code");
    }
  }
  if (failed.length > 0) return failOrRetry(failed, reasons, attemptsUsed, maxAttempts, unchecked);
  return { verdict: "pass_local", failed: [], unchecked, reasons: reasons.length > 0 ? reasons : ["local checks passed"] };
}

/** The final decision, after the draft PR has been analysed by SonarQube. */
export function decideFinal(evidence: RepairEvidence, attemptsUsed: number, maxAttempts: number): Decision {
  const local = decideLocal(evidence, attemptsUsed, maxAttempts);
  if (local.verdict !== "pass_local") return local;
  const pr = evidence.pr;
  const unchecked = [...local.unchecked];
  if (!pr) return { verdict: "escalate", failed: [], unchecked: [...unchecked, "target_fixed"], reasons: ["the pull request was not analysed"] };
  if (!pr.ok) {
    return { verdict: "escalate", failed: [], unchecked: [...unchecked, "target_fixed", "no_new_issues", "gate_ok"], reasons: [`the SonarQube analysis of the pull request failed: ${pr.error ?? "unknown error"}`] };
  }
  const failed: CriterionId[] = [];
  const reasons: string[] = [];
  if (pr.targetFixed === false) {
    failed.push("target_fixed");
    reasons.push("SonarQube still reports the targeted issue on the pull request");
  }
  if (pr.newIssues.length > 0) {
    failed.push("no_new_issues");
    reasons.push(`the pull request introduces ${pr.newIssues.length} new SonarQube issue(s)`);
  }
  if (pr.gate === "ERROR") {
    failed.push("gate_ok");
    reasons.push("the quality gate fails on the pull request");
  }
  if (failed.length > 0) return failOrRetry(failed, reasons, attemptsUsed, maxAttempts, unchecked);
  if (pr.targetFixed === "unknown") unchecked.push("target_fixed");
  if (unchecked.length > 0) {
    return {
      verdict: "escalate",
      failed: [],
      unchecked,
      reasons: [`passed every check that could run, but these could not be checked: ${unchecked.join(", ")}; a person should review it`]
    };
  }
  return { verdict: "accept", failed: [], unchecked: [], reasons: ["verified: target issue fixed, no new issues, quality gate OK, no new test failures, diff within bounds"] };
}
