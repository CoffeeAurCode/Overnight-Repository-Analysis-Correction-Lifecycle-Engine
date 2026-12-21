// Stage 06 · Decide. A fixed policy that maps evidence to a verdict. No model is involved, and the
// repairer's own account never decides anything: only the diff, the tests and SonarQube do.
//
// Verdicts:
//   accept          independently verified: open a pull request
//   retry           this attempt failed a check; another attempt is allowed
//   reject          failed, and the attempt budget is spent
//   escalate        needs a person (the evidence could not be collected, or the repairer says the
//                   issue cannot be fixed within the bounds)
//   provider_retry  the model provider failed (usage limit, outage); does not count as an attempt
//
// When Tirion stopped early (step limit, timeout, a refused permission, its own completion check)
// but left a change behind, that change is still verified on its own merits: the verdict depends
// on the evidence, not on how the repairer felt about its work.

import type { AcceptanceCriterion } from "./plan.ts";

export type TirionOutcomeKind =
  | "success"
  | "quota"
  | "provider_unavailable"
  | "config_error"
  | "permission_denied"
  | "step_limit"
  | "timeout"
  | "incomplete"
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
  /** Tests that failed in any baseline run (known failures, including flaky ones). */
  baselineFailing: string[];
  newlyFailing: string[];
}

export interface SonarEvidence {
  ok: boolean;
  error?: string;
  /** Analysis of the repaired code (verification project) and of the baseline it is compared with. */
  analysisId?: string;
  baselineAnalysisId?: string;
  targetFixed: boolean | "unknown";
  target?: { rule: string; file: string; before: number; after: number };
  newIssues: { rule: string; file: string; line?: number; message: string }[];
  alsoFixed?: { rule: string; file: string; fixed: number }[];
}

export interface RepairEvidence {
  tirion: { outcome: TirionOutcomeKind; detail?: string; claimFixed?: boolean; claimSummary?: string };
  diff?: DiffEvidence;
  tests?: TestEvidence;
  sonar?: SonarEvidence;
}

export type Verdict = "accept" | "retry" | "reject" | "escalate" | "provider_retry";

export interface Decision {
  verdict: Verdict;
  /** Criteria the evidence shows as failed. */
  failed: CriterionId[];
  /** Criteria that could not be checked (counted against acceptance, never as passes). */
  unchecked: CriterionId[];
  reasons: string[];
}

const PROVIDER_OUTCOMES: TirionOutcomeKind[] = ["quota", "provider_unavailable", "config_error"];

/**
 * The reason no further (expensive) checks are worth running for this attempt, if there is one:
 * a provider failure, no change at all, a diff outside its bounds, or tests that newly fail.
 */
export function blockedBefore(evidence: RepairEvidence, stage: "tests" | "sonar"): string | undefined {
  if (PROVIDER_OUTCOMES.includes(evidence.tirion.outcome)) return `model provider problem (${evidence.tirion.outcome})`;
  if (!evidence.diff || evidence.diff.files.length === 0) return "the repair made no change";
  if (evidence.diff.violations.length > 0) return "the diff breaks its bounds";
  if (stage === "sonar" && evidence.tests?.configured && (!evidence.tests.ran || evidence.tests.newlyFailing.length > 0)) return "the tests did not pass";
  return undefined;
}

export function decide(evidence: RepairEvidence, attemptsUsed: number, maxAttempts: number): Decision {
  const { tirion, diff, tests, sonar } = evidence;
  const failOrRetry = (failed: CriterionId[], reasons: string[], unchecked: CriterionId[] = []): Decision => ({
    verdict: attemptsUsed < maxAttempts ? "retry" : "reject",
    failed,
    unchecked,
    reasons
  });
  const stoppedNote = tirion.outcome !== "success" && tirion.outcome !== "invalid_output" ? `Tirion stopped early (${tirion.outcome}${tirion.detail ? `: ${tirion.detail}` : ""})` : undefined;

  if (PROVIDER_OUTCOMES.includes(tirion.outcome)) {
    return { verdict: "provider_retry", failed: [], unchecked: [], reasons: [`model provider problem (${tirion.outcome})${tirion.detail ? `: ${tirion.detail}` : ""}`] };
  }
  if (!diff || diff.files.length === 0) {
    if (tirion.outcome === "permission_denied") {
      return { verdict: "escalate", failed: [], unchecked: [], reasons: [`the repair needed an action outside its permissions and made no change${tirion.detail ? `: ${tirion.detail}` : ""}`] };
    }
    if (tirion.claimFixed === false) {
      return { verdict: "escalate", failed: ["target_fixed"], unchecked: [], reasons: [`no change made; the repairer reported it cannot fix this within the bounds${tirion.claimSummary ? `: ${tirion.claimSummary}` : ""}`] };
    }
    return failOrRetry(["target_fixed"], [stoppedNote ? `${stoppedNote}, and it made no change to the code` : "the repair made no change to the code"]);
  }

  const failed: CriterionId[] = [];
  const unchecked: CriterionId[] = [];
  const reasons: string[] = [];
  for (const violation of diff.violations) {
    if (!failed.includes(violation.criterion)) failed.push(violation.criterion);
    reasons.push(violation.detail);
  }

  if (!tests || !tests.configured) unchecked.push("no_new_test_failures");
  else if (!tests.ran) {
    if (failed.length > 0) return failOrRetry(failed, reasons);
    return { verdict: "escalate", failed, unchecked: ["no_new_test_failures"], reasons: [`the tests could not be run: ${tests.error ?? "unknown error"}`] };
  } else if (tests.newlyFailing.length > 0) {
    failed.push("no_new_test_failures");
    reasons.push(`${tests.newlyFailing.length} test(s) newly failing: ${tests.newlyFailing.slice(0, 5).join(", ")}${tests.newlyFailing.length > 5 ? ", ..." : ""}`);
  }

  if (failed.length > 0) return failOrRetry(failed, stoppedNote ? [...reasons, stoppedNote] : reasons, unchecked);

  if (!sonar) return { verdict: "escalate", failed, unchecked: [...unchecked, "target_fixed", "no_new_issues"], reasons: ["the change was not analysed by SonarQube"] };
  if (!sonar.ok) {
    return { verdict: "escalate", failed, unchecked: [...unchecked, "target_fixed", "no_new_issues"], reasons: [`the SonarQube analysis of the change could not be completed: ${sonar.error ?? "unknown error"}`] };
  }
  if (sonar.targetFixed === false) {
    failed.push("target_fixed");
    reasons.push(`SonarQube still reports ${sonar.target ? `${sonar.target.after} × ${sonar.target.rule} in ${sonar.target.file} (baseline ${sonar.target.before})` : "the targeted issue"}`);
  }
  if (sonar.newIssues.length > 0) {
    failed.push("no_new_issues");
    reasons.push(`the change introduces ${sonar.newIssues.length} new SonarQube issue(s): ${sonar.newIssues.slice(0, 3).map((i) => `${i.rule} at ${i.file}${i.line ? `:${i.line}` : ""}`).join(", ")}`);
  }
  if (failed.length > 0) return failOrRetry(failed, stoppedNote ? [...reasons, stoppedNote] : reasons, unchecked);
  if (sonar.targetFixed === "unknown") unchecked.push("target_fixed");
  if (unchecked.length > 0) {
    return {
      verdict: "escalate",
      failed: [],
      unchecked,
      reasons: [`passed every check that could run, but these could not be checked: ${unchecked.join(", ")}; a person should review it`, ...(stoppedNote ? [stoppedNote] : [])]
    };
  }
  return {
    verdict: "accept",
    failed: [],
    unchecked: [],
    reasons: [
      "verified: SonarQube no longer reports the targeted issue, the change introduces no new issues, no test newly fails, and the diff stays within its bounds",
      ...(stoppedNote ? [`${stoppedNote}, but its change passed every independent check`] : [])
    ]
  };
}
