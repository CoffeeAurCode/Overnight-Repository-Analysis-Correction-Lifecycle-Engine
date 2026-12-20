// The pull request description and the verdict comment. Each PR carries the evidence for its own
// repair: the issue and rule, the data path, the change, the tests, the SonarQube analyses and the
// decision, with every claim pointing at something that can be checked.

import type { ProviderTier } from "../config.ts";
import type { Decision, RepairEvidence } from "../pipeline/decide.ts";
import type { RepairTask } from "../pipeline/plan.ts";
import type { TirionRunSummary } from "../repair/tirion.ts";
import type { AttemptRecord, IssueRecord, RunState } from "../run/state.ts";

const CRITERION_TEXT: Record<string, string> = {
  target_fixed: "Targeted issue fixed",
  no_new_issues: "No new SonarQube issues",
  gate_ok: "Quality gate OK",
  no_new_test_failures: "No new test failures",
  diff_in_scope: "Diff inside the planned files",
  diff_in_budget: "Diff inside the line budget",
  tests_untouched: "Existing tests untouched"
};

export function renderPrBody(input: {
  run: RunState;
  item: IssueRecord;
  task: RepairTask;
  attempt: AttemptRecord;
  tier: ProviderTier;
  tirion: TirionRunSummary;
  evidence: RepairEvidence;
  branchScan: unknown;
  sonarHost: string;
  projectKey: string;
  stage: "draft";
}): string {
  const { run, item, task, attempt, tier, tirion, evidence } = input;
  const scan = input.branchScan as { analysisId?: string; gate?: string; newIssues?: unknown[]; skipped?: boolean } | undefined;
  const lines: string[] = [];
  lines.push(`Automated repair of SonarQube issue [\`${item.issueKey}\`](${item.issueUrl}) by O.R.A.C.L.E, run \`${run.runId}\`.`, "");
  lines.push("> **Status: draft, awaiting independent verification.** O.R.A.C.L.E analyses this pull request with SonarQube next and posts the verdict as a comment. It is marked ready for review only if every check passes. A person makes the merge decision.", "");
  lines.push("## The issue", "");
  lines.push(`| | |`, `|---|---|`);
  lines.push(`| Rule | \`${item.rule}\`: ${item.ruleName} |`);
  lines.push(`| Message | ${escapeCell(item.message)} |`);
  lines.push(`| Location | \`${item.file}${item.line ? `:${item.line}` : ""}\` |`);
  lines.push(`| Impact | ${item.qualities.map((q) => q.toLowerCase()).join(", ")} · ${item.severity} |`);
  lines.push(`| Baseline | \`${run.baseline?.sha.slice(0, 12)}\` (analysis \`${run.baseline?.analysisId ?? "?"}\`) |`, "");
  if (task.dataPath.length > 0) {
    lines.push("**Data path** (source → sink):", "");
    for (const step of task.dataPath) lines.push(`1. \`${step.file}${step.line ? `:${step.line}` : ""}\`${step.message ? `: ${step.message}` : ""}`);
    lines.push("");
  }
  lines.push("## Why this issue", "");
  lines.push(`Ranked by O.R.A.C.L.E's transparent formula, score = impact × verifiability ÷ risk = ${item.factors.impact} × ${item.factors.verifiability} ÷ ${item.factors.risk} = **${item.score}**.${item.notes.length ? ` Notes: ${item.notes.join("; ")}.` : ""}`, "");
  lines.push("## The change", "");
  const diff = evidence.diff;
  if (diff) lines.push(`${diff.files.map((f) => `\`${f}\``).join(", ")}: +${diff.added} −${diff.removed} lines (budget ${task.maxChangedLines}).`, "");
  lines.push(`Made by [Tirion](https://tirioncode.com) (\`${tier.providerProfile}/${tirion.model ?? tier.model}\`) in an isolated worktree${tirion.sessionId ? `, session \`${tirion.sessionId}\`` : ""}, attempt ${attempt.n}.`, "");
  if (tirion.claim?.summary) {
    lines.push("Tirion's own account (recorded, **not** used to decide):", "");
    lines.push(...tirion.claim.summary.split(/\r?\n/).map((l) => `> ${l}`), "");
  }
  lines.push("## Evidence so far", "");
  lines.push("| Check | Result |", "|---|---|");
  const tests = evidence.tests;
  if (!tests || !tests.configured) lines.push("| Tests | not configured for this target (cannot be shown) |");
  else if (!tests.ran) lines.push(`| Tests | could not run: ${escapeCell(tests.error ?? "unknown")} |`);
  else lines.push(`| Tests | ${tests.total} run, ${tests.failing.length} failing (${tests.baselineFailing.length} were already failing on the baseline), **${tests.newlyFailing.length} newly failing** |`);
  if (diff) lines.push(`| Diff bounds | ${diff.violations.length === 0 ? "inside the planned files and line budget" : escapeCell(diff.violations.map((v) => v.detail).join("; "))} |`);
  if (scan && !scan.skipped) lines.push(`| SonarQube, repair branch | gate **${scan.gate ?? "?"}**, ${scan.newIssues?.length ?? "?"} new issue(s), analysis \`${scan.analysisId ?? "?"}\` |`);
  lines.push("| SonarQube, this PR | pending: posted as a comment once analysed |", "");
  lines.push("## Acceptance criteria (fixed before the repair)", "");
  for (const c of task.criteria) lines.push(`- ${c.text}`);
  lines.push("");
  lines.push("<sub>Opened by O.R.A.C.L.E (Overnight Repository Analysis Correction Lifecycle Engine). The repair agent does not verify its own work: tests, the diff check and SonarQube do.</sub>");
  return lines.join("\n");
}

export function renderPrVerdictComment(input: { decision: Decision; prScan: unknown; runId: string }): string {
  const { decision } = input;
  const scan = input.prScan as { ok?: boolean; analysisId?: string; gate?: string; newIssues?: { rule: string; file: string; line?: number }[]; targetFixed?: boolean | "unknown"; targetCheck?: string; error?: string; skipped?: boolean } | undefined;
  const headline: Record<string, string> = {
    accept: "✅ **Verified.** Every acceptance criterion passed. Ready for human review.",
    escalate: "⚠️ **Needs human review.** Not everything could be checked automatically; this PR stays a draft.",
    retry: "❌ **Rejected.** This attempt failed a check; O.R.A.C.L.E will try again on a new branch.",
    reject: "❌ **Rejected.** This attempt failed a check and the attempt budget is spent.",
    pass_local: "Local checks passed.",
    provider_retry: "The model provider failed; the attempt does not count."
  };
  const lines = [headline[decision.verdict] ?? decision.verdict, ""];
  if (scan && !scan.skipped) {
    lines.push("| SonarQube on this PR | |", "|---|---|");
    if (scan.ok) {
      lines.push(`| Analysis | \`${scan.analysisId ?? "?"}\` |`);
      lines.push(`| Quality gate | **${scan.gate ?? "?"}** |`);
      lines.push(`| New issues | ${scan.newIssues?.length ?? "?"}${scan.newIssues?.length ? `: ${scan.newIssues.slice(0, 5).map((i) => `\`${i.rule}\` at \`${i.file}${i.line ? `:${i.line}` : ""}\``).join(", ")}` : ""} |`);
      lines.push(`| Targeted issue fixed | ${scan.targetFixed === true ? "yes" : scan.targetFixed === false ? "**no**" : "could not be determined"} |`);
      if (scan.targetCheck) lines.push(`| How that was checked | ${escapeCell(scan.targetCheck)} |`);
    } else lines.push(`| Analysis | failed: ${escapeCell(scan.error ?? "unknown")} |`);
    lines.push("");
  }
  if (decision.failed.length > 0) lines.push(`**Failed:** ${decision.failed.map((c) => CRITERION_TEXT[c] ?? c).join(", ")}`, "");
  if (decision.unchecked.length > 0) lines.push(`**Could not be checked:** ${decision.unchecked.map((c) => CRITERION_TEXT[c] ?? c).join(", ")}`, "");
  lines.push("**Reasons:**", "", ...decision.reasons.map((r) => `- ${r}`), "");
  lines.push(`<sub>Decided by O.R.A.C.L.E's fixed policy from the evidence above (run \`${input.runId}\`), not by the repair agent.</sub>`);
  return lines.join("\n");
}

const escapeCell = (text: string) => text.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
