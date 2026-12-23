// The code the verifier reads when it runs on Claude: the numbered code AFTER the repair around every
// place the diff changed. The free Groq tier cannot take this much (8000 tokens a minute), so only the
// Claude input carries it; it is read in the `review` step from the worktree, because the change is not
// committed yet and no other copy of the repaired code exists.
//
// Besides the code, a Claude verifier is shown what the diff alone hides: the import lines of each changed
// file that are not on screen, and the places that use the functions the diff changed (`readReach`), so it
// can follow an error or a cancel into the code that calls the helper.

import { readFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import { run } from "../util/proc.ts";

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

// ------------------------------------------------------------------------- Imports and callers

/** Lines shown on each side of a place that uses a changed function. */
export const CALLER_RADIUS = 12;
/** Most places shown for one name; a name used more often than `MANY_USES` shows only those in the changed file. */
export const MAX_SITES_PER_NAME = 12;
export const MANY_USES = 40;
/** Most names looked up, and the time the whole search may take. */
const MAX_NAMES = 30;
const SEARCH_TIMEOUT_MS = 8000;
const SEARCH_TOTAL_MS = 25_000;
const MAX_FILE_BYTES = 1_000_000;

export interface ImportLines {
  file: string;
  rows: { line: number; text: string }[];
}

/** One place that uses a changed function: the lines around it (`changed` marks the use itself) and the function it is in. */
export interface CallSite {
  file: string;
  line: number;
  inside?: string;
  rows: CodeRow[];
}

/** A changed function or method, and where it is used. */
export interface CalledName {
  name: string;
  /** The changed files it is defined or changed in. */
  files: string[];
  /** How many places use it, definitions not counted. */
  uses: number;
  /** More than `MANY_USES`: only the places in the changed files are listed. */
  many: boolean;
  sites: CallSite[];
  /** Places that were left out of `sites` (over the limit, or not in a changed file for a name used often). */
  omitted: number;
}

export interface Reach {
  imports: ImportLines[];
  /** The names looked up, with their places. Empty when the search failed. */
  callers: CalledName[];
  /** Set when the callers could not be searched at all: why. */
  searchFailed?: string;
  /** No changed line is inside a function that has a name worth searching. */
  noFunction?: boolean;
}

/** The lines of a file of the worktree, or undefined when it cannot be read (outside the worktree, binary, too big). */
function fileLines(worktree: string, file: string): string[] | undefined {
  const path = resolve(join(worktree, file));
  const inside = relative(resolve(worktree), path);
  if (inside === "" || inside.startsWith("..") || isAbsolute(inside)) return undefined;
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    return undefined;
  }
  if (text.length > MAX_FILE_BYTES || text.includes("\u0000")) return undefined;
  const all = text.split(/\r?\n/);
  if (all.length > 0 && all[all.length - 1] === "") all.pop();
  return all;
}

const IMPORT_LINE = new RegExp(
  "^\\s*(?:" +
    [
      "import\\s", // Python, JS, TS, Java, Kotlin, Go, Swift
      "from\\s+[\\w./@-]+\\s+import\\b", // Python
      "export\\s[^;=]*\\sfrom\\s", // JS, TS
      "(?:const|let|var)\\s+[^=]+=\\s*(?:await\\s+)?require\\s*\\(", // CommonJS
      "using\\s+(?:static\\s+)?[\\w.= ]+;", // C#
      "(?:pub(?:\\([^)]*\\))?\\s+)?use\\s+[\\w\\\\:{}, *]+[;{]?", // Rust, PHP
      "extern\\s+crate\\b", // Rust
      "(?:require_relative|require_once|include_once|require|autoload)\\s*\\(?\\s*['\"\\w]", // Ruby, PHP
      "(?:include|load)\\s*\\(?\\s*['\"]", // PHP, Ruby
      "#\\s*(?:include|import)\\b" // C, C++, Objective-C
    ].join("|") +
    ")"
);
const opens = (text: string) => (text.match(/[({]/g)?.length ?? 0) - (text.match(/[)}]/g)?.length ?? 0);
const MAX_IMPORT_LINES_PER_FILE = 80;

/** The import and include lines of a file that are not in `shown`, with the lines a statement continues on. */
export function importLines(lines: readonly string[], shown: ReadonlySet<number>): { line: number; text: string }[] {
  const out: { line: number; text: string }[] = [];
  let goBlock = false;
  let i = 0;
  while (i < lines.length && out.length < MAX_IMPORT_LINES_PER_FILE) {
    const text = lines[i]!;
    let end = i; // the last line of what starts here
    if (goBlock) {
      if (/^\s*\)/.test(text)) goBlock = false;
      if (text.trim() !== "" && !shown.has(i + 1)) out.push({ line: i + 1, text });
    } else if (/^\s*import\s*\(\s*(?:\/\/.*)?$/.test(text)) {
      goBlock = true;
      if (!shown.has(i + 1)) out.push({ line: i + 1, text });
    } else if (IMPORT_LINE.test(text)) {
      for (let depth = opens(text); depth > 0 && end + 1 < lines.length && end - i < 25; ) {
        end += 1;
        depth += opens(lines[end]!);
      }
      for (let n = i; n <= end; n += 1) if (!shown.has(n + 1)) out.push({ line: n + 1, text: lines[n]! });
    }
    i = end + 1;
  }
  return out;
}

// What a definition looks like, in the languages the pipeline meets, by simple patterns that need no parser.
const NOT_NAMES = new Set(["if", "for", "while", "switch", "catch", "function", "return", "with", "else", "do", "try", "using", "foreach", "lock", "fixed", "sizeof", "typeof", "new", "super", "this", "elif", "when", "match", "await", "async", "def", "fn", "func", "fun", "constructor"]);
/** Words that start a statement, not a declaration: `puts helper(x)` and `with helper(x):` are uses. */
const NOT_TYPES = "return|else|throw|await|yield|case|delete|typeof|new|raise|del|assert|print|printf|puts|pp|p|echo|elif|elsif|if|unless|until|for|while|with|except|rescue|ensure|lambda|and|or|not|in|is|from|import|exec|require|include|extend|global|nonlocal|fail|expect|then|do|begin";
const MODIFIERS = "public|private|protected|internal|static|final|abstract|virtual|override|async|synchronized|sealed|extern|unsafe|partial|native|readonly|get|set";
const DEFINITIONS: RegExp[] = [
  /^\s*(?:async\s+)?def\s+(?:\w+\.)?(\w+[?!]?)/, // Python, Ruby
  /\bfunction(?:\s*\*\s*|\s+)&?(\w+)\s*\(/, // JS, TS, PHP
  /^\s*(?:export\s+)?(?:(?:const|let|var|public|private|protected|static|readonly)\s+)*(\w+)\s*(?::[^=]+)?=\s*(?:async\s*)?(?:function\b|\([^)]*\)\s*(?::[^=]+?)?=>|\w+\s*=>)/, // JS, TS: a function in a variable
  /^\s*func\s+(?:\([^)]*\)\s*)?(\w+)\s*[[(]/, // Go
  /\b(?:fn|fun)\s+(?:<[^>]*>\s*)?(?:\w+\.)?(\w+)\s*[(<]/, // Rust, Kotlin
  new RegExp(`^\\s*(?:(?:${MODIFIERS})\\s+)*\\*?\\s*(\\w+)\\s*(?:<[^>]*>)?\\s*\\([^)]*\\)\\s*(?::\\s*[^{;=]+?)?\\s*\\{\\s*$`), // JS, TS: a method
  new RegExp(`^(?!\\s*(?:async\\s+)?(?:${NOT_TYPES})\\b)\\s*(?:(?:${MODIFIERS})\\s+)*(?:[\\w.]+(?:<[^>()]*>)?(?:\\[\\])*\\??\\s+)+(\\w+)\\s*(?:<[^>()]*>)?\\s*\\([^;]*$`) // Java, C#, C, C++: a method
];

/** The name a line defines, when it looks like the start of a function or method. */
export function definedName(text: string): string | undefined {
  for (const pattern of DEFINITIONS) {
    const name = pattern.exec(text)?.[1];
    if (name && !NOT_NAMES.has(name)) return name;
  }
  return undefined;
}

/** Whether a line is a definition of `name` (a use that is only the definition is not a caller). */
function defines(text: string, name: string): boolean {
  return DEFINITIONS.some((pattern) => pattern.exec(text)?.[1] === name);
}

const indentOf = (text: string): number => text.match(/^\s*/)![0].replace(/\t/g, "    ").length;

/**
 * The name of the function that contains line `n` (1-based): the nearest definition above it that is less
 * indented, so a sibling function or a class body does not count. Undefined when the line is outside any.
 */
export function enclosingName(lines: readonly string[], n: number): string | undefined {
  const own = lines[n - 1];
  if (own === undefined || own.trim() === "") return undefined;
  const ownName = definedName(own);
  if (ownName) return ownName;
  const indent = indentOf(own);
  // A closing brace or `end` belongs to the block whose header is as far in as it is.
  let limit = /^\s*(?:[}\])]|end\b)/.test(own) ? indent + 1 : indent;
  for (let i = n - 1; i >= 1 && i > n - 3000; i -= 1) {
    const text = lines[i - 1]!;
    if (text.trim() === "" || /^\s*\{\s*$/.test(text)) continue; // an Allman brace sits level with its header
    const here = indentOf(text);
    if (here >= limit) continue;
    const name = definedName(text);
    if (name) return name;
    // A block that is not a function: what encloses us is outside it. A `) {` ending a signature is not a block of its own.
    if (!/^\s*[)\]]/.test(text)) limit = here;
  }
  return undefined;
}

const isTestPath = (file: string): boolean => /(^|\/)(tests?|__tests__|specs?)(\/|$)|(^|\/)test_[^/]*$|[._-](test|spec)\.\w+$/i.test(file) || /[a-z0-9]Tests?\.\w+$/.test(file);

/** The functions the diff changed, with the changed files each is in. Short and dunder names say nothing and are skipped. */
function changedFunctions(worktree: string, patch: string): { name: string; files: string[] }[] {
  const found = new Map<string, string[]>();
  for (const { file, lines } of changedLines(patch)) {
    const text = fileLines(worktree, file);
    if (!text) continue;
    for (const line of lines) {
      const name = enclosingName(text, line);
      if (!name || name.length < 3 || /^__.*__$/.test(name)) continue;
      const files = found.get(name) ?? [];
      if (!files.includes(file)) files.push(file);
      found.set(name, files);
    }
  }
  return [...found].slice(0, MAX_NAMES).map(([name, files]) => ({ name, files }));
}

interface Use {
  file: string;
  line: number;
  text: string;
}

/** The lines that contain `name` as a whole word, in the tracked files, by `git grep` (no shell, a time limit). */
async function usesOf(worktree: string, name: string, timeoutMs: number): Promise<{ ok: true; uses: Use[] } | { ok: false; reason: string }> {
  const maxCapture = 4_000_000;
  const result = await run("git", ["-c", "core.quotePath=false", "grep", "-n", "-w", "-F", "-I", "--no-color", "-e", name, "--"], { cwd: worktree, timeoutMs, maxCapture });
  if (result.spawnError) return { ok: false, reason: "git could not be started" };
  if (result.timedOut) return { ok: false, reason: `git grep took more than ${Math.round(timeoutMs / 1000)} s` };
  if (result.exitCode !== 0 && result.exitCode !== 1) return { ok: false, reason: `git grep failed (exit ${result.exitCode ?? result.signal})` };
  const rows = result.stdout.split(/\r?\n/);
  // Only the tail of a very long output is kept: its first line may be cut in two.
  if (result.stdout.length >= maxCapture) rows.shift();
  const uses: Use[] = [];
  for (const row of rows) {
    const m = /^(.+?):(\d+):(.*)$/.exec(row);
    if (m) uses.push({ file: m[1]!, line: Number(m[2]), text: m[3]! });
  }
  return { ok: true, uses };
}

/**
 * What the verifier needs beyond the code it is shown: the import lines of each changed file that are not
 * in `shown`, and, for each function the diff changed, the places that use its name in the repository.
 * Never throws: a search that fails leaves `callers` empty and says why in `searchFailed`.
 */
export async function readReach(worktree: string, patch: string, shown: readonly FileCode[], options: { timeoutMs?: number } = {}): Promise<Reach> {
  const reach: Reach = { imports: [], callers: [] };
  const visible = new Map<string, Set<number>>(shown.map((f) => [f.file, new Set(f.rows.map((r) => r.line))]));
  try {
    for (const { file } of changedLines(patch)) {
      const text = fileLines(worktree, file);
      if (!text) continue;
      const rows = importLines(text, visible.get(file) ?? new Set());
      if (rows.length > 0) reach.imports.push({ file, rows });
    }
  } catch {
    // the imports are a help, not a need
  }
  try {
    const names = changedFunctions(worktree, patch);
    if (names.length === 0) return { ...reach, noFunction: true };
    const started = Date.now();
    const cache = new Map<string, string[] | undefined>();
    const read = (file: string) => {
      if (!cache.has(file)) cache.set(file, fileLines(worktree, file));
      return cache.get(file);
    };
    const changedFiles = new Set(changedLines(patch).map((f) => f.file));
    const callers: CalledName[] = [];
    for (const { name, files } of names) {
      const left = (options.timeoutMs ?? SEARCH_TOTAL_MS) - (Date.now() - started);
      if (left <= 0) return { ...reach, searchFailed: "the search took too long" };
      const found = await usesOf(worktree, name, Math.min(SEARCH_TIMEOUT_MS, left));
      if (!found.ok) return { ...reach, searchFailed: found.reason };
      // A definition and an import line are not places that call it.
      const real = found.uses.filter((u) => !defines(u.text, name) && !IMPORT_LINE.test(u.text));
      const many = real.length > MANY_USES;
      const onScreen = (u: Use) => visible.get(u.file)?.has(u.line) === true;
      const candidates = real
        .filter((u) => !onScreen(u))
        .filter((u) => !many || changedFiles.has(u.file))
        .sort((a, b) => Number(isTestPath(a.file)) - Number(isTestPath(b.file)) || Number(changedFiles.has(b.file)) - Number(changedFiles.has(a.file)) || (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line));
      const sites: CallSite[] = [];
      for (const use of candidates) {
        if (sites.length >= MAX_SITES_PER_NAME) break;
        const text = read(use.file);
        if (!text) continue;
        const from = Math.max(1, use.line - CALLER_RADIUS);
        const to = Math.min(text.length, use.line + CALLER_RADIUS);
        const rows: CodeRow[] = [];
        for (let n = from; n <= to; n += 1) rows.push({ line: n, text: text[n - 1]!, changed: n === use.line });
        const inside = enclosingName(text, use.line);
        sites.push({ file: use.file, line: use.line, ...(inside && inside !== name ? { inside } : {}), rows });
      }
      callers.push({ name, files, uses: real.length, many, sites, omitted: Math.max(0, real.filter((u) => !onScreen(u)).length - sites.length) });
    }
    return { ...reach, callers };
  } catch (error) {
    return { ...reach, callers: [], searchFailed: error instanceof Error ? error.message.slice(0, 120) : "unknown error" };
  }
}
