// The pull request description. A PR is only opened after independent verification, so the body
// carries the complete evidence for its repair: the issue and rule, the data path, the change, the
// tests, the SonarQube comparison and the decision, each pointing at something that can be checked.

import type { ProviderTier } from "../config.ts";
import type { Decision, RepairEvidence } from "../pipeline/decide.ts";
import type { RepairTask } from "../pipeline/plan.ts";
import type { TirionRunSummary } from "../repair/tirion.ts";
import type { Baseline } from "../run/night.ts";
import type { AttemptRecord, IssueRecord, RunState, TeamReview, TeamTriage } from "../run/state.ts";
import { trimTrailingSlashes } from "../util/text.ts";
import { teamNotes } from "./team.ts";
import { sentences } from "./words.ts";

export function renderPrBody(input: {
  run: RunState;
  baseline: Baseline;
  item: IssueRecord;
  task: RepairTask;
  attempt: AttemptRecord;
  tier: ProviderTier;
  tirion: TirionRunSummary;
  evidence: RepairEvidence;
  decision: Decision;
  /** What the agent team did for this attempt, when it was asked. */
  team?: { triage?: TeamTriage; review?: TeamReview };
  verifyProjectKey: string;
  sonarHost: string;
}): string {
  const { run, baseline, item, task, attempt, tier, tirion, evidence, decision } = input;
  const host = trimTrailingSlashes(input.sonarHost);
  const lines: string[] = [];
  // The wording of this first line is read back by `pullRequestsByIssue` (pipeline/prioritise.ts) to tell which
  // issue an open pull request belongs to; change one only together with the other.
  lines.push(`Automated repair of SonarQube issue [\`${item.issueKey}\`](${item.issueUrl}) by O.R.A.C.L.E, run \`${run.runId}\`.`, "");
  lines.push("> ✅ **Independently verified before this pull request was opened**: SonarQube no longer reports the issue, no new issues, no newly failing tests, and the diff stays within its planned bounds. The repair agent did not judge its own work. A person makes the merge decision.", "");
  lines.push("## The issue", "");
  lines.push("| | |", "|---|---|");
  lines.push(`| Rule | \`${item.rule}\`: ${item.ruleName} |`);
  lines.push(`| Message | ${cell(item.message)} |`);
  lines.push(`| Location | \`${item.file}${item.line ? `:${item.line}` : ""}\` |`);
  lines.push(`| Impact | ${item.qualities.map((q) => q.toLowerCase()).join(", ")} · ${item.severity} |`);
  if (item.introducedAt) lines.push(`| Introduced | ${item.introducedAt} (per SonarQube) |`);
  lines.push(`| Baseline | \`${baseline.commit.sha.slice(0, 12)}\` "${cell(baseline.commit.subject)}" · analysis \`${baseline.scan.analysisId ?? "?"}\` |`, "");
  if (task.dataPath.length > 0) {
    lines.push("**Data path** (source → sink):", "");
    for (const step of task.dataPath) lines.push(`1. \`${step.file}${step.line ? `:${step.line}` : ""}\`${step.message ? `: ${step.message}` : ""}`);
    lines.push("");
  }
  lines.push("## Why this issue", "");
  lines.push(`Ranked by a transparent formula, score = impact × verifiability ÷ risk = ${item.factors.impact} × ${item.factors.verifiability} ÷ ${item.factors.risk} = **${item.score}**.${item.notes.length ? ` Notes: ${item.notes.join("; ")}.` : ""}`, "");
  lines.push("## The change", "");
  if (evidence.diff) lines.push(`${evidence.diff.files.map((f) => `\`${f}\``).join(", ")}: +${evidence.diff.added} −${evidence.diff.removed} lines (budget ${task.maxChangedLines}).`, "");
  lines.push(`Made by [Tirion](https://tirioncode.com) (\`${tier.providerProfile}/${tirion.model ?? tier.model}\`) in an isolated worktree${tirion.sessionId ? `, session \`${tirion.sessionId}\`` : ""}, attempt ${attempt.n}.`, "");
  if (tirion.claim?.summary) {
    lines.push("Tirion's own account (recorded, **not** used to decide):", "");
    lines.push(...tirion.claim.summary.split(/\r?\n/).map((l) => `> ${l}`), "");
  }
  const team = input.team ? teamNotes(input.team) : [];
  if (team.length > 0) {
    lines.push("## The agent team", "");
    for (const note of team) lines.push(`- ${note}`);
    lines.push("", "The team prepares the work order. The Verifier gives a second opinion on the evidence, not proof that the fix is right: it can only make the verdict stricter, and the checks below decide.", "");
  }
  lines.push("## Evidence", "");
  lines.push("| Check | Result |", "|---|---|");
  const tests = evidence.tests;
  if (!tests || !tests.configured) lines.push("| Tests | not configured for this target |");
  else lines.push(`| Tests | ${tests.total} run, ${tests.failing.length} failing, all of them already failing before the change (${tests.baselineFailing.length} known failures, from repeated baseline runs); **${tests.newlyFailing.length} newly failing** |`);
  if (evidence.diff) lines.push(`| Diff bounds | ${evidence.diff.violations.length === 0 ? "inside the planned files and line budget" : cell(evidence.diff.violations.map((v) => v.detail).join("; "))} |`);
  const sonar = evidence.sonar;
  if (sonar?.ok) {
    const link = (id?: string) => (id ? `[\`${id.slice(0, 8)}\`](${host}/project/activity?id=${encodeURIComponent(input.verifyProjectKey)})` : "?");
    if (sonar.target) lines.push(`| Targeted issue | \`${sonar.target.rule}\` in \`${sonar.target.file}\`: ${sonar.target.before} before → **${sonar.target.after} after** |`);
    lines.push(`| New issues | **${sonar.newIssues.length}** |`);
    if (sonar.alsoFixed?.length) lines.push(`| Also fixed | ${sonar.alsoFixed.map((f) => `${f.fixed} × \`${f.rule}\` in \`${f.file}\``).join(", ")} |`);
    lines.push(`| How | the baseline (analysis ${link(sonar.baselineAnalysisId)}) and this change (analysis ${link(sonar.analysisId)}) were analysed in the public project \`${input.verifyProjectKey}\` and their issues compared by rule and file |`);
  }
  lines.push("");
  lines.push("## Acceptance criteria (fixed before the repair)", "");
  for (const c of task.criteria) lines.push(`- ✅ ${c.text}`);
  lines.push("", `**Decision:** ${decision.verdict}: ${sentences(decision.reasons)}`, "");
  lines.push("<sub>Opened by O.R.A.C.L.E (Overnight Repository Analysis Correction Lifecycle Engine). The repair agent does not verify its own work: tests, the diff check and SonarQube do.</sub>");
  return lines.join("\n");
}

const cell = (text: string) => text.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
