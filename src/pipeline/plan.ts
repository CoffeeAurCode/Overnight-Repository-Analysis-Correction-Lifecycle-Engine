// Stage 03 · Plan. Turns one ranked issue into a bounded repair task, deterministically.
//
// The plan fixes, before any model runs, what the repair may touch and what has to be true for it
// to be accepted. Tirion gets the plan as its prompt; the Verifier checks the same plan afterwards.

import type { WorkOrder } from "../agents/answers.ts";
import type { OracleConfig } from "../config.ts";
import type { SonarRule } from "../sonar/client.ts";
import { componentPath, ruleGuidance } from "../sonar/client.ts";
import type { RankedIssue } from "./prioritise.ts";

export interface AcceptanceCriterion {
  id: "target_fixed" | "no_new_issues" | "no_new_test_failures" | "diff_in_scope" | "diff_in_budget" | "tests_untouched";
  text: string;
}

export interface RepairTask {
  issueKey: string;
  rule: string;
  ruleName: string;
  message: string;
  file: string;
  startLine: number;
  endLine: number;
  /** The only files the repair may change. */
  allowedFiles: string[];
  maxChangedLines: number;
  maxAttempts: number;
  criteria: AcceptanceCriterion[];
  /** The data path, source first, for issues that have one. */
  dataPath: { file: string; line?: number; message?: string }[];
  score: number;
}

export function planRepair(ranked: RankedIssue, rule: SonarRule | undefined, config: Pick<OracleConfig, "selection" | "run" | "sonar">): RepairTask {
  const issue = ranked.issue;
  const range = issue.textRange!;
  // Sonar lists a flow's locations sink-first; reverse to read source -> sink.
  const dataPath = (issue.flows ?? [])
    .flatMap((flow) => [...flow.locations].reverse())
    .map((location) => ({
      file: componentPath(location.component, config.sonar.projectKey),
      ...(location.textRange ? { line: location.textRange.startLine } : {}),
      ...(location.msg ? { message: location.msg } : {})
    }));
  return {
    issueKey: issue.key,
    rule: issue.rule,
    ruleName: rule?.name ?? issue.rule,
    message: issue.message,
    file: ranked.file,
    startLine: range.startLine,
    endLine: range.endLine,
    allowedFiles: ranked.scopeFiles,
    maxChangedLines: config.selection.maxChangedLines,
    maxAttempts: config.run.maxAttemptsPerIssue,
    dataPath,
    score: ranked.score,
    criteria: [
      { id: "target_fixed", text: `SonarQube no longer reports issue ${issue.key} (${issue.rule}) after the change` },
      { id: "no_new_issues", text: "the change introduces no new SonarQube issues" },
      { id: "no_new_test_failures", text: "every test that passed before the change still passes" },
      { id: "diff_in_scope", text: `only these files change: ${ranked.scopeFiles.join(", ")}` },
      { id: "diff_in_budget", text: `at most ${config.selection.maxChangedLines} changed lines in total` },
      { id: "tests_untouched", text: "no existing test file is modified or deleted" }
    ]
  };
}

export interface PreviousAttempt {
  attempt: number;
  outcome: string;
  reasons: string[];
}

/** The prompt Tirion receives: the issue, the rule's guidance, the code, the bounds and the checks. */
export function renderRepairPrompt(
  task: RepairTask,
  context: { rule?: SonarRule; code: { line: number; text: string }[]; testCommand: string[]; previous: PreviousAttempt[]; knownFailing?: string[]; workOrder?: WorkOrder }
): string {
  const lines: string[] = [];
  lines.push(`# Repair task: ${task.rule} in ${task.file}`, "");
  lines.push(
    "You are fixing exactly one SonarQube issue in this repository. Make the smallest correct change that resolves it.",
    "Your work will be verified independently afterwards (tests, a new SonarQube analysis and a diff check), so do not claim success you have not checked.",
    ""
  );
  lines.push("## The issue", "");
  lines.push(`- Rule: \`${task.rule}\`: ${task.ruleName}`);
  lines.push(`- Message: ${task.message}`);
  lines.push(`- Location: \`${task.file}\` lines ${task.startLine}-${task.endLine}`);
  lines.push("");
  if (context.code.length > 0) {
    lines.push("Code at the location (as SonarQube analysed it; `>` marks the issue lines):", "", "```");
    for (const row of context.code) lines.push(`${row.line >= task.startLine && row.line <= task.endLine ? ">" : " "} ${String(row.line).padStart(5)} | ${row.text}`);
    lines.push("```", "");
  }
  if (task.dataPath.length > 0) {
    lines.push("Data path (source first, sink last). The right fix may be at the source, not the line SonarQube marks:", "");
    for (const step of task.dataPath) lines.push(`- \`${step.file}${step.line ? `:${step.line}` : ""}\`${step.message ? `: ${step.message}` : ""}`);
    lines.push("");
  }
  const guidance = ruleGuidance(context.rule);
  if (guidance) lines.push("## What the rule says", "", guidance, "");
  lines.push("## Bounds (hard limits: a change outside them is rejected)", "");
  lines.push(`- Change only: ${task.allowedFiles.map((f) => `\`${f}\``).join(", ")}.`);
  lines.push(`- At most ${task.maxChangedLines} changed lines in total. Keep the change minimal.`);
  lines.push("- Do not modify or delete existing tests, and do not change test configuration.");
  lines.push("- Do not add dependencies, change public function signatures, or reformat unrelated code.");
  lines.push("- Do not run git commands (no commit, stash, diff, branch or push): leave the change in the working tree. The diff is captured automatically.");
  lines.push("- Do not run the full test suite: it takes minutes, and O.R.A.C.L.E runs it independently after you finish.");
  lines.push("");
  if (context.testCommand.length > 0) {
    const shown = context.testCommand.filter((part) => !part.includes("{junit}") && !part.includes("{coverage}") && !part.startsWith("--cov"));
    lines.push(`If a test file covers this code, you may run just that file to check your change: \`${shown.join(" ")} <path to that test file>\``, "");
  }
  if (context.knownFailing && context.knownFailing.length > 0) {
    lines.push("These tests already fail before your change (unrelated to this issue). Ignore them; do not try to fix them:", "");
    for (const id of context.knownFailing.slice(0, 20)) lines.push(`- \`${id}\``);
    if (context.knownFailing.length > 20) lines.push(`- ... and ${context.knownFailing.length - 20} more`);
    lines.push("");
  }
  lines.push("## Acceptance criteria (checked independently)", "");
  for (const criterion of task.criteria) lines.push(`- ${criterion.text}`);
  lines.push("");
  // Advice from the planning team. It comes after the bounds and criteria, and says that they win: the
  // team's text is model output, so it can narrow the work but never widen what is allowed.
  if (context.workOrder) {
    const order = context.workOrder;
    lines.push("## Work order from the planning team", "");
    lines.push("A team of planning agents prepared this order for the repair. Use it as guidance. The bounds and the acceptance criteria above stay as they are and win on any conflict.", "");
    lines.push(`Approach: ${order.approach}`, "");
    lines.push("Steps:");
    order.steps.forEach((step, index) => lines.push(`${index + 1}. ${step}`));
    lines.push("", `Files to change: ${order.files.map((f) => `\`${f}\``).join(", ")}`);
    if (order.watchOutFor.length > 0) {
      lines.push("", "Watch out for:");
      for (const trap of order.watchOutFor) lines.push(`- ${trap}`);
    }
    lines.push("");
  }
  if (context.previous.length > 0) {
    lines.push("## Earlier attempts at this issue were rejected", "");
    for (const attempt of context.previous) lines.push(`- Attempt ${attempt.attempt} (${attempt.outcome}): ${attempt.reasons.join("; ")}`);
    lines.push("", "The working tree has been reset. Avoid the problems above.", "");
  }
  lines.push(
    "## When you are done",
    "",
    "End your final answer with this JSON object in a ```json fenced block (it is recorded as your account of the work):",
    "",
    "```json",
    '{"summary": "<one paragraph: what you changed and why it fixes the issue>", "files_changed": ["<path>"], "checks_run": ["<command or check>"], "fixed": true}',
    "```",
    "",
    "If the issue cannot be fixed within the bounds, change nothing, explain why, and set \"fixed\" to false."
  );
  return lines.join("\n");
}

/** JSON Schema for Tirion's final answer. Its content is recorded as the repairer's claim, never trusted. */
export const REPAIR_OUTPUT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["summary", "files_changed", "checks_run", "fixed"],
  properties: {
    summary: { type: "string" },
    files_changed: { type: "array", items: { type: "string" } },
    checks_run: { type: "array", items: { type: "string" } },
    fixed: { type: "boolean" }
  }
} as const;
