// Plain-language names for kinds of problems, so the report can be read without knowing SonarQube's
// rules. Rules that are not listed are grouped by what they affect.

import type { IssueRecord } from "../run/state.ts";

export interface Kind {
  title: string;
  about: string;
  /** Extra caution for this kind: fixes that tend to pass every check and still be wrong. */
  careful?: string;
}

const KINDS: { rules: string[]; kind: Kind }[] = [
  { rules: ["S4830", "S5527"], kind: { title: "Unsafe connections", about: "The code accepted any security certificate, or never checked which server it was talking to." } },
  { rules: ["S3984", "S5632"], kind: { title: "Errors that never went off", about: "The code meant to stop with an error, but the error was built wrong and nothing useful happened." } },
  {
    rules: ["S7497"],
    kind: { title: "Tasks that ignored “stop”", about: "When a background task is told to stop, it should pass that signal on. These swallowed it.", careful: "Read these slowly. Tests rarely cover what happens when a task is cancelled, so a wrong fix can slip past every check." }
  },
  { rules: ["S7502"], kind: { title: "Background tasks that could vanish", about: "Python is free to drop a background task halfway if nothing holds on to it.", careful: "Read these slowly. Tests rarely cover how long a background task lives, so a wrong fix can slip past every check." } },
  { rules: ["S7493", "S7488"], kind: { title: "Calls that froze everything else", about: "Slow calls inside async code, which stop all other work while they run." } },
  { rules: ["S8508"], kind: { title: "Shared default values", about: "One default value was shared between every call, so one caller could change it for the rest." } }
];

const BY_QUALITY: Record<string, Kind> = {
  SECURITY: { title: "Security", about: "Problems someone could take advantage of." },
  RELIABILITY: { title: "Things that could break", about: "Code that can crash or do the wrong thing." },
  MAINTAINABILITY: { title: "Code that’s hard to work with", about: "It works, but it makes the next change harder or riskier." }
};

export function kindOf(item: Pick<IssueRecord, "rule" | "qualities">): Kind {
  const id = item.rule.split(":").pop()!;
  // The rule numbers above mean this for Python only.
  const known = item.rule.startsWith("python:") ? KINDS.find((k) => k.rules.includes(id)) : undefined;
  if (known) return known.kind;
  const quality = ["SECURITY", "RELIABILITY", "MAINTAINABILITY"].find((q) => item.qualities.includes(q));
  return BY_QUALITY[quality ?? "MAINTAINABILITY"]!;
}

/** Why an issue was left alone, as a heading and a sentence. Unknown reasons are shown as they are. */
export function laterReason(reason: string): { title: string; about: string } {
  if (reason.includes("already has an open pull request")) return { title: "Already has a pull request", about: "A pull request for each of these is still open, so I left them alone. Merge or close it, and I’ll look again next time." };
  const budget = /repair budget of (\d+)/.exec(reason);
  if (budget) return { title: `The limit was ${budget[1]} ${budget[1] === "1" ? "fix" : "fixes"}`, about: "I ran out of slots before I got to these. Run me again to work through more." };
  if (reason.includes("test code")) return { title: "The problem is in test code", about: "I’m not allowed to edit tests, or I could “fix” a bug by changing the test that catches it." };
  if (reason.includes("whole file")) return { title: "Too broad", about: "It covers a whole file, which is too big for one small, checkable change." };
  return { title: "Outside my limits", about: `${reason.replace(/^./, (c) => c.toUpperCase())}.` };
}
