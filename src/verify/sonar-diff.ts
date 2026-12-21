// Stage 05 · Verify (SonarQube), as it works on every SonarQube Cloud plan, Free included.
//
// The repaired code and the baseline are both analysed as the MAIN branch of the same public
// "verification" project, one after the other, and their open issues are compared by
// (rule, file) counts. Comparing counts instead of issue keys or line numbers keeps the check
// stable when a repair shifts lines, and errs on the safe side:
//   - the targeted issue is fixed only if its rule's count in its file went DOWN;
//   - any (rule, file) whose count went UP is a new issue introduced by the repair.
// A repair that fixes the target but adds another issue of the same rule in the same file shows no
// decrease, so it is not counted as fixed. That is conservative by design.
//
// Why not branch or PR analysis: the Free plan refuses branch data (HTTP 403), and Cloud's
// `fixedInPullRequest` filter is silently ignored (both checked 2026-12-21).

import { componentPath, type SonarIssue } from "../sonar/client.ts";

export interface IssueDiffEntry {
  rule: string;
  file: string;
  line?: number;
  message: string;
}

export interface IssueSetDiff {
  /** true: the target's (rule, file) count dropped; false: it did not; "unknown": the baseline analysis does not show the target at all. */
  targetFixed: boolean | "unknown";
  target: { rule: string; file: string; before: number; after: number };
  /** Issues whose (rule, file) count increased, one entry per extra issue. */
  newIssues: IssueDiffEntry[];
  /** (rule, file) pairs whose count dropped, besides the target (other issues the change happened to fix). */
  alsoFixed: { rule: string; file: string; fixed: number }[];
  baselineTotal: number;
  afterTotal: number;
}

const keyOf = (rule: string, file: string) => `${rule}\u0000${file}`;

export function compareIssueSets(baseline: readonly SonarIssue[], after: readonly SonarIssue[], projectKey: string, target: { rule: string; file: string }): IssueSetDiff {
  const group = (issues: readonly SonarIssue[]) => {
    const map = new Map<string, SonarIssue[]>();
    for (const issue of issues) {
      const key = keyOf(issue.rule, componentPath(issue.component, projectKey));
      const list = map.get(key) ?? [];
      list.push(issue);
      map.set(key, list);
    }
    return map;
  };
  const before = group(baseline);
  const later = group(after);
  const newIssues: IssueDiffEntry[] = [];
  const alsoFixed: IssueSetDiff["alsoFixed"] = [];
  const targetKey = keyOf(target.rule, target.file);
  for (const [key, afterList] of later) {
    const beforeList = before.get(key) ?? [];
    if (afterList.length > beforeList.length) {
      // Prefer reporting the issues whose line hash the baseline did not have.
      const knownHashes = new Set(beforeList.map((i) => i.hash).filter(Boolean));
      const fresh = [...afterList.filter((i) => !i.hash || !knownHashes.has(i.hash)), ...afterList.filter((i) => i.hash && knownHashes.has(i.hash))];
      for (const issue of fresh.slice(0, afterList.length - beforeList.length)) {
        newIssues.push({ rule: issue.rule, file: componentPath(issue.component, projectKey), ...(issue.line !== undefined ? { line: issue.line } : {}), message: issue.message });
      }
    }
  }
  for (const [key, beforeList] of before) {
    const afterCount = later.get(key)?.length ?? 0;
    if (key !== targetKey && afterCount < beforeList.length) {
      const [rule, file] = key.split("\u0000") as [string, string];
      alsoFixed.push({ rule, file, fixed: beforeList.length - afterCount });
    }
  }
  const targetBefore = before.get(targetKey)?.length ?? 0;
  const targetAfter = later.get(targetKey)?.length ?? 0;
  return {
    targetFixed: targetBefore === 0 ? "unknown" : targetAfter < targetBefore,
    target: { ...target, before: targetBefore, after: targetAfter },
    newIssues,
    alsoFixed,
    baselineTotal: baseline.length,
    afterTotal: after.length
  };
}
