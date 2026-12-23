// Stage 07 · Report. The morning handover: an honest account of the run in three sections:
//   1. Verified fixes: a PR is open and every acceptance criterion passed.
//   2. Failed or rejected repairs: the reason and the check that failed.
//   3. Unresolved work: needs a person, not reached, deferred as out of bounds, or already has an open pull request.
// Every entry links to its evidence, and the report ends with the evidence log's integrity check.
// This file holds the shared model and report.md; page.ts draws the same data as report.html.

import type { LedgerVerification } from "../evidence/ledger.ts";
import type { RunMetrics } from "../observe/metrics.ts";
import { duringText, pausedSeconds } from "../run/progress.ts";
import type { AttemptRecord, IssueRecord, RunState } from "../run/state.ts";
import { reviewAttempt, underReview } from "./review.ts";
import { attemptTeamNotes } from "./team.ts";
import { modelName, NO_PROOF, sentence, sentences, unsaid, whyStopped } from "./words.ts";

export interface ReportInput {
  state: RunState;
  ledger: LedgerVerification;
  ledgerPath: string;
  sonarHost: string;
  generatedAt: string;
  metrics?: RunMetrics;
}

export const minutes = (ms: number) => `${(ms / 60_000).toFixed(1)} min`;

interface Model {
  verified: IssueRecord[];
  failed: IssueRecord[];
  /** Needs a person, for a reason other than a missing second opinion. */
  escalated: IssueRecord[];
  /** Passed every check, but the Verifier gave no opinion (see review.ts): status `escalated`, shown apart. */
  underReview: IssueRecord[];
  notReached: IssueRecord[];
}

export function model(state: RunState): Model {
  const items = state.queue.map((key) => state.issues[key]!).filter(Boolean);
  return {
    verified: items.filter((i) => i.status === "verified"),
    failed: items.filter((i) => i.status === "rejected"),
    escalated: items.filter((i) => i.status === "escalated" && !underReview(i)),
    underReview: items.filter(underReview),
    notReached: items.filter((i) => i.status === "not_reached" || i.status === "queued" || i.status === "in_progress")
  };
}

/** Where an attempt's patch is, relative to the report (the run folder). */
export const patchLink = (item: IssueRecord, a: AttemptRecord): string => `attempts/${item.issueKey}/a${a.n}/repair.patch`;

export const lastAttempt = (item: IssueRecord): AttemptRecord | undefined => [...item.attempts].reverse().find((a) => a.decision) ?? item.attempts.at(-1);
export const openPr = (item: IssueRecord) => [...item.attempts].reverse().find((a) => a.pr && a.pr.finalState !== "closed")?.pr;
/** Whether any fix shows a Verifier with no objection, so the report has to say once that this is no proof. */
export const anyConfirm = (state: RunState): boolean => Object.values(state.issues).some((i) => i.attempts.some((a) => a.decision?.review?.kind === "confirm"));

export function duration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h} h ${String(m).padStart(2, "0")} min` : m > 0 ? `${m} min ${s % 60} s` : `${s} s`;
}

const CRITERION: Record<string, string> = {
  target_fixed: "targeted issue fixed",
  no_new_issues: "no new SonarQube issues",
  gate_ok: "quality gate OK",
  no_new_test_failures: "no new test failures",
  diff_in_scope: "diff inside planned files",
  diff_in_budget: "diff inside line budget",
  tests_untouched: "existing tests untouched"
};

export function tierUsage(state: RunState): { name: string; requests: number; repairs: number; status: string }[] {
  return state.providers.tiers.map((t) => ({
    name: t.name,
    requests: t.requestsUsed,
    repairs: t.repairs,
    status: t.disabled ? `disabled: ${t.disabled}` : t.restingUntil && Date.parse(t.restingUntil) > Date.now() ? `resting until ${t.restingUntil}` : "available"
  }));
}

// -------------------------------------------------------------------------------------------- MD

export function renderMarkdown(input: ReportInput): string {
  const { state, ledger } = input;
  const m = model(state);
  const L: string[] = [];
  const started = state.startedAt;
  const ended = state.finishedAt ?? ledger.lastAt ?? input.generatedAt;
  L.push(`# O.R.A.C.L.E morning report: \`${state.target.repo}\``, "");
  L.push(`Run \`${state.runId}\` · ${started} → ${ended} (${duration((Date.parse(ended) - Date.parse(started)) / 1000)}${state.pauses?.length ? `, of which ${duration(pausedSeconds(state.pauses))} paused` : ""})${state.stopReason ? ` · stopped because ${state.stopReason}` : ""}`, "");
  L.push("## At a glance", "");
  L.push("| | |", "|---|---|");
  L.push(`| ✅ Verified fixes (PR open, all checks passed) | **${m.verified.length}** |`);
  L.push(`| ❌ Failed or rejected repairs | **${m.failed.length}** |`);
  L.push(`| ⚠️ Needs human review | **${m.escalated.length}** |`);
  if (m.underReview.length > 0) L.push(`| 🔎 Fix under review (every check passed, no second opinion) | **${m.underReview.length}** |`);
  L.push(`| ⏳ Not reached | **${m.notReached.length}** |`);
  const waiting = state.deferred.filter((d) => d.pullRequests?.length);
  const outOfBounds = state.deferred.filter((d) => !d.pullRequests?.length);
  L.push(`| ⏭️ Deferred as out of bounds | **${outOfBounds.length}** |`);
  L.push(`| 🔁 Already has an open pull request | **${waiting.length}** |`);
  for (const b of state.baselines ?? []) {
    L.push(`| Baseline ${b.epoch} | \`${b.sha.slice(0, 12)}\` "${b.subject}" · pinned ${b.pinnedAt} · ${b.openIssues} open issues${b.epoch !== "baseline-1" ? ` (${b.newIssues} new)` : ""} · analysis \`${b.analysisId ?? "?"}\` |`);
    const t = b.tests;
    if (t) L.push(`| Tests at ${b.epoch} | ${!t.configured ? "not configured" : !t.ran ? `could not run (${t.error ?? "?"})` : `${t.total} tests × ${t.runs} runs, ${t.failing} known failing${t.flaky ? ` (${t.flaky} flaky)` : ""}`} |`);
  }
  L.push(`| PRs opened in | \`${state.target.prRepo}\` |`, "");

  const pauses = (state.pauses ?? []).filter((p) => p.resumedAt);
  if (pauses.length > 0) {
    L.push("## Pauses", "", "The run stopped and went on from the same point. This time does not count as working time.", "");
    L.push("| Stopped | Resumed | Away for | Why | In the middle of |", "|---|---|---|---|---|");
    for (const p of pauses) L.push(`| ${p.pausedAt} | ${p.resumedAt} | ${duration((Date.parse(p.resumedAt!) - Date.parse(p.pausedAt)) / 1000)} | ${p.kind === "pause" ? "paused by a person" : "crash or hard stop"} | ${duringText(p.during)} |`);
    L.push("");
  }

  L.push("## 1. Verified fixes", "");
  if (anyConfirm(state)) L.push(NO_PROOF, "");
  if (m.verified.length === 0) L.push("_None this run._", "");
  for (const item of m.verified) {
    const a = lastAttempt(item)!;
    const pr = openPr(item);
    L.push(`### ${item.rule}: ${item.message}`, "");
    L.push(`- **Where:** \`${item.file}${item.line ? `:${item.line}` : ""}\` · [issue \`${item.issueKey}\`](${item.issueUrl})`);
    if (pr) L.push(`- **Pull request:** ${pr.url} (opened ${pr.createdAt}, ${pr.finalState === "ready" ? "ready for review" : pr.finalState ?? "open"})`);
    L.push(`- **Change:** ${a.evidence?.diff ? `${a.evidence.diff.files.map((f) => `\`${f}\``).join(", ")}, +${a.evidence.diff.added} −${a.evidence.diff.removed}` : "?"} · attempt ${a.n} on ${a.tier ?? "?"}${a.model ? ` (${modelName(a.model)})` : ""}`);
    L.push(`- **Evidence:** ${evidenceLine(a)}`);
    if (attemptTeamNotes(a).length > 0) L.push(`- **Agent team:** ${attemptTeamNotes(a).join(" ")}`);
    L.push(`- **Evidence folder:** \`${a.evidenceDir}\``, "");
  }

  L.push("## 2. Failed or rejected repairs", "");
  if (m.failed.length === 0) L.push("_None this run._", "");
  for (const item of m.failed) {
    L.push(`### ${item.rule}: ${item.message}`, "");
    L.push(`- **Where:** \`${item.file}${item.line ? `:${item.line}` : ""}\` · [issue \`${item.issueKey}\`](${item.issueUrl})`);
    const said = new Set<string>();
    for (const a of item.attempts) {
      L.push(`- **Attempt ${a.n}** (${a.tier ?? "?"}${a.counted ? "" : ", not counted"}): ${attemptLine(a, said)}`);
      const team = attemptTeamNotes(a, said);
      if (team.length > 0) L.push(`  - Agent team: ${team.join(" ")}`);
    }
    L.push("");
  }

  L.push("## 3. Unresolved work", "");
  L.push("### Needs human review", "");
  if (m.escalated.length === 0) L.push("_None._", "");
  for (const item of m.escalated) {
    const pr = openPr(item);
    L.push(`#### ${item.rule}: ${item.message}`, "");
    L.push(`- **Where:** \`${item.file}${item.line ? `:${item.line}` : ""}\` · [issue \`${item.issueKey}\`](${item.issueUrl})${pr ? ` · draft PR ${pr.url}` : ""}`);
    const said = new Set<string>();
    const why = whyStopped(item.finalReasons, said);
    if (why) L.push(`- **Why a person is needed:** ${why.line}`, ...why.others.map((r) => `  - ${r}`));
    const notes: string[] = [];
    for (const a of item.attempts) {
      L.push(`- **Attempt ${a.n}** (${a.tier ?? "?"}${a.counted ? "" : ", not counted"}): ${attemptLine(a, said)} · ${evidenceLine(a)} · patch \`${a.evidenceDir}/repair.patch\``);
      const team = attemptTeamNotes(a, said);
      if (team.length > 0) notes.push(`- **Agent team, attempt ${a.n}:** ${team.join(" ")}`);
    }
    L.push(...notes, "");
  }
  if (m.underReview.length > 0) {
    L.push("### Fix under review", "", "Every check passed (the tests and SonarQube), but the Verifier gave no opinion, so no pull request was opened. The change is in the attempt's patch; read it and decide.", "");
    for (const item of m.underReview) {
      const a = reviewAttempt(item)!;
      L.push(`#### ${item.rule}: ${item.message}`, "");
      L.push(`- **Where:** \`${item.file}${item.line ? `:${item.line}` : ""}\` · [issue \`${item.issueKey}\`](${item.issueUrl})`);
      const said = new Set<string>();
      const why = whyStopped(item.finalReasons, said);
      if (why) L.push(`- **Why it waits:** ${why.line}`, ...why.others.map((r) => `  - ${r}`));
      L.push(`- **The change:** [\`repair.patch\`](<${patchLink(item, a)}>) (\`${a.evidenceDir}/repair.patch\`) · attempt ${a.n} · ${evidenceLine(a)}`);
      const team = attemptTeamNotes(a, said);
      if (team.length > 0) L.push(`- **Agent team:** ${team.join(" ")}`);
      L.push("");
    }
  }
  L.push("", "### Not reached", "");
  if (m.notReached.length === 0) L.push("_None._", "");
  for (const item of m.notReached) L.push(`- **${item.rule}** in \`${item.file}${item.line ? `:${item.line}` : ""}\` (score ${item.score}): ${sentences(item.finalReasons) || "not started"} · [issue](${item.issueUrl})`);
  L.push("", "### Deferred as out of bounds", "");
  if (outOfBounds.length === 0) L.push("_None._", "");
  else {
    L.push("| Rule | Where | Why deferred |", "|---|---|---|");
    for (const d of outOfBounds) L.push(`| \`${d.rule}\` | [\`${d.file}${d.line ? `:${d.line}` : ""}\`](${d.issueUrl}) | ${d.reason} |`);
  }
  L.push("", "### Already has a pull request", "", "These were not repaired again: a pull request for them is still open, waiting for a person.", "");
  if (waiting.length === 0) L.push("_None._", "");
  else {
    L.push("| Rule | Where | Open pull request |", "|---|---|---|");
    for (const d of waiting) L.push(`| \`${d.rule}\` | [\`${d.file}${d.line ? `:${d.line}` : ""}\`](${d.issueUrl}) | ${d.pullRequests!.map((pr) => `[#${pr.number}](${pr.url})`).join(", ")} |`);
  }
  L.push("");

  L.push("## Model usage", "");
  L.push("| Tier | Model requests | Repair runs | Status at the end |", "|---|---|---|---|");
  for (const t of tierUsage(state)) L.push(`| ${t.name} | ${t.requests} | ${t.repairs} | ${t.status} |`);
  L.push("");

  if (input.metrics) {
    const m = input.metrics;
    L.push("## Run metrics", "");
    L.push(`${m.attempts} repair attempts · waited ${minutes(m.waitedMs)} in ${m.waits} waits (pacing and model limits) · ${m.heartbeats} heartbeats · ${m.events} events.`, "");
    if (m.tiers.length > 0) {
      L.push("| Tier | Tirion runs | Model requests | Input tokens | Cached input | Output tokens | Limit hits |", "|---|---|---|---|---|---|---|");
      for (const t of m.tiers) L.push(`| ${t.tier} | ${t.runs} | ${t.modelRequests} | ${t.inputTokens.toLocaleString("en")} | ${t.cachedInputTokens.toLocaleString("en")} | ${t.outputTokens.toLocaleString("en")} | ${t.limitHits} |`);
      L.push("");
    }
    if (m.steps.length > 0) {
      L.push("| Step | Runs | Total time | Longest | Failed |", "|---|---|---|---|---|");
      for (const st of m.steps) L.push(`| ${st.step} | ${st.count} | ${minutes(st.totalMs)} | ${minutes(st.maxMs)} | ${st.failures} |`);
      L.push("");
    }
  }

  L.push("## Evidence and integrity", "");
  L.push(`- **Evidence log:** \`${input.ledgerPath}\`: ${ledger.entries} events, hash chain **${ledger.ok ? "intact" : "BROKEN"}**${ledger.ok ? "" : `: ${ledger.errors.slice(0, 3).join("; ")}`}`);
  L.push(`- **First and last event:** ${ledger.firstAt ?? "?"} → ${ledger.lastAt ?? "?"} (${duration(ledger.spanSeconds)} of continuous logging)`);
  if (ledger.longestGap) L.push(`- **Longest silence between two events:** ${duration(ledger.longestGap.seconds)} (after event ${ledger.longestGap.afterSeq})`);
  L.push(`- **Head hash:** \`${ledger.headHash}\``);
  L.push(`- **Writers:** ${ledger.writers.length} process(es)${state.resumes.length ? `; resumed at ${state.resumes.join(", ")}` : ""}`);
  L.push("- **Check it yourself:** `oracle verify-log <run folder>` recomputes every hash. Timestamps that O.R.A.C.L.E cannot forge are in SonarQube (analysis dates per analysis id above) and GitHub (PR creation times).");
  L.push("", `<sub>Generated ${input.generatedAt} by O.R.A.C.L.E. Verification is independent of the repair agent: tests, diff checks and SonarQube decide.</sub>`);
  return L.join("\n");
}

export function evidenceLine(a: AttemptRecord): string {
  const e = a.evidence;
  const parts: string[] = [];
  if (e?.tests) parts.push(!e.tests.configured ? "tests not configured" : !e.tests.ran ? "tests could not run" : `tests ${e.tests.total} run, ${e.tests.newlyFailing.length} newly failing`);
  if (e?.diff) parts.push(`diff +${e.diff.added} −${e.diff.removed}${e.diff.violations.length ? `, ${e.diff.violations.length} bound(s) broken` : ""}`);
  if (e?.sonar) {
    parts.push(
      e.sonar.ok
        ? `SonarQube \`${a.verifyAnalysisId?.slice(0, 8) ?? "?"}\` vs baseline \`${a.verifyBaselineAnalysisId?.slice(0, 8) ?? "?"}\`: target ${e.sonar.target ? `${e.sonar.target.before}→${e.sonar.target.after}` : String(e.sonar.targetFixed)}, ${e.sonar.newIssues.length} new issues`
        : `SonarQube analysis failed: ${e.sonar.error ?? "?"}`
    );
  }
  if (a.tirion) parts.push(`Tirion ${a.tirion.outcome}${a.tirion.providerRequests !== undefined ? `, ${a.tirion.providerRequests} model requests` : ""}${a.tirion.continued ? `, continued after ${a.tirion.continued} pause(s)` : ""}${a.tirion.sessionId ? `, session \`${a.tirion.sessionId}\`` : ""}`);
  return parts.join(" · ") || "none recorded";
}

/** The verdict of one attempt and why; reasons the fix already shows (`said`) are not repeated. */
export function attemptLine(a: AttemptRecord, said: Set<string> = new Set()): string {
  if (a.interrupted) return a.interrupted;
  const d = a.decision;
  if (!d) return "no decision recorded";
  const failed = d.failed.length ? `failed ${d.failed.map((c) => CRITERION[c] ?? c).join(", ")}` : "";
  const reasons = unsaid(d.reasons, said).map(sentence).join(" ").replace(/(?<!\.)\.$/, "");
  const why = [failed, reasons].filter(Boolean).join(": ");
  return `${d.verdict}${why ? `: ${why}` : ""}${a.pr ? ` (PR ${a.pr.url}, ${a.pr.finalState ?? "open"})` : ""}`;
}
