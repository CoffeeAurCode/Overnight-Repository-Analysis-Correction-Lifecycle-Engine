// The last word. The fixed policy in pipeline/decide.ts decides; the verifier agent can only make
// that stricter. There is exactly one way to "accept", and it is the policy saying accept and nobody
// objecting: no review result can turn any other verdict into accept.

import type { Decision } from "../pipeline/decide.ts";
import type { ReviewResult } from "./team.ts";

type Review = Pick<ReviewResult, "kind"> & { reasons?: string[]; reason?: string };

export function finalVerdict(policy: Decision, review: Review): Decision {
  if (policy.verdict !== "accept") return policy;
  if (review.kind === "doubt") {
    const reasons = (review.reasons ?? []).map((r) => `verifier doubts the repair: ${r}`);
    return { ...policy, verdict: "escalate", reasons: reasons.length > 0 ? reasons : ["the verifier doubts the repair, so a person should review it"] };
  }
  // A verifier that wants another attempt does not agree the repair is fine, even though the checks passed.
  if (review.kind === "rework") return { ...policy, verdict: "escalate", reasons: ["the verifier asked for a different repair although every check passed, so a person should review it"] };
  return policy;
}
