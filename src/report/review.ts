// "Fix under review": a fix that passed every check (the fixed policy said accept) but that the Verifier gave
// no opinion on, so it waits for a person. Its status is `escalated` like any other that needs a person; this
// one helper tells them apart, and the reports and the dashboard all ask it. Runs from before it existed have
// no such fix: they either accepted (status `verified`) or never recorded the policy beside the review.

import type { AttemptRecord, IssueRecord, RecordedDecision } from "../run/state.ts";

/** Whether a recorded decision is an accepted-by-policy fix that was held back only because the Verifier was unavailable. */
export function isUnderReview(decision: Pick<RecordedDecision, "verdict" | "policy" | "review"> | undefined): boolean {
  return decision?.verdict === "escalate" && decision.policy?.verdict === "accept" && decision.review?.kind === "unavailable";
}

/** The attempt that left the issue under review, or undefined when the issue is not under review. */
export function reviewAttempt(item: IssueRecord): AttemptRecord | undefined {
  if (item.status !== "escalated") return undefined;
  const last = [...item.attempts].reverse().find((a) => a.decision);
  return last && isUnderReview(last.decision) ? last : undefined;
}

export const underReview = (item: IssueRecord): boolean => reviewAttempt(item) !== undefined;
