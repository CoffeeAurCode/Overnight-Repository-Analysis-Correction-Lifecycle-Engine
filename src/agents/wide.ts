// The code the verifier reads when it runs on Claude: the numbered code AFTER the repair around every
// place the diff changed. The free Groq tier cannot take this much (8000 tokens a minute), so only the
// Claude input carries it; it is read in the `review` step from the worktree, because the change is not
// committed yet and no other copy of the repaired code exists.

import { readFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";

export interface CodeRow {
  line: number;
  text: string;
  /** The diff added or changed this line (or removed one right before it). */
  changed: boolean;
}

export interface FileCode {
  file: string;
  rows: CodeRow[];
}

/** Lines shown on each side of a changed place: about 150 lines around it. */
export const CONTEXT_RADIUS = 75;

/** The lines of each file's new version that a unified diff changed, 1-based, in order. */
export function changedLines(patch: string): { file: string; lines: number[] }[] {
  const files: { file: string; lines: number[] }[] = [];
  let current: { file: string; lines: number[] } | undefined;
  let newLine = 0;
  let inHunk = false;
  for (const row of patch.split(/\r?\n/)) {
    if (row.startsWith("diff --git ")) {
      current = undefined;
      inHunk = false;
      continue;
    }
    if (!inHunk && row.startsWith("+++ ")) {
      const path = row.slice(4).split("\t")[0]!.trim().replace(/^"|"$/g, "");
      current = path === "/dev/null" ? undefined : { file: path.replace(/^b\//, ""), lines: [] };
      if (current) files.push(current);
      continue;
    }
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(row);
    if (hunk) {
      newLine = Number(hunk[1]);
      inHunk = true;
      continue;
    }
    if (!inHunk || !current) continue;
    if (row.startsWith("+")) current.lines.push(newLine++);
    else if (row.startsWith("-")) current.lines.push(Math.max(1, newLine)); // a removal marks the line that now follows it
    else if (row.startsWith(" ") || row === "") newLine += 1;
  }
  return files.filter((f) => f.lines.length > 0).map((f) => ({ file: f.file, lines: [...new Set(f.lines)].sort((a, b) => a - b) }));
}

/** Windows of `radius` lines either side of each changed line, merged where they overlap or touch. */
export function mergeWindows(lines: readonly number[], radius: number, total: number): [number, number][] {
  const out: [number, number][] = [];
  for (const line of lines) {
    const from = Math.max(1, line - radius);
    const to = Math.min(total, line + radius);
    const last = out[out.length - 1];
    if (last && from <= last[1] + 1) last[1] = Math.max(last[1], to);
    else out.push([from, to]);
  }
  return out;
}

/**
 * The repaired files' code around every changed place, from the worktree. A file that cannot be read
 * (deleted, binary, outside the worktree) is left out: the diff still shows it.
 */
export function readCodeAfter(worktree: string, patch: string, radius = CONTEXT_RADIUS): FileCode[] {
  const out: FileCode[] = [];
  for (const { file, lines } of changedLines(patch)) {
    const path = resolve(join(worktree, file));
    const inside = relative(resolve(worktree), path);
    if (inside === "" || inside.startsWith("..") || isAbsolute(inside)) continue;
    let text: string;
    try {
      text = readFileSync(path, "utf8");
    } catch {
      continue;
    }
    if (text.includes("\u0000")) continue;
    const all = text.split(/\r?\n/);
    if (all.length > 0 && all[all.length - 1] === "") all.pop();
    const marked = new Set(lines);
    const rows: CodeRow[] = [];
    for (const [from, to] of mergeWindows(lines, radius, all.length)) for (let n = from; n <= to; n += 1) rows.push({ line: n, text: all[n - 1]!, changed: marked.has(n) });
    if (rows.length > 0) out.push({ file, rows });
  }
  return out;
}
