// Reading the agents' answers. Every answer is untrusted text until this code has parsed and checked
// it: a model can wrap JSON in prose, name files it was never given, or just ramble.

import { isObject } from "../util/json.ts";

export interface WorkOrder {
  approach: string;
  steps: string[];
  /** Only files from the allowed scope. */
  files: string[];
  watchOutFor: string[];
}

export interface Review {
  verdict: "confirm" | "doubt";
  reasons: string[];
}

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

const MAX_STEPS = 12;
const MAX_LIST_ITEM = 500;
const MAX_APPROACH = 1200;

const FENCE = "```";

/** What stands inside each pair of code fences, without a `json` label. Plain searches, so linear. */
function fencedBlocks(text: string): string[] {
  const blocks: string[] = [];
  for (let open = text.indexOf(FENCE); open >= 0; ) {
    const close = text.indexOf(FENCE, open + FENCE.length);
    if (close < 0) break;
    const body = text.slice(open + FENCE.length, close);
    blocks.push((body.slice(0, 4).toLowerCase() === "json" ? body.slice(4) : body).trim());
    open = text.indexOf(FENCE, close + FENCE.length);
  }
  return blocks;
}

/** The JSON object in an answer: bare, inside a code fence, or the outermost braces of some prose. */
export function extractJson(content: string): unknown {
  const text = content.trim();
  const candidates: string[] = [text];
  candidates.push(...fencedBlocks(text));
  const first = text.indexOf("{");
  const last = text.lastIndexOf("}");
  if (first >= 0 && last > first) candidates.push(text.slice(first, last + 1));
  for (const candidate of candidates) {
    try {
      const value: unknown = JSON.parse(candidate);
      if (isObject(value)) return value;
    } catch {
      // try the next shape
    }
  }
  return undefined;
}

const clip = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

function stringList(value: unknown, field: string, errors: string[], { required, max }: { required: boolean; max: number }): string[] {
  if (value === undefined && !required) return [];
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
    errors.push(`"${field}" must be an array of strings`);
    return [];
  }
  return value
    .map((item) => clip(String(item).trim(), MAX_LIST_ITEM))
    .filter((item) => item !== "")
    .slice(0, max);
}

/**
 * The engineer's `files`, leniently: one string, or a list whose items are strings or `{path}` / `{file}`
 * objects (one level). Anything else is an error, as it always was.
 */
function fileList(value: unknown, errors: string[]): string[] {
  const items = Array.isArray(value) ? value : [value];
  const names: string[] = [];
  for (const item of items) {
    const name = typeof item === "string" ? item : isObject(item) ? (typeof item.path === "string" ? item.path : item.file) : undefined;
    if (typeof name !== "string") {
      errors.push('"files" must be an array of strings');
      return [];
    }
    const text = clip(name.trim(), MAX_LIST_ITEM);
    if (text !== "") names.push(text);
  }
  return names.slice(0, 50);
}

const QUOTES = "`'\"";

/** `text` without the quotes and backticks at its ends. Loops, so linear. */
function unquote(text: string): string {
  let start = 0;
  let end = text.length;
  while (start < end && QUOTES.includes(text[start]!)) start++;
  while (end > start && QUOTES.includes(text[end - 1]!)) end--;
  return text.slice(start, end);
}

/** Paths as the plan writes them: no `./`, no backslashes, no quotes or backticks around them. */
export function normalisePath(path: string): string {
  return unquote(path.trim())
    .replace(/\\/g, "/")
    .replace(/^(\.\/)+/, "");
}

/**
 * The engineer's work order. Files outside `allowed` are dropped (and reported); an order that has no
 * valid file left is invalid, because Tirion would have nothing it may touch.
 */
export function parseWorkOrder(content: string, allowed: readonly string[]): Parsed<{ order: WorkOrder; dropped: string[] }> {
  const json = extractJson(content);
  if (!isObject(json)) return { ok: false, error: "the answer is not a JSON object" };
  const errors: string[] = [];
  const approach = typeof json.approach === "string" ? clip(json.approach.trim(), MAX_APPROACH) : "";
  if (approach === "") errors.push('"approach" must be a non-empty string');
  const steps = stringList(json.steps, "steps", errors, { required: true, max: MAX_STEPS });
  if (steps.length === 0 && !errors.some((e) => e.startsWith('"steps"'))) errors.push('"steps" must list at least one step');
  const watchOutFor = stringList(json.watchOutFor, "watchOutFor", errors, { required: false, max: MAX_STEPS });
  const allowedSet = new Set(allowed.map(normalisePath));
  // No `files` at all means "the allowed files": the diff check enforces the scope anyway.
  const listed = json.files === undefined || json.files === null ? [...allowedSet] : fileList(json.files, errors);
  const files: string[] = [];
  const dropped: string[] = [];
  for (const file of listed) {
    const path = normalisePath(file);
    if (allowedSet.has(path)) {
      if (!files.includes(path)) files.push(path);
    } else dropped.push(file);
  }
  if (errors.length === 0 && files.length === 0) {
    errors.push(`"files" has no file from the allowed scope (${[...allowedSet].join(", ")})${dropped.length ? `; not allowed: ${dropped.join(", ")}` : ""}`);
  }
  if (errors.length > 0) return { ok: false, error: errors.join("; ") };
  return { ok: true, value: { order: { approach, steps, files, watchOutFor }, dropped } };
}

/** The scout's way out: `{"decision":"needs_person","reason":...}`. */
export function parseScoutDecision(content: string): Parsed<{ reason: string }> {
  const json = extractJson(content);
  if (!isObject(json)) return { ok: false, error: "the answer is not a JSON object" };
  if (json.decision !== "needs_person") return { ok: false, error: 'the scout must either hand off to the planner or answer {"decision":"needs_person","reason":...}' };
  const reason = typeof json.reason === "string" ? clip(json.reason.trim(), 600) : "";
  if (reason === "") return { ok: false, error: '"reason" must be a non-empty string' };
  return { ok: true, value: { reason } };
}

/** The verifier's verdict. A doubt without a reason is not usable, so it is invalid. */
export function parseReview(content: string): Parsed<Review> {
  const json = extractJson(content);
  if (!isObject(json)) return { ok: false, error: "the answer is not a JSON object" };
  if (json.verdict !== "confirm" && json.verdict !== "doubt") return { ok: false, error: '"verdict" must be "confirm" or "doubt"' };
  const errors: string[] = [];
  // A confirm needs no reasons, so a missing or null list is an empty one; a doubt still needs one below.
  const reasons = stringList(json.reasons === null ? undefined : json.reasons, "reasons", errors, { required: false, max: MAX_STEPS });
  if (errors.length === 0 && json.verdict === "doubt" && reasons.length === 0) errors.push('a "doubt" needs at least one reason');
  if (errors.length > 0) return { ok: false, error: errors.join("; ") };
  return { ok: true, value: { verdict: json.verdict, reasons } };
}
