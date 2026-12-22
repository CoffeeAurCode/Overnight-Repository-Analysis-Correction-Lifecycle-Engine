// Live observability for a running night. The observer sees every evidence-log event as it is
// written and keeps:
//   runs/<id>/status.json  what the run is doing right now (phase, current issue/attempt/step,
//                          waits, counts, model tiers, metrics, recent events)
// plus one timestamped console line per meaningful event. `oracle status` and `oracle watch`
// read these from another terminal. Nothing here influences the run: an observer failure is
// swallowed so it can never stop a repair.

import { renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { LedgerEntry } from "../evidence/ledger.ts";
import type { RunState } from "../run/state.ts";
import { clockOf, describeEvent } from "./describe.ts";
import { computeMetrics, type RunMetrics } from "./metrics.ts";

export type Phase = "starting" | "discovering" | "repairing" | "waiting" | "stopping" | "paused" | "stopped" | "finished";

export interface LiveStatus {
  format: "oracle-live-status/v1";
  runId: string;
  pid: number;
  phase: Phase;
  startedAt?: string;
  deadline?: string;
  updatedAt: string;
  current?: { issue: string; attempt: number; tier?: string; model?: string; since: string; step?: string; stepSince?: string };
  waiting?: { until: string; reason: string };
  counts: Record<string, number>;
  deferred: number;
  providers: { name: string; status: string; requestsUsed: number }[];
  lastEvent?: { seq: number; type: string; at: string };
  heartbeatSeconds: number;
  metrics: RunMetrics;
  recent: string[];
  stopReason?: string;
}

export interface ObserverOptions {
  runDir: string;
  runId: string;
  heartbeatSeconds: number;
  getState: () => RunState | undefined;
  /** Where console lines go (default: stdout). Pass null for silence. */
  console?: ((line: string) => void) | null;
  /** Echo heartbeats to the console too. */
  verboseConsole?: boolean;
}

export class RunObserver {
  private readonly options: ObserverOptions;
  private readonly events: Pick<LedgerEntry, "type" | "data" | "at">[] = [];
  private readonly recent: string[] = [];
  private status: LiveStatus;

  constructor(options: ObserverOptions) {
    this.options = options;
    this.status = {
      format: "oracle-live-status/v1",
      runId: options.runId,
      pid: process.pid,
      phase: "starting",
      updatedAt: new Date().toISOString(),
      counts: {},
      deferred: 0,
      providers: [],
      heartbeatSeconds: options.heartbeatSeconds,
      metrics: computeMetrics([]),
      recent: []
    };
  }

  /** Seeds the observer with events written before this process started (on resume). */
  replay(entries: readonly LedgerEntry[]): void {
    for (const entry of entries) this.apply(entry, false);
  }

  /** Called for every new event. Never throws. */
  onEvent = (entry: LedgerEntry): void => {
    try {
      this.apply(entry, true);
      this.write();
    } catch {
      // Observability must never break the run.
    }
  };

  get snapshot(): LiveStatus {
    return this.status;
  }

  private apply(entry: LedgerEntry, live: boolean): void {
    const d = (entry.data ?? {}) as Record<string, unknown>;
    const st = this.status;
    this.events.push({ type: entry.type, data: entry.data, at: entry.at });
    st.lastEvent = { seq: entry.seq, type: entry.type, at: entry.at };
    st.updatedAt = entry.at;
    switch (entry.type) {
      case "run.started":
      case "run.resumed":
        st.phase = "starting";
        st.deadline = String(d.deadline ?? "");
        st.startedAt ??= entry.at;
        delete st.stopReason;
        delete st.current;
        delete st.waiting;
        break;
      case "step.started":
        if (d.scope === "setup") st.phase = st.phase === "stopping" ? "stopping" : "discovering";
        else if (st.current) {
          st.current.step = String(d.step);
          st.current.stepSince = entry.at;
        }
        break;
      case "step.finished":
        if (st.current && st.current.step === d.step) {
          delete st.current.step;
          delete st.current.stepSince;
        }
        break;
      case "loop.started":
        if (st.phase !== "stopping") st.phase = "repairing";
        break;
      case "attempt.started":
      case "attempt.resumed":
        st.current = { issue: String(d.issue), attempt: Number(d.attempt), since: entry.at, ...(d.tier ? { tier: String(d.tier) } : {}), ...(d.model ? { model: String(d.model) } : {}) };
        break;
      case "attempt.finished":
      case "attempt.error":
      case "attempt.interrupted":
        delete st.current;
        break;
      case "wait.started":
        st.waiting = { until: String(d.until), reason: String(d.reason) };
        if (st.phase !== "stopping") st.phase = "waiting";
        break;
      case "wait.ended":
        delete st.waiting;
        if (st.phase === "waiting") st.phase = "repairing";
        break;
      case "run.stop_requested":
        st.phase = "stopping";
        break;
      case "run.paused":
        st.phase = "paused";
        st.stopReason = "`oracle resume` goes on from here";
        break;
      case "run.killed":
        st.phase = "stopped";
        st.stopReason = "stopped before the end; `oracle resume` continues it";
        delete st.current;
        delete st.waiting;
        break;
      case "run.finished":
        st.phase = "finished";
        st.stopReason = String(d.stopReason ?? "");
        delete st.current;
        delete st.waiting;
        break;
    }
    const line = describeEvent(entry, { heartbeats: false });
    if (line) {
      const stamped = `${clockOf(entry.at)}  ${line}`;
      this.recent.push(stamped);
      if (this.recent.length > 25) this.recent.shift();
      if (live && this.options.console !== null) (this.options.console ?? ((l: string) => console.log(l)))(stamped);
    } else if (live && this.options.verboseConsole && entry.type === "heartbeat") {
      const hb = describeEvent(entry, { heartbeats: true });
      if (hb && this.options.console !== null) (this.options.console ?? ((l: string) => console.log(l)))(`${clockOf(entry.at)}  ${hb}`);
    }
  }

  private write(): void {
    const st = this.status;
    const state = this.options.getState();
    if (state) {
      st.counts = {};
      for (const item of Object.values(state.issues)) st.counts[item.status] = (st.counts[item.status] ?? 0) + 1;
      st.deferred = state.deferred.length;
      st.providers = state.providers.tiers.map((t) => ({
        name: t.name,
        requestsUsed: t.requestsUsed,
        status: t.disabled ? `disabled: ${t.disabled}` : t.restingUntil && Date.parse(t.restingUntil) > Date.parse(st.updatedAt) ? `resting until ${t.restingUntil}` : "available"
      }));
      st.startedAt = state.startedAt;
      st.deadline = state.deadline;
    }
    st.metrics = computeMetrics(this.events);
    st.recent = [...this.recent];
    atomicWrite(join(this.options.runDir, "status.json"), JSON.stringify(st, null, 2));
  }
}

function atomicWrite(path: string, text: string): void {
  const temp = `${path}.tmp`;
  writeFileSync(temp, text, "utf8");
  renameSync(temp, path);
}

/** How stale the status is, for `oracle status`: a run that stopped writing is flagged. */
export function liveness(status: LiveStatus, now: Date = new Date()): { ageSeconds: number; stalled: boolean; processAlive: boolean | undefined } {
  const ageSeconds = status.lastEvent ? (now.getTime() - Date.parse(status.lastEvent.at)) / 1000 : Infinity;
  let processAlive: boolean | undefined;
  try {
    process.kill(status.pid, 0);
    processAlive = true;
  } catch (error) {
    processAlive = (error as NodeJS.ErrnoException).code === "EPERM" ? true : false;
  }
  const stalled = status.phase !== "finished" && status.phase !== "stopped" && status.phase !== "paused" && (ageSeconds > status.heartbeatSeconds * 2 + 60 || processAlive === false);
  return { ageSeconds, stalled, processAlive };
}

export function renderStatusText(status: LiveStatus, now: Date = new Date()): string {
  const live = liveness(status, now);
  const L: string[] = [];
  const mins = (iso?: string) => (iso ? `${Math.round((now.getTime() - Date.parse(iso)) / 60_000)} min` : "?");
  L.push(`O.R.A.C.L.E run ${status.runId}: ${status.phase.toUpperCase()}${status.stopReason ? ` (${status.stopReason})` : ""}`);
  L.push(`started ${status.startedAt ?? "?"} (${mins(status.startedAt)} ago) · works until ${status.deadline ?? "?"}`);
  L.push(`last event #${status.lastEvent?.seq ?? "?"} ${status.lastEvent?.type ?? ""} ${Math.round(live.ageSeconds)} s ago · process ${status.pid} ${live.processAlive === false ? "NOT RUNNING" : "running"}`);
  if (live.stalled) L.push("⚠ STALLED: no event for longer than two heartbeats, or the process is gone. `oracle resume <run folder>` continues it.");
  if (status.current) L.push(`now: ${status.current.issue} attempt ${status.current.attempt} on ${status.current.tier ?? "?"} for ${mins(status.current.since)}${status.current.step ? ` · step ${status.current.step} for ${mins(status.current.stepSince)}` : ""}`);
  if (status.waiting) L.push(`waiting until ${status.waiting.until}: ${status.waiting.reason}`);
  const c = status.counts;
  L.push(`issues: ${c.verified ?? 0} verified · ${c.rejected ?? 0} rejected · ${c.escalated ?? 0} need review · ${(c.queued ?? 0) + (c.in_progress ?? 0)} to go · ${c.not_reached ?? 0} not reached · ${status.deferred} deferred`);
  for (const p of status.providers) L.push(`tier ${p.name}: ${p.status} · ${p.requestsUsed} model requests`);
  const m = status.metrics;
  L.push(`metrics: ${m.attempts} attempts · ${m.tiers.reduce((n, t) => n + t.modelRequests, 0)} model requests · waited ${Math.round(m.waitedMs / 60_000)} min · ${m.events} events`);
  if (status.recent.length) L.push("recent:", ...status.recent.slice(-10).map((r) => `  ${r}`));
  return L.join("\n");
}
