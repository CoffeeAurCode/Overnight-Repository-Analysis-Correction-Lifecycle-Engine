// Stage 02 · Prioritise. A transparent, deterministic ranking: no model involved.
//
// Each candidate issue gets a score = impact × verifiability ÷ risk, and the report shows every
// factor, so anyone can see why an issue was picked or deferred. Issues that are out of bounds
// (too many files, too much estimated effort, excluded rules, issues in test code) are not ranked
// at all: they are deferred with a reason and appear under "Unresolved work" in the morning report.
// An issue that already has an open pull request of ours is left out the same way: it is waiting for a
// person, not for another repair.

import type { OracleConfig } from "../config.ts";
import { severityRank } from "../config.ts";
import type { OpenPullRequest } from "../github.ts";
import { componentPath, type SonarIssue } from "../sonar/client.ts";
import { matchesAny } from "../util/glob.ts";

export interface FileCoverage {
  /** Line coverage of the file, 0..1, from the baseline test run. */
  lineRate: number;
}

export interface RankFactors {
  /** Worst impact severity weight (INFO 1 .. BLOCKER 5) times the software-quality weight (times the new-code boost for fresh issues). */
  impact: number;
  /** How well a repair can be checked: test coverage of the file(s) in scope. */
  verifiability: number;
  /** Repair risk: grows with estimated effort, files in scope and lines in the issue range. */
  risk: number;
}

export interface RankedIssue {
  issue: SonarIssue;
  file: string;
  /** Every file the repair may touch: the issue's file plus the files on its data path. */
  scopeFiles: string[];
  effortMinutes: number;
  worstSeverity: string;
  qualities: string[];
  score: number;
  factors: RankFactors;
  notes: string[];
}

export interface DeferredIssue {
  issue: SonarIssue;
  file: string;
  reason: string;
  /** Set when the issue was left alone because these pull requests are already open for it. */
  pullRequests?: PullRequestMention[];
}

export interface PullRequestMention {
  number: number;
  url: string;
}

/**
 * The open pull requests that belong to an issue, by issue key. `renderPrBody` writes the sentence this
 * reads ("Automated repair of SonarQube issue [`<key>`]"): a pull request belongs to the issue whose
 * full key stands there. Only pull requests from O.R.A.C.L.E's own `oracle/` branches count, so nobody
 * else's text can take an issue out of the queue, and a key that is merely part of another one never matches.
 */
export function pullRequestsByIssue(openPullRequests: readonly Pick<OpenPullRequest, "number" | "url" | "headRefName" | "body">[]): Map<string, PullRequestMention[]> {
  const byIssue = new Map<string, PullRequestMention[]>();
  for (const pr of openPullRequests) {
    if (!pr.headRefName.startsWith("oracle/")) continue;
    for (const [, key] of pr.body.matchAll(/Automated repair of SonarQube issue \[`([^`\r\n]+)`\]/g)) {
      const list = byIssue.get(key!) ?? [];
      if (!list.some((known) => known.number === pr.number)) list.push({ number: pr.number, url: pr.url });
      byIssue.set(key!, list);
    }
  }
  return byIssue;
}

const SEVERITY_WEIGHT: Record<string, number> = { INFO: 1, LOW: 2, MEDIUM: 3, HIGH: 4, BLOCKER: 5 };
const QUALITY_WEIGHT: Record<string, number> = { SECURITY: 1.3, RELIABILITY: 1.2, MAINTAINABILITY: 1.0 };

/** Sonar effort strings ("5min", "1h", "1h30min", "2d") in minutes. A workday is 8h. */
export function effortMinutes(effort: string | undefined): number {
  if (!effort) return 0;
  let total = 0;
  // One piece at a time, so it stays linear: a number counts only when a unit follows it.
  let n: number | undefined;
  for (const [piece] of effort.matchAll(/\d+|min|[dh]|\S/g)) {
    if (n !== undefined && (piece === "d" || piece === "h" || piece === "min")) total += piece === "d" ? n * 8 * 60 : piece === "h" ? n * 60 : n;
    n = /^\d/.test(piece) ? Number(piece) : undefined;
  }
  return total;
}

/** The files a repair of this issue may need to touch: its own file plus every flow location's file. */
export function scopeFilesOf(issue: SonarIssue, projectKey: string): string[] {
  const files = [componentPath(issue.component, projectKey)];
  for (const flow of issue.flows ?? []) for (const location of flow.locations) files.push(componentPath(location.component, projectKey));
  return [...new Set(files)];
}

export function prioritise(
  issues: readonly SonarIssue[],
  config: Pick<OracleConfig, "selection" | "tests" | "sonar">,
  coverage: ReadonlyMap<string, FileCoverage> | undefined,
  now: Date = new Date(),
  /** Issues that already have an open pull request (see `pullRequestsByIssue`): not ranked, deferred. */
  withPullRequest: ReadonlyMap<string, readonly PullRequestMention[]> = new Map()
): { ranked: RankedIssue[]; deferred: DeferredIssue[] } {
  const sel = config.selection;
  const ranked: RankedIssue[] = [];
  const deferred: DeferredIssue[] = [];
  const minRank = severityRank(sel.minSeverity);

  for (const issue of issues) {
    const file = componentPath(issue.component, config.sonar.projectKey);
    const defer = (reason: string) => deferred.push({ issue, file, reason });
    const impacts = (issue.impacts ?? []).filter((impact) => sel.qualities.includes(impact.softwareQuality));
    if (sel.includeRules.length > 0 && !sel.includeRules.includes(issue.rule)) continue; // not in scope at all
    if (sel.excludeRules.includes(issue.rule)) {
      defer(`rule ${issue.rule} is excluded by configuration`);
      continue;
    }
    if (impacts.length === 0) continue; // outside the configured software qualities
    const worst = impacts.reduce((a, b) => (severityRank(b.severity) > severityRank(a.severity) ? b : a), impacts[0]!);
    if (severityRank(worst.severity) < minRank) continue; // below the configured severity floor
    // Repairing it again would only repeat a pull request that is still waiting for a person.
    const open = withPullRequest.get(issue.key);
    if (open?.length) {
      deferred.push({ issue, file, reason: `it already has an open pull request: ${open.map((pr) => `#${pr.number} (${pr.url})`).join(", ")}`, pullRequests: open.map((pr) => ({ ...pr })) });
      continue;
    }
    if (!issue.textRange) {
      defer("the issue is on the whole file (no line range), too broad for a bounded repair");
      continue;
    }
    if (matchesAny(file, config.tests.protectedPaths)) {
      defer("the issue is in test code, which repairs may not modify");
      continue;
    }
    const scopeFiles = scopeFilesOf(issue, config.sonar.projectKey);
    if (scopeFiles.length > sel.maxFilesPerRepair) {
      defer(`its data path spans ${scopeFiles.length} files (limit ${sel.maxFilesPerRepair})`);
      continue;
    }
    if (scopeFiles.some((f) => matchesAny(f, config.tests.protectedPaths))) {
      defer("its data path runs through test code, which repairs may not modify");
      continue;
    }
    const notes: string[] = [];
    const effort = effortMinutes(issue.effort);
    if (effort > sel.maxEffortMinutes) {
      defer(`Sonar estimates ${issue.effort} of work (limit ${sel.maxEffortMinutes} min)`);
      continue;
    }

    let impact = SEVERITY_WEIGHT[worst.severity]! * Math.max(...impacts.map((i) => QUALITY_WEIGHT[i.softwareQuality] ?? 1));
    // New code first: an issue SonarQube dates to a recent commit is most likely a fresh regression,
    // the cheapest moment to fix it.
    const created = issue.creationDate ? Date.parse(issue.creationDate) : Number.NaN;
    if (sel.newCodeDays > 0 && !Number.isNaN(created) && now.getTime() - created <= sel.newCodeDays * 86_400_000) {
      impact *= sel.newCodeBoost;
      notes.push(`new code: introduced ${issue.creationDate!.slice(0, 16).replace("T", " ")} UTC (impact ×${sel.newCodeBoost})`);
    }

    let verifiability: number;
    if (!coverage) {
      verifiability = 1;
      notes.push("no coverage data: verifiability is neutral");
    } else {
      const rates = scopeFiles.map((f) => coverage.get(f)?.lineRate);
      const known = rates.filter((r): r is number => r !== undefined);
      if (known.length === 0) {
        verifiability = 0.6;
        notes.push("no tests cover the files in scope");
      } else {
        const rate = Math.min(...known);
        verifiability = 0.6 + 0.8 * rate; // 0.6 (uncovered) .. 1.4 (fully covered)
        notes.push(`lowest line coverage in scope ${(rate * 100).toFixed(0)}%`);
      }
    }

    const lines = issue.textRange.endLine - issue.textRange.startLine + 1;
    const risk = 1 + effort / 30 + (scopeFiles.length - 1) * 0.5 + Math.max(0, lines - 5) / 20;
    if (scopeFiles.length > 1) notes.push(`data path spans ${scopeFiles.length} files`);

    const score = Number(((impact * verifiability) / risk).toFixed(4));
    ranked.push({
      issue,
      file,
      scopeFiles,
      effortMinutes: effort,
      worstSeverity: worst.severity,
      qualities: impacts.map((i) => i.softwareQuality),
      score,
      factors: { impact: round(impact), verifiability: round(verifiability), risk: round(risk) },
      notes
    });
  }

  // Highest score first; ties broken by file and line so the order is stable between runs.
  ranked.sort((a, b) => b.score - a.score || a.file.localeCompare(b.file) || (a.issue.line ?? 0) - (b.issue.line ?? 0) || a.issue.key.localeCompare(b.issue.key));
  return { ranked, deferred };
}

const round = (n: number) => Number(n.toFixed(3));
