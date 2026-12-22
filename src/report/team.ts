// What the agent team did for a fix, in a line or two, for the morning report and the pull request.
//
// Only what the run recorded is said: who made the work order and on which model, what the Verifier
// answered and on which model. The Verifier's word is a second opinion that can only make the verdict
// stricter; nothing here may suggest that it proves a fix right.

import { firstSentence } from "../agents/live.ts";
import { agentName } from "../agents/names.ts";
import type { AttemptRecord, TeamModel, TeamReview, TeamTriage } from "../run/state.ts";

/** "Scout on groq:a, Planner on groq:b": the last model that answered for each agent. */
function who(agents: TeamModel[] | undefined, roles?: string[]): string {
  const last = new Map<string, string>();
  for (const a of agents ?? []) if (!roles || roles.includes(a.agent)) last.set(a.agent, a.model);
  return [...last].map(([agent, model]) => `${agentName(agent)} on ${model}`).join(", ");
}

/** The model that answered for one agent, as " (on groq:...)", or nothing when the run did not record it. */
const onModel = (agents: TeamModel[] | undefined, role: string): string => {
  const model = [...(agents ?? [])].reverse().find((a) => a.agent === role)?.model;
  return model ? ` (on ${model})` : "";
};

const reasonsOf = (review: TeamReview): string => (review.reasons ?? []).filter(Boolean).join("; ");

/** The sentences for one attempt: who planned it, then what the Verifier said. Empty when the team was not asked. */
export function teamNotes(team: { triage?: TeamTriage | undefined; review?: TeamReview | undefined }): string[] {
  const notes: string[] = [];
  const { triage, review } = team;
  if (triage) {
    const by = who(triage.agents);
    if (triage.source === "rework") notes.push("The work order came from the Verifier's review of an earlier attempt, so no model was asked for it again.");
    else if (triage.kind === "work_order") notes.push(`Planned by the agent team${by ? ` (${by})` : ""}: ${triage.order ? firstSentence(triage.order.approach) : "a work order for Tirion"}`);
    else if (triage.kind === "needs_person") notes.push(`The Scout${onModel(triage.agents, "scout")} said a person should look at this: ${triage.reason ?? "no reason given"}`);
    // A team that was switched off in the settings did nothing, and the report says nothing about it.
    else if (!triage.reason?.startsWith("the agent team is switched off")) notes.push(`The agent team was not available${triage.reason ? `: ${triage.reason}` : ""}. Tirion got the fixed plan.`);
  }
  if (review) {
    const at = onModel(review.agents, "verifier");
    if (review.kind === "confirm") notes.push(`The Verifier${at} saw nothing to object to. That is a second opinion on the evidence, not proof that the fix is right.`);
    else if (review.kind === "doubt") notes.push(`The Verifier${at} doubted the fix, so a person has to look at it: ${reasonsOf(review) || "no reason given"}`);
    else if (review.kind === "rework") notes.push(`The Verifier${at} asked for a different repair${review.order ? `: ${firstSentence(review.order.approach)}` : ""}`);
    else notes.push(`The Verifier was not available${review.reason ? `: ${review.reason}` : ""}.`);
  }
  return notes.map((n) => (/[.!?]$/.test(n) ? n : `${n}.`));
}

/** The same for a recorded attempt. */
export const attemptTeamNotes = (a: AttemptRecord): string[] => teamNotes({ triage: a.team?.triage, review: a.decision?.review });
