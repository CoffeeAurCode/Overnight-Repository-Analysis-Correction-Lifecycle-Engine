// Stage 05 · Verify (diff). Checks a repair's diff against the bounds the plan fixed beforehand.

import type { DiffEvidence } from "../pipeline/decide.ts";
import type { RepairTask } from "../pipeline/plan.ts";
import type { WorktreeDiff } from "../git.ts";
import { matchesAny } from "../util/glob.ts";

export function checkDiff(diff: WorktreeDiff, task: Pick<RepairTask, "allowedFiles" | "maxChangedLines">, protectedPaths: readonly string[]): DiffEvidence {
  const violations: DiffEvidence["violations"] = [];
  const allowed = new Set(task.allowedFiles.map(normal));
  for (const file of diff.files) {
    const path = normal(file.path);
    if (matchesAny(path, protectedPaths) && file.status !== "added") {
      violations.push({ criterion: "tests_untouched", detail: `${file.status === "deleted" ? "deletes" : "modifies"} test file ${path}` });
    } else if (!allowed.has(path)) {
      violations.push({ criterion: "diff_in_scope", detail: `${file.status === "added" ? "adds" : file.status === "deleted" ? "deletes" : "changes"} ${path}, which is outside the planned files` });
    }
    if (file.binary) violations.push({ criterion: "diff_in_scope", detail: `changes binary file ${path}` });
  }
  const changed = diff.added + diff.removed;
  if (changed > task.maxChangedLines) {
    violations.push({ criterion: "diff_in_budget", detail: `${changed} changed lines (+${diff.added} -${diff.removed}), over the budget of ${task.maxChangedLines}` });
  }
  return { files: diff.files.map((f) => normal(f.path)), added: diff.added, removed: diff.removed, violations };
}

const normal = (path: string) => path.replace(/\\/g, "/").replace(/^\.\//, "");
