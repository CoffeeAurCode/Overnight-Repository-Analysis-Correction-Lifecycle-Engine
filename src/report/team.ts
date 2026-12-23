// What the agent team did for a fix, in a line or two, for the morning report and the pull request.
//
// Only what the run recorded is said: who made the work order and on which model, what the Verifier
// answered and on which model. The Verifier's word is a second opinion that can only make the verdict
// stricter; nothing here may suggest that it proves a fix right.

import { firstSentence } from "../agents/live.ts";
import { agentName } from "../agents/names.ts";
import type { AttemptRecord, TeamModel, TeamReview, TeamTriage } from "../run/state.ts";
import { because, modelName, reasonKey, sentence, sentences, unsaid } from "./words.ts";
import { NO_OPINION } from "../agents/verdict.ts";

// How agents/verdict.ts words these two reasons.
const NO_REASON = "the verifier doubts the repair, so a person should review it";
const ASKED_AGAIN = "the verifier asked for a different repair although every check passed, so a person should review it";

/** "Scout on GPT-OSS 20B, Planner on GPT-OSS 120B": the last model that answered for each agent. */
function who(agents: TeamModel[] | undefined, roles?: string[]): string {
  const last = new Map<string, string>();
  for (const a of agents ?? []) if (!roles || roles.includes(a.agent)) last.set(a.agent, a.model);
  return [...last].map(([agent, model]) => `${agentName(agent)} on ${modelName(model)}`).join(", ");
}

/** The model that answered for one agent, as " (Claude Sonnet 5.5)", or nothing when the run did not record it. */
const onModel = (agents: TeamModel[] | undefined, role: string): string => {
  const model = [...(agents ?? [])].reverse().find((a) => a.agent === role)?.model;
  return model ? ` (${modelName(model)})` : "";
};

/**
 * The sentences for one attempt: who planned it, then what the Verifier said. Empty when the team was not
 * asked. `said` holds the reasons the fix already shows (see words.ts); they are not repeated here.
 * That a confirm is no proof is not said here: each report says it once (NO_PROOF).
 */
export function teamNotes(team: { triage?: TeamTriage | undefined; review?: TeamReview | undefined }, said: Set<string> = new Set()): string[] {
  const notes: string[] = [];
  const { triage, review } = team;
  if (triage) {
    const by = who(triage.agents);
    if (triage.source === "rework") notes.push("The work order came from the Verifier's review of an earlier attempt, so no model was asked for it again.");
    else if (triage.kind === "work_order") notes.push(`Planned by the agent team${by ? ` (${by})` : ""}: ${triage.order ? firstSentence(triage.order.approach) : "a work order for Tirion"}`);
    else if (triage.kind === "needs_person") {
      const why = unsaid([triage.reason ?? "no reason given"], said)[0];
      notes.push(`The Scout${onModel(triage.agents, "scout")} said a person should look at this${why ? `: ${why}` : ""}`);
    }
    // A team that was switched off in the settings did nothing, and the report says nothing about it.
    else if (!triage.reason?.startsWith("the agent team is switched off")) {
      const note = `The planning agents were not available${because(triage.reason, "planning")}, so Tirion worked from the fixed plan.`;
      notes.push(said.has(note) ? "The planning agents were not available for this try either." : note);
      said.add(note);
    }
  }
  if (review) {
    const at = onModel(review.agents, "verifier");
    if (review.kind === "confirm") notes.push(`The Verifier${at} had no objection.`);
    else if (review.kind === "doubt") {
      const given = (review.reasons ?? []).filter(Boolean);
      const fresh = unsaid(given, said);
      notes.push(`The Verifier${at} doubted the fix${fresh.length ? `, so a person has to look at it: ${sentences(fresh)}` : given.length || said.has(reasonKey(NO_REASON)) ? "" : " and gave no reason"}`);
    } else if (review.kind === "rework") {
      // The fix may already say that the Verifier asked for another repair: then only which one is news.
      const asked = said.has(reasonKey(ASKED_AGAIN)) ? "suggested instead" : "asked for a different repair";
      notes.push(`The Verifier${at} ${asked}${review.order ? `: ${firstSentence(review.order.approach)}` : ""}`);
    }
    // Left out when the fix already says why it waits.
    else if (!said.has(NO_OPINION)) notes.push(`The Verifier was not available${because(review.reason, "verifier")}.`);
  }
  return notes.map(sentence);
}

/** The same for a recorded attempt. */
export const attemptTeamNotes = (a: AttemptRecord, said?: Set<string>): string[] => teamNotes({ triage: a.team?.triage, review: a.decision?.review }, said);
