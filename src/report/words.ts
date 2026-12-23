// The wording report.html, report.md and the pull request share. Only what is shown changes here: the
// state file, the journal and the evidence log keep the full recorded text.

import { NO_OPINION } from "../agents/verdict.ts";

export const NO_PROOF = "A Verifier with no objection is a second opinion on the evidence, not proof that a fix is right.";
export const SCAN_FAILED = "SonarQube could not scan this fix, so nothing is proved.";

// ------------------------------------------------------------------------------------------ models

/** "groq:openai/gpt-oss-120b" reads "GPT-OSS 120B". A name that is not known stays as it is, without its vendor. */
export function modelName(id: string): string {
  const bare = id.replace(/^[^:/]+:/, "");
  return bare
    .split("+")
    .map((part) => {
      const name = part.replace(/^[^/]+\//, "");
      const claude = /^claude-(opus|sonnet|haiku)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/.exec(name);
      if (claude) return `Claude ${capital(claude[1]!)} ${claude[2]}${claude[3] ? `.${claude[3]}` : ""}`;
      const oss = /^gpt-oss-(\d+)b$/.exec(name);
      if (oss) return `GPT-OSS ${oss[1]}B`;
      const qwen = /^qwen([\d.]+)-(\d+)b$/.exec(name);
      if (qwen) return `Qwen ${qwen[1]} ${qwen[2]}B`;
      return name;
    })
    .join(" and ");
}

const capital = (word: string): string => word.replace(/^./, (c) => c.toUpperCase());

// ------------------------------------------------------------------------------------- unavailable

export type Unavailable = "limits" | "key" | "answer" | "time" | "other";

/** Which kind of failure a recorded `unavailable` reason tells of. */
export function unavailableKind(reason: string): Unavailable {
  // First, because these two can quote a model's answer, which may say anything.
  if (/^no valid answer|^the request cap was reached/i.test(reason)) return "answer";
  if (/\b429\b|rate.?limit|resting after|usage limit|hit your limit|limit reached|too many requests|quota|credit balance|out of (?:extra )?usage/i.test(reason)) return "limits";
  if (/API_KEY is not set|not signed in|\b40[13]\b|invalid[ _](?:api[ _])?key|unauthori[sz]ed|authentication/i.test(reason)) return "key";
  if (/timed? ?out|timeout|time limit|no time left/i.test(reason)) return "time";
  if (/no usable|no structured answer|no answer text|could not be read as JSON/i.test(reason)) return "answer";
  return "other";
}

const BECAUSE: Record<Unavailable, [many: string, one: string]> = {
  limits: ["their model limits were used up", "its model limits were used up"],
  key: ["there was no working key or sign-in for their models", "there was no working key or sign-in for its model"],
  answer: ["their models gave no usable answer", "its model gave no usable answer"],
  time: ["time ran out", "time ran out"],
  other: ["something went wrong while asking them", "something went wrong while asking it"]
};

/** " (its model limits were used up)", or nothing when no reason was recorded. */
export const because = (reason: string | undefined, who: "planning" | "verifier"): string => (reason ? ` (${BECAUSE[unavailableKind(reason)][who === "planning" ? 0 : 1]})` : "");

// ----------------------------------------------------------------------------------------- reasons

/** `text` without the separators at its end. A loop, because the pattern `[;:, ]+$` takes quadratic time. */
function trimTrailingSeparators(text: string): string {
  let end = text.length;
  while (end > 0 && ";:, ".includes(text[end - 1]!)) end--;
  return text.slice(0, end);
}

/** One line that ends like a sentence, so that reasons can be put side by side. */
export function sentence(text: string): string {
  const flat = trimTrailingSeparators(text.replace(/\s+/g, " ").trim().replace(/, \.\.\.$/, ", and more"));
  return flat === "" || /(?:…|[.!?][)\]"'’”`]*)$/.test(flat) ? flat : `${flat}.`;
}

export const sentences = (reasons: string[]): string => reasons.map(sentence).join(" ");

// How pipeline/decide.ts, agents/verdict.ts and run/night.ts begin the reasons they record.
const DOUBT = /^verifier doubts the repair: /;
const SCOUT = /^the planning team's Scout judged that no safe automatic repair is realistic, so a person should look at this: /;
const SCAN = /^the SonarQube analysis of the change could not be completed/;

const WAITS = "), so a person should look at the fix";

function noOpinion(reason: string): string {
  // From the first "(" to the end. Plain string code, because the pattern for it takes quadratic time.
  const open = reason.indexOf("(");
  const why = open >= 0 && reason.endsWith(WAITS) ? reason.slice(open + 1, -WAITS.length) : undefined;
  return `Every check passed, but the Verifier gave no opinion${because(why, "verifier")}, so a person should look at the fix.`;
}

/** A recorded reason in plain words, without saying who gave it. */
function plain(reason: string): string {
  if (SCAN.test(reason)) return SCAN_FAILED;
  if (reason.startsWith(NO_OPINION)) return noOpinion(reason);
  return sentence(reason.replace(DOUBT, "").replace(SCOUT, "").replace(/^(the|adds|passed|verified|repeated) /, (start) => capital(start)));
}

/** What makes two reasons the same one in a report. */
export const reasonKey = (reason: string): string => (reason.startsWith(NO_OPINION) ? NO_OPINION : plain(reason).toLowerCase());

/** The reasons not yet in `said`, in plain words; they count as said from now on. */
export function unsaid(reasons: string[], said: Set<string>): string[] {
  const fresh: string[] = [];
  for (const reason of reasons.filter(Boolean)) {
    const key = reasonKey(reason);
    if (said.has(key)) continue;
    said.add(key);
    fresh.push(plain(reason));
  }
  return fresh;
}

function stopped(reason: string): string {
  if (SCAN.test(reason) || reason.startsWith(NO_OPINION)) return plain(reason);
  const by = (who: string, why: string) => `${who} stopped this: ${sentence(why)}`;
  if (DOUBT.test(reason)) return by("The Verifier", reason.replace(DOUBT, ""));
  if (reason.startsWith("the verifier doubts the repair")) return by("The Verifier", "it doubted the fix and gave no reason");
  if (reason.startsWith("the verifier asked for a different repair")) return by("The Verifier", "it asked for a different repair although every check passed");
  if (SCOUT.test(reason)) return by("The Scout", reason.replace(SCOUT, ""));
  if (/^(no change made|the repair needed an action|Tirion stopped early)/.test(reason)) return by("Tirion", reason);
  if (/^(verified, but the pull request|repeated infrastructure|no model provider|model provider problem)/.test(reason)) return by("O.R.A.C.L.E", reason);
  return by("The checks", reason);
}

/** Why a fix is left alone: one line with who stopped it and the first reason, then the other reasons. */
export function whyStopped(reasons: string[], said: Set<string> = new Set()): { line: string; others: string[] } | undefined {
  // A fix that passed everything but could not be opened as a pull request: that is what stopped it.
  const noPr = reasons.filter((r) => r.startsWith("verified, but the pull request"));
  const [first, ...rest] = [...noPr, ...reasons.filter((r) => r && !noPr.includes(r))];
  if (first === undefined) return undefined;
  said.add(reasonKey(first));
  return { line: stopped(first), others: unsaid(rest, said) };
}
