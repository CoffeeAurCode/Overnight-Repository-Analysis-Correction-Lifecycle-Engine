// Stage 07 · Report. The morning handover: an honest account of the run in three sections:
//   1. Verified fixes: a PR is open and every acceptance criterion passed.
//   2. Failed or rejected repairs: the reason and the check that failed.
//   3. Unresolved work: needs a person, not reached, or deferred as out of bounds.
// Every entry links to its evidence, and the report ends with the evidence log's integrity check.

import type { LedgerVerification } from "../evidence/ledger.ts";
import type { RunMetrics } from "../observe/metrics.ts";
import type { AttemptRecord, IssueRecord, RunState } from "../run/state.ts";

export interface ReportInput {
  state: RunState;
  ledger: LedgerVerification;
  ledgerPath: string;
  sonarHost: string;
  generatedAt: string;
  metrics?: RunMetrics;
}

const minutes = (ms: number) => `${(ms / 60_000).toFixed(1)} min`;

interface Model {
  verified: IssueRecord[];
  failed: IssueRecord[];
  escalated: IssueRecord[];
  notReached: IssueRecord[];
}

function model(state: RunState): Model {
  const items = state.queue.map((key) => state.issues[key]!).filter(Boolean);
  return {
    verified: items.filter((i) => i.status === "verified"),
    failed: items.filter((i) => i.status === "rejected"),
    escalated: items.filter((i) => i.status === "escalated"),
    notReached: items.filter((i) => i.status === "not_reached" || i.status === "queued" || i.status === "in_progress")
  };
}

const lastAttempt = (item: IssueRecord): AttemptRecord | undefined => [...item.attempts].reverse().find((a) => a.decision) ?? item.attempts.at(-1);
const openPr = (item: IssueRecord) => [...item.attempts].reverse().find((a) => a.pr && a.pr.finalState !== "closed")?.pr;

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

function tierUsage(state: RunState): { name: string; requests: number; repairs: number; status: string }[] {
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
  L.push(`Run \`${state.runId}\` · ${started} → ${ended} (${duration((Date.parse(ended) - Date.parse(started)) / 1000)})${state.stopReason ? ` · stopped because ${state.stopReason}` : ""}`, "");
  L.push("## At a glance", "");
  L.push("| | |", "|---|---|");
  L.push(`| ✅ Verified fixes (PR open, all checks passed) | **${m.verified.length}** |`);
  L.push(`| ❌ Failed or rejected repairs | **${m.failed.length}** |`);
  L.push(`| ⚠️ Needs human review | **${m.escalated.length}** |`);
  L.push(`| ⏳ Not reached | **${m.notReached.length}** |`);
  L.push(`| ⏭️ Deferred as out of bounds | **${state.deferred.length}** |`);
  for (const b of state.baselines ?? []) {
    L.push(`| Baseline ${b.epoch} | \`${b.sha.slice(0, 12)}\` "${b.subject}" · pinned ${b.pinnedAt} · ${b.openIssues} open issues${b.epoch !== "baseline-1" ? ` (${b.newIssues} new)` : ""} · analysis \`${b.analysisId ?? "?"}\` |`);
    const t = b.tests;
    if (t) L.push(`| Tests at ${b.epoch} | ${!t.configured ? "not configured" : !t.ran ? `could not run (${t.error ?? "?"})` : `${t.total} tests × ${t.runs} runs, ${t.failing} known failing${t.flaky ? ` (${t.flaky} flaky)` : ""}`} |`);
  }
  L.push(`| PRs opened in | \`${state.target.prRepo}\` |`, "");

  L.push("## 1. Verified fixes", "");
  if (m.verified.length === 0) L.push("_None this run._", "");
  for (const item of m.verified) {
    const a = lastAttempt(item)!;
    const pr = openPr(item);
    L.push(`### ${item.rule}: ${item.message}`, "");
    L.push(`- **Where:** \`${item.file}${item.line ? `:${item.line}` : ""}\` · [issue \`${item.issueKey}\`](${item.issueUrl})`);
    if (pr) L.push(`- **Pull request:** ${pr.url} (opened ${pr.createdAt}, ${pr.finalState === "ready" ? "ready for review" : pr.finalState ?? "open"})`);
    L.push(`- **Change:** ${a.evidence?.diff ? `${a.evidence.diff.files.map((f) => `\`${f}\``).join(", ")}, +${a.evidence.diff.added} −${a.evidence.diff.removed}` : "?"} · attempt ${a.n} on ${a.tier ?? "?"}${a.model ? ` (${a.model})` : ""}`);
    L.push(`- **Evidence:** ${evidenceLine(a)}`);
    L.push(`- **Evidence folder:** \`${a.evidenceDir}\``, "");
  }

  L.push("## 2. Failed or rejected repairs", "");
  if (m.failed.length === 0) L.push("_None this run._", "");
  for (const item of m.failed) {
    L.push(`### ${item.rule}: ${item.message}`, "");
    L.push(`- **Where:** \`${item.file}${item.line ? `:${item.line}` : ""}\` · [issue \`${item.issueKey}\`](${item.issueUrl})`);
    for (const a of item.attempts) L.push(`- **Attempt ${a.n}** (${a.tier ?? "?"}${a.counted ? "" : ", not counted"}): ${attemptLine(a)}`);
    L.push("");
  }

  L.push("## 3. Unresolved work", "");
  L.push("### Needs human review", "");
  if (m.escalated.length === 0) L.push("_None._", "");
  for (const item of m.escalated) {
    const pr = openPr(item);
    L.push(`#### ${item.rule}: ${item.message}`, "");
    L.push(`- **Where:** \`${item.file}${item.line ? `:${item.line}` : ""}\` · [issue \`${item.issueKey}\`](${item.issueUrl})${pr ? ` · draft PR ${pr.url}` : ""}`);
    L.push(`- **Why a person is needed:** ${item.finalReasons.join("; ")}`);
    for (const a of item.attempts) L.push(`- **Attempt ${a.n}** (${a.tier ?? "?"}${a.counted ? "" : ", not counted"}): ${attemptLine(a)} · ${evidenceLine(a)} · patch \`${a.evidenceDir}/repair.patch\``);
    L.push("");
  }
  L.push("", "### Not reached", "");
  if (m.notReached.length === 0) L.push("_None._", "");
  for (const item of m.notReached) L.push(`- **${item.rule}** in \`${item.file}${item.line ? `:${item.line}` : ""}\` (score ${item.score}): ${item.finalReasons.join("; ") || "not started"} · [issue](${item.issueUrl})`);
  L.push("", "### Deferred as out of bounds", "");
  if (state.deferred.length === 0) L.push("_None._", "");
  else {
    L.push("| Rule | Where | Why deferred |", "|---|---|---|");
    for (const d of state.deferred) L.push(`| \`${d.rule}\` | [\`${d.file}${d.line ? `:${d.line}` : ""}\`](${d.issueUrl}) | ${d.reason} |`);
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

function evidenceLine(a: AttemptRecord): string {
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
  if (a.tirion) parts.push(`Tirion ${a.tirion.outcome}${a.tirion.providerRequests !== undefined ? `, ${a.tirion.providerRequests} model requests` : ""}${a.tirion.sessionId ? `, session \`${a.tirion.sessionId}\`` : ""}`);
  return parts.join(" · ") || "none recorded";
}

function attemptLine(a: AttemptRecord): string {
  if (a.interrupted) return a.interrupted;
  const d = a.decision;
  if (!d) return "no decision recorded";
  const failed = d.failed.length ? `failed ${d.failed.map((c) => CRITERION[c] ?? c).join(", ")}: ` : "";
  return `${d.verdict}: ${failed}${d.reasons.join("; ")}${a.pr ? ` (PR ${a.pr.url}, ${a.pr.finalState ?? "open"})` : ""}`;
}

// ------------------------------------------------------------------------------------------ HTML

function renderMetricsHtml(m: RunMetrics): string {
  const tiers = m.tiers.map((t) => `<tr><td>${esc(t.tier)}</td><td>${t.runs}</td><td>${t.modelRequests}</td><td>${t.inputTokens.toLocaleString("en")}</td><td>${t.cachedInputTokens.toLocaleString("en")}</td><td>${t.outputTokens.toLocaleString("en")}</td><td>${t.limitHits}</td></tr>`).join("");
  const steps = m.steps.map((s) => `<tr><td>${esc(s.step)}</td><td>${s.count}</td><td>${minutes(s.totalMs)}</td><td>${minutes(s.maxMs)}</td><td>${s.failures}</td></tr>`).join("");
  return `<h2>Run metrics</h2><p class="meta">${m.attempts} repair attempts · waited ${minutes(m.waitedMs)} in ${m.waits} waits · ${m.heartbeats} heartbeats · ${m.events} events</p>
${tiers ? `<table><thead><tr><th>Tier</th><th>Tirion runs</th><th>Model requests</th><th>Input tokens</th><th>Cached input</th><th>Output tokens</th><th>Limit hits</th></tr></thead><tbody>${tiers}</tbody></table>` : ""}
${steps ? `<h3>Where the time went</h3><table><thead><tr><th>Step</th><th>Runs</th><th>Total</th><th>Longest</th><th>Failed</th></tr></thead><tbody>${steps}</tbody></table>` : ""}`;
}

const esc = (text: unknown) => String(text ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const link = (href: string, text: string) => `<a href="${esc(href)}">${esc(text)}</a>`;
const code = (text: string) => `<code>${esc(text)}</code>`;

export function renderHtml(input: ReportInput): string {
  const { state, ledger } = input;
  const m = model(state);
  const ended = state.finishedAt ?? ledger.lastAt ?? input.generatedAt;
  const where = (item: { file: string; line?: number }) => code(`${item.file}${item.line ? `:${item.line}` : ""}`);
  const card = (cls: string, title: string, body: string) => `<article class="card ${cls}"><h3>${title}</h3>${body}</article>`;

  const verified = m.verified
    .map((item) => {
      const a = lastAttempt(item)!;
      const pr = openPr(item);
      return card(
        "ok",
        `${code(item.rule)} ${esc(item.message)}`,
        `<dl><dt>Where</dt><dd>${where(item)} · ${link(item.issueUrl, item.issueKey)}</dd>` +
          (pr ? `<dt>Pull request</dt><dd>${link(pr.url, pr.url)} · opened ${esc(pr.createdAt)}</dd>` : "") +
          `<dt>Change</dt><dd>${a.evidence?.diff ? `${a.evidence.diff.files.map(code).join(", ")} +${a.evidence.diff.added} −${a.evidence.diff.removed}` : "?"} · attempt ${a.n} on ${esc(a.tier)}</dd>` +
          `<dt>Evidence</dt><dd>${esc(evidenceLine(a).replace(/`/g, ""))}</dd></dl>`
      );
    })
    .join("");
  const failed = m.failed
    .map((item) =>
      card(
        "bad",
        `${code(item.rule)} ${esc(item.message)}`,
        `<p>${where(item)} · ${link(item.issueUrl, item.issueKey)}</p><ol>${item.attempts.map((a) => `<li>${esc(a.tier ?? "")}${a.counted ? "" : " (not counted)"}: ${esc(attemptLine(a))}</li>`).join("")}</ol>`
      )
    )
    .join("");
  const escalated = m.escalated
    .map((item) => {
      const pr = openPr(item);
      return `<li><strong>${esc(item.rule)}</strong> in ${where(item)}: ${esc(item.finalReasons.join("; "))}${pr ? ` · draft ${link(pr.url, `PR #${pr.number}`)}` : ""} · ${link(item.issueUrl, "issue")}<ol>${item.attempts.map((a) => `<li>${esc(a.tier ?? "")}${a.counted ? "" : " (not counted)"}: ${esc(attemptLine(a))} · ${esc(evidenceLine(a).replace(/`/g, ""))}</li>`).join("")}</ol></li>`;
    })
    .join("");
  const notReached = m.notReached.map((item) => `<li><strong>${esc(item.rule)}</strong> in ${where(item)} (score ${item.score}): ${esc(item.finalReasons.join("; ") || "not started")}</li>`).join("");
  const deferred = state.deferred.map((d) => `<tr><td>${code(d.rule)}</td><td>${link(d.issueUrl, `${d.file}${d.line ? `:${d.line}` : ""}`)}</td><td>${esc(d.reason)}</td></tr>`).join("");
  const tiers = tierUsage(state).map((t) => `<tr><td>${esc(t.name)}</td><td>${t.requests}</td><td>${t.repairs}</td><td>${esc(t.status)}</td></tr>`).join("");
  const stat = (n: number, label: string, cls: string) => `<div class="stat ${cls}"><span>${n}</span>${esc(label)}</div>`;

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>O.R.A.C.L.E morning report: ${esc(state.target.repo)}</title>
<style>
:root{--fg:#1c1e21;--muted:#5f6368;--line:#e3e5e8;--bg:#fbfbfc;--ok:#137333;--bad:#b3261e;--warn:#a05a00;--idle:#5f6368}
@media (prefers-color-scheme:dark){:root{--fg:#e8eaed;--muted:#9aa0a6;--line:#3c4043;--bg:#17181a;--ok:#81c995;--bad:#f28b82;--warn:#fdd663;--idle:#9aa0a6}}
*{box-sizing:border-box}body{margin:0;font:15px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--fg);background:var(--bg)}
main{max-width:980px;margin:0 auto;padding:40px 20px 80px}h1{font-size:26px;margin:0 0 4px}h2{font-size:19px;margin:40px 0 12px;padding-bottom:6px;border-bottom:1px solid var(--line)}
h3{font-size:15px;margin:0 0 8px}.meta{color:var(--muted);margin:0 0 24px}code{font:13px ui-monospace,SFMono-Regular,Consolas,monospace;background:color-mix(in srgb,var(--line) 55%,transparent);padding:1px 5px;border-radius:4px}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}.stat{border:1px solid var(--line);border-radius:10px;padding:12px 14px;color:var(--muted)}
.stat span{display:block;font-size:28px;font-weight:650;color:var(--fg);font-variant-numeric:tabular-nums}.stat.ok span{color:var(--ok)}.stat.bad span{color:var(--bad)}.stat.warn span{color:var(--warn)}
.card{border:1px solid var(--line);border-left:4px solid var(--idle);border-radius:8px;padding:14px 16px;margin:0 0 12px}.card.ok{border-left-color:var(--ok)}.card.bad{border-left-color:var(--bad)}
dl{display:grid;grid-template-columns:110px 1fr;gap:4px 12px;margin:0}dt{color:var(--muted)}dd{margin:0;overflow-wrap:anywhere}
table{border-collapse:collapse;width:100%}th,td{text-align:left;border-bottom:1px solid var(--line);padding:6px 8px;vertical-align:top}th{color:var(--muted);font-weight:600}
.empty{color:var(--muted);font-style:italic}a{color:inherit}.integrity{font-size:14px}.integrity li{margin:4px 0}
</style></head><body><main>
<h1>O.R.A.C.L.E morning report</h1>
<p class="meta">${code(state.target.repo)} · run ${code(state.runId)} · ${esc(state.startedAt)} → ${esc(ended)} (${duration((Date.parse(ended) - Date.parse(state.startedAt)) / 1000)})${state.stopReason ? ` · stopped because ${esc(state.stopReason)}` : ""}</p>
<div class="stats">${stat(m.verified.length, "verified fixes", "ok")}${stat(m.failed.length, "failed or rejected", "bad")}${stat(m.escalated.length, "need human review", "warn")}${stat(m.notReached.length, "not reached", "")}${stat(state.deferred.length, "deferred (out of bounds)", "")}</div>
${(state.baselines ?? []).map((b) => `<p class="meta" style="margin:6px 0 0">${esc(b.epoch)}: ${code(b.sha.slice(0, 12))} “${esc(b.subject)}” · pinned ${esc(b.pinnedAt)} · ${b.openIssues} open issues${b.epoch !== "baseline-1" ? ` (${b.newIssues} new)` : ""}${b.tests?.ran ? ` · ${b.tests.total} tests × ${b.tests.runs}, ${b.tests.failing} known failing` : ""}</p>`).join("")}<p class="meta">PRs in ${code(state.target.prRepo)}</p>
<h2>1. Verified fixes</h2>${verified || '<p class="empty">None this run.</p>'}
<h2>2. Failed or rejected repairs</h2>${failed || '<p class="empty">None this run.</p>'}
<h2>3. Unresolved work</h2>
<h3>Needs human review</h3>${escalated ? `<ul>${escalated}</ul>` : '<p class="empty">None.</p>'}
<h3>Not reached</h3>${notReached ? `<ul>${notReached}</ul>` : '<p class="empty">None.</p>'}
<h3>Deferred as out of bounds</h3>${deferred ? `<table><thead><tr><th>Rule</th><th>Where</th><th>Why deferred</th></tr></thead><tbody>${deferred}</tbody></table>` : '<p class="empty">None.</p>'}
<h2>Model usage</h2><table><thead><tr><th>Tier</th><th>Model requests</th><th>Repair runs</th><th>Status at the end</th></tr></thead><tbody>${tiers}</tbody></table>
${input.metrics ? renderMetricsHtml(input.metrics) : ""}
<h2>Evidence and integrity</h2><ul class="integrity">
<li>Evidence log ${code(input.ledgerPath)}: ${ledger.entries} events, hash chain <strong>${ledger.ok ? "intact" : "BROKEN"}</strong>${ledger.ok ? "" : `: ${esc(ledger.errors.slice(0, 3).join("; "))}`}</li>
<li>First and last event: ${esc(ledger.firstAt ?? "?")} → ${esc(ledger.lastAt ?? "?")} (${duration(ledger.spanSeconds)} of continuous logging)</li>
${ledger.longestGap ? `<li>Longest silence between two events: ${duration(ledger.longestGap.seconds)}</li>` : ""}
<li>Head hash ${code(ledger.headHash)}</li>
<li>${ledger.writers.length} writing process(es)${state.resumes.length ? `; resumed at ${esc(state.resumes.join(", "))}` : ""}</li>
<li>Check it yourself: ${code("oracle verify-log <run folder>")} recomputes every hash. SonarQube analysis dates and GitHub PR creation times are timestamps O.R.A.C.L.E cannot forge.</li>
</ul>
<p class="meta" style="margin-top:32px">Generated ${esc(input.generatedAt)}. The repair agent does not verify its own work: tests, diff checks and SonarQube decide.</p>
</main></body></html>`;
}
