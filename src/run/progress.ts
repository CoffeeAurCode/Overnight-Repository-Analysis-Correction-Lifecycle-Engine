// How far a step had got when the run paused or died. It is written into the evidence log and shown
// when the run comes back, so nobody has to guess what "in the middle of fix 4" meant.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { LedgerEntry } from "../evidence/ledger.ts";

export interface AgentProgress {
  reads: number;
  edits: number;
  /** Files it had changed, in order. */
  files: string[];
  /** It stopped in the middle of an edit, which may not have reached the file. */
  midEdit?: boolean;
}

/** What was going on at the moment of a pause. */
export interface During {
  step: string;
  runningForSeconds: number;
  epoch?: string;
  issue?: string;
  attempt?: number;
  file?: string;
  /** Tests: how much of the suite had run, and in which round. */
  percent?: number;
  round?: number;
  agent?: AgentProgress;
}

export interface PauseRecord {
  kind: "pause" | "crash";
  pausedAt: string;
  resumedAt?: string;
  during?: During;
}

export interface ActiveStep {
  scope: string;
  step: string;
  /** ISO time it started. */
  since: string;
  epoch?: string;
  issue?: string;
  attempt?: number;
}

const read = (path: string) => (existsSync(path) ? readFileSync(path, "utf8") : "");

/** The tools of the repair agent that change a file. */
export const EDIT_TOOLS: ReadonlySet<string> = new Set(["apply_patch", "write_file"]);

/**
 * What the repair agent had done, from its event stream. Only calls that came back successfully
 * count: an edit that was just starting when the run stopped may never have reached the file.
 */
export function agentProgress(eventsFile: string): AgentProgress {
  const out: AgentProgress = { reads: 0, edits: 0, files: [] };
  const open = new Map<string, { name: string; files: string[] }>();
  for (const line of read(eventsFile).split("\n")) {
    if (!line.includes('"tool_call_')) continue;
    try {
      const { type, data } = JSON.parse(line) as { type: string; data: { call_id: string; name?: string; status?: string; arguments?: { operations?: { path?: string }[]; path?: string } } };
      // apply_patch names its files in `operations`, write_file in `path`.
      if (type === "tool_call_started") open.set(data.call_id, { name: data.name ?? "", files: data.name === "write_file" ? (data.arguments?.path ? [data.arguments.path] : []) : (data.arguments?.operations ?? []).flatMap((o) => (o.path ? [o.path] : [])) });
      if (type !== "tool_call_completed") continue;
      const call = open.get(data.call_id);
      open.delete(data.call_id);
      if (!call || data.status !== "Success") continue;
      if (call.name === "read_slice") out.reads += 1;
      if (!EDIT_TOOLS.has(call.name)) continue;
      out.edits += 1;
      for (const file of call.files) if (!out.files.includes(file)) out.files.push(file);
    } catch {
      // a line cut off mid-write
    }
  }
  if ([...open.values()].some((c) => EDIT_TOOLS.has(c.name))) out.midEdit = true;
  return out;
}

export function progressOf(runDir: string, active: ActiveStep, now: Date, fileOf: (issue: string) => string | undefined): During {
  const during: During = { step: active.step, runningForSeconds: Math.max(0, Math.round((now.getTime() - Date.parse(active.since)) / 1000)) };
  if (active.epoch) during.epoch = active.epoch;
  if (active.issue) {
    during.issue = active.issue;
    if (active.attempt) during.attempt = active.attempt;
    const file = fileOf(active.issue);
    if (file) during.file = file;
  }
  const dir = active.issue ? join(runDir, "attempts", active.issue, `a${active.attempt ?? 1}`) : join(runDir, "baselines", active.epoch ?? "");
  const percentIn = (text: string) => Number([...text.matchAll(/\[\s*(\d{1,3})%\]/g)].at(-1)?.[1] ?? Number.NaN);
  if (active.step === "tests" || active.step === "baseline-tests") {
    let round = 1;
    if (active.step === "baseline-tests") while (existsSync(join(dir, `baseline-${round + 1}-tests.log`))) round += 1;
    const percent = percentIn(read(join(dir, active.step === "tests" ? "repair-tests.log" : `baseline${round > 1 ? `-${round}` : ""}-tests.log`)));
    if (!Number.isNaN(percent)) during.percent = percent;
    if (active.step === "baseline-tests") during.round = round;
  }
  if (active.step === "repair") during.agent = agentProgress(join(dir, "tirion-events.jsonl"));
  return during;
}

/** The step that was running when an evidence log ends, for a run that died without saying so. */
export function lastActiveStep(entries: readonly LedgerEntry[]): ActiveStep | undefined {
  let active: ActiveStep | undefined;
  for (const e of entries) {
    const d = (e.data ?? {}) as Record<string, unknown>;
    if (e.type === "step.started") active = { scope: String(d.scope), step: String(d.step), since: e.at, ...(d.epoch ? { epoch: String(d.epoch) } : {}), ...(d.issue ? { issue: String(d.issue), attempt: Number(d.attempt) } : {}) };
    else if (e.type === "step.finished" || e.type === "run.resumed") active = undefined;
  }
  return active;
}

/** Time the run spent paused or dead, which does not count as working time. */
export const pausedSeconds = (pauses: readonly PauseRecord[] = []) => pauses.reduce((n, p) => n + (p.resumedAt ? Math.max(0, (Date.parse(p.resumedAt) - Date.parse(p.pausedAt)) / 1000) : 0), 0);

const DOING: Record<string, string> = {
  clone: "getting the latest code",
  "baseline-tests": "running your tests before touching anything",
  "baseline-scan": "waiting for the SonarQube scan",
  "verify-baseline": "taking the “before” scan",
  triage: "the agent team was working out a plan for the fix",
  repair: "Tirion was writing the fix",
  tests: "running your tests on the fix",
  verify: "SonarQube was checking the fix",
  review: "the agent team was reviewing the fix",
  wait: "on a break between fixes"
};

/** One plain sentence: "bolna/ssl.py: Tirion was writing the fix (read 2 files, made 1 edit)". */
export function duringText(d: During | undefined): string {
  if (!d) return "between two steps";
  const parts: string[] = [];
  if (d.round && d.percent !== undefined) parts.push(`round ${d.round}, ${d.percent}%`);
  else if (d.percent !== undefined) parts.push(`${d.percent}%`);
  if (d.agent) parts.push(`read ${d.agent.reads} file${d.agent.reads === 1 ? "" : "s"}, made ${d.agent.edits} edit${d.agent.edits === 1 ? "" : "s"}${d.agent.midEdit ? ", was in the middle of another edit" : ""}`);
  return `${d.file ? `${d.file}: ` : ""}${DOING[d.step] ?? d.step}${parts.length ? ` (${parts.join("; ")})` : ""}`;
}
