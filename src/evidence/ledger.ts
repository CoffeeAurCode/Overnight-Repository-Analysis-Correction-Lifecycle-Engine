// The run's evidence log: an append-only, hash-chained JSONL file.
//
// Every line is one event with a UTC timestamp, a sequence number and the SHA-256 of the previous
// line's hash, so editing, deleting, inserting or reordering any line breaks the chain and
// `verifyLedger` reports exactly where. Each line is flushed to disk before `append` returns, so a
// crash loses at most the line being written; a torn last line is quarantined (never silently
// dropped) when the log is reopened. Nothing here makes a log *impossible* to forge for someone
// who rewrites the whole file; that is what the third-party timestamps the log records (SonarQube
// analyses, git commits, GitHub pull requests) are for.

import { createHash } from "node:crypto";
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, writeSync, ftruncateSync } from "node:fs";
import { dirname } from "node:path";
import { hideOrgIds } from "../util/hide.ts";
import { isObject, stableStringify, type JsonValue } from "../util/json.ts";

export const LEDGER_FORMAT = "oracle-evidence-log/v1";
export const GENESIS = "0".repeat(64);

export interface LedgerEntry {
  format: typeof LEDGER_FORMAT;
  seq: number;
  /** Wall-clock time of the event, ISO-8601 UTC with milliseconds. */
  at: string;
  runId: string;
  /** The process that wrote the line; changes after a crash and resume. */
  pid: number;
  type: string;
  data: JsonValue;
  /** Hash of the previous line (GENESIS for the first). */
  prev: string;
  /** SHA-256 over this entry without `hash`, as sorted-key JSON. */
  hash: string;
}

export function hashEntry(entry: Omit<LedgerEntry, "hash">): string {
  return createHash("sha256").update(stableStringify(entry)).digest("hex");
}

/** Replaces secret values (tokens, API keys) anywhere in event data before it is hashed and written. */
export class Redactor {
  private readonly secrets: string[];
  constructor(secrets: readonly (string | undefined)[]) {
    // Ignore short values: replacing "1" or "true" everywhere would corrupt the evidence.
    this.secrets = [...new Set(secrets.filter((s): s is string => typeof s === "string" && s.length >= 8))];
  }
  static fromEnv(names: readonly string[], env: NodeJS.ProcessEnv = process.env): Redactor {
    const keyLike = Object.keys(env).filter((name) => /(_TOKEN|_API_KEY|_SECRET|_PASSWORD)$/i.test(name));
    return new Redactor([...names, ...keyLike].map((name) => env[name]));
  }
  text(value: string): string {
    let out = hideOrgIds(value);
    for (const secret of this.secrets) out = out.split(secret).join("[redacted]");
    return out;
  }
  json(value: JsonValue): JsonValue {
    let text = JSON.stringify(value);
    // Groq's organisation id (`org_...`) is hidden whatever the secrets are.
    if (this.secrets.length === 0 && !text.includes("org_")) return value;
    text = hideOrgIds(text);
    for (const secret of this.secrets) {
      const escaped = JSON.stringify(secret).slice(1, -1);
      text = text.split(escaped).join("[redacted]");
    }
    return JSON.parse(text) as JsonValue;
  }
}

export interface LedgerOptions {
  runId: string;
  redactor?: Redactor;
  /** Called with each written entry (e.g. to print progress). */
  onAppend?: (entry: LedgerEntry) => void;
  /** Clock, for tests. */
  now?: () => Date;
}

export class Ledger {
  readonly path: string;
  private readonly options: LedgerOptions;
  private fd: number;
  private seq = 0;
  private head = GENESIS;

  private constructor(path: string, options: LedgerOptions, fd: number, seq: number, head: string) {
    this.path = path;
    this.options = options;
    this.fd = fd;
    this.seq = seq;
    this.head = head;
  }

  /**
   * Opens (or creates) the log. An existing log is verified first: a broken chain throws, because
   * appending to a tampered log would launder it. A torn last line is moved to a side file and the
   * quarantine is itself recorded as an event.
   */
  static open(path: string, options: LedgerOptions): Ledger {
    mkdirSync(dirname(path), { recursive: true });
    let seq = 0;
    let head = GENESIS;
    let torn: { bytes: number; sha256: string; savedTo: string } | undefined;
    if (existsSync(path)) {
      const raw = readFileSync(path);
      const text = raw.toString("utf8");
      const lastNewline = text.lastIndexOf("\n");
      const tail = text.slice(lastNewline + 1);
      if (tail.length > 0) {
        const savedTo = `${path}.torn-${Date.now()}`;
        const tornBytes = Buffer.from(tail, "utf8");
        writeFileAtomic(savedTo, tornBytes);
        torn = { bytes: tornBytes.length, sha256: createHash("sha256").update(tornBytes).digest("hex"), savedTo };
        const fdTrim = openSync(path, "r+");
        ftruncateSync(fdTrim, Buffer.byteLength(text.slice(0, lastNewline + 1), "utf8"));
        fsyncSync(fdTrim);
        closeSync(fdTrim);
      }
      const report = verifyLedgerText(text.slice(0, lastNewline + 1));
      if (!report.ok) {
        throw new Error(`Evidence log ${path} fails verification, refusing to append: ${report.errors.slice(0, 3).join("; ")}`);
      }
      if (report.entries > 0 && report.runId !== options.runId) {
        throw new Error(`Evidence log ${path} belongs to run ${report.runId}, not ${options.runId}`);
      }
      seq = report.entries;
      head = report.headHash;
    }
    const fd = openSync(path, "a");
    const ledger = new Ledger(path, options, fd, seq, head);
    if (torn) ledger.append("log.torn_tail_quarantined", { ...torn, note: "an incomplete last line from an interrupted write was moved aside, unchanged" });
    return ledger;
  }

  get headHash(): string {
    return this.head;
  }
  get count(): number {
    return this.seq;
  }

  append(type: string, data: JsonValue = null): LedgerEntry {
    const now = (this.options.now ?? (() => new Date()))();
    const body: Omit<LedgerEntry, "hash"> = {
      format: LEDGER_FORMAT,
      seq: this.seq + 1,
      at: now.toISOString(),
      runId: this.options.runId,
      pid: process.pid,
      type,
      data: this.options.redactor ? this.options.redactor.json(data) : data,
      prev: this.head
    };
    const entry: LedgerEntry = { ...body, hash: hashEntry(body) };
    writeSync(this.fd, `${stableStringify(entry)}\n`);
    fsyncSync(this.fd);
    this.seq = entry.seq;
    this.head = entry.hash;
    this.options.onAppend?.(entry);
    return entry;
  }

  close(): void {
    if (this.fd >= 0) {
      closeSync(this.fd);
      this.fd = -1;
    }
  }
}

export interface LedgerVerification {
  ok: boolean;
  entries: number;
  runId?: string;
  headHash: string;
  firstAt?: string;
  lastAt?: string;
  /** Wall-clock span from the first to the last event, in seconds. */
  spanSeconds: number;
  /** The longest gap between two consecutive events, and where it was. */
  longestGap?: { seconds: number; afterSeq: number; from: string; to: string };
  /** Each process that wrote to the log (more than one means the run was resumed). */
  writers: number[];
  errors: string[];
}

// Anyone can write or change a log, and what `verify-log` reads from it goes to a terminal. So only
// values in the form O.R.A.C.L.E itself writes are passed on, and no error repeats text from the file.
const RUN_ID = /^\d{8}-\d{6}Z-[0-9a-z]{1,4}$/; // see newRunId
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/; // toISOString
const SHA256 = /^[0-9a-f]{64}$/;
const hasForm = (value: unknown, form: RegExp): value is string => typeof value === "string" && form.test(value);

export function verifyLedger(path: string): LedgerVerification {
  return verifyLedgerText(readFileSync(path, "utf8"));
}

export function verifyLedgerText(text: string): LedgerVerification {
  const errors: string[] = [];
  const lines = text.split("\n");
  if (lines.at(-1) === "") lines.pop();
  let prev = GENESIS;
  let runId: string | undefined;
  let firstAt: string | undefined;
  let lastAt: string | undefined;
  let lastTime: number | undefined;
  let longestGap: LedgerVerification["longestGap"];
  const writers: number[] = [];
  lines.forEach((line, index) => {
    const lineNo = index + 1;
    let entry: LedgerEntry;
    try {
      entry = JSON.parse(line) as LedgerEntry;
    } catch {
      errors.push(`line ${lineNo}: not valid JSON`);
      return;
    }
    if (!isObject(entry)) {
      errors.push(`event ${lineNo}: not a log entry`);
      return;
    }
    const { hash, ...body } = entry;
    if (entry.format !== LEDGER_FORMAT) errors.push(`line ${lineNo}: unknown format`);
    if (entry.seq !== lineNo) errors.push(`line ${lineNo}: the sequence number is not ${lineNo}`);
    if (entry.prev !== prev) errors.push(`line ${lineNo}: previous-hash link broken`);
    if (hashEntry(body) !== hash) errors.push(`line ${lineNo}: content does not match its hash`);
    if (!hasForm(entry.runId, RUN_ID)) errors.push(`event ${lineNo}: the run id is not valid`);
    else if (runId === undefined) runId = entry.runId;
    else if (entry.runId !== runId) errors.push(`line ${lineNo}: run id changed`);
    const time = hasForm(entry.at, ISO_TIME) ? Date.parse(entry.at) : Number.NaN;
    if (Number.isNaN(time)) errors.push(`event ${lineNo}: the time is not valid`);
    else {
      if (lastTime !== undefined) {
        if (time < lastTime) errors.push(`line ${lineNo}: timestamp goes backwards`);
        const gap = (time - lastTime) / 1000;
        if (!longestGap || gap > longestGap.seconds) longestGap = { seconds: gap, afterSeq: lineNo - 1, from: lastAt!, to: entry.at };
      }
      firstAt ??= entry.at;
      lastAt = entry.at;
      lastTime = time;
    }
    if (!writers.includes(entry.pid)) writers.push(entry.pid);
    if (hasForm(hash, SHA256)) prev = hash;
    else errors.push(`event ${lineNo}: the hash is not valid`);
  });
  const spanSeconds = firstAt && lastAt ? (Date.parse(lastAt) - Date.parse(firstAt)) / 1000 : 0;
  return {
    ok: errors.length === 0,
    entries: lines.length,
    ...(runId !== undefined ? { runId } : {}),
    headHash: prev,
    ...(firstAt !== undefined ? { firstAt } : {}),
    ...(lastAt !== undefined ? { lastAt } : {}),
    spanSeconds,
    ...(longestGap ? { longestGap } : {}),
    writers,
    errors
  };
}

function writeFileAtomic(path: string, bytes: Buffer): void {
  const temp = `${path}.tmp`;
  const fd = openSync(temp, "w");
  writeSync(fd, bytes);
  fsyncSync(fd);
  closeSync(fd);
  renameSync(temp, path);
}
