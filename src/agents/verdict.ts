// The last word. The fixed policy in pipeline/decide.ts decides; the verifier agent can only make
// that stricter. There is exactly one way to "accept", and it is the policy saying accept and nobody
// objecting: no review result can turn any other verdict into accept.
//
// "Nobody objecting" needs somebody who looked. A verifier that was asked and could not answer (a limit,
// an outage, an answer that could not be read) has not agreed, so a fix that passed every check then
// waits for a person. A team that is switched off is not asked at all (the review step is skipped and
// this function is not called), and the policy alone decides.

import type { Decision } from "../pipeline/decide.ts";
import type { ReviewResult } from "./team.ts";

type Review = Pick<ReviewResult, "kind"> & { reasons?: string[]; reason?: string };

/** Starts every reason of a fix that passed all checks but got no opinion; `underReview` (report/review.ts) reads it back. */
export const NO_OPINION = "every check passed, but the Verifier gave no opinion";

export function finalVerdict(policy: Decision, review: Review): Decision {
  if (policy.verdict !== "accept") return policy;
  if (review.kind === "doubt") {
    const reasons = (review.reasons ?? []).map((r) => `verifier doubts the repair: ${r}`);
    return { ...policy, verdict: "escalate", reasons: reasons.length > 0 ? reasons : ["the verifier doubts the repair, so a person should review it"] };
  }
  // A verifier that wants another attempt does not agree the repair is fine, even though the checks passed.
  if (review.kind === "rework") return { ...policy, verdict: "escalate", reasons: ["the verifier asked for a different repair although every check passed, so a person should review it"] };
  if (review.kind === "unavailable") {
    const why = (review.reason ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
    return { ...policy, verdict: "escalate", reasons: [`${NO_OPINION}${why === "" ? "" : ` (${why})`}, so a person should look at the fix`] };
  }
  return policy;
}
