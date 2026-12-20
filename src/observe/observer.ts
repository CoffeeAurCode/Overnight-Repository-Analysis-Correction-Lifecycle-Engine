// Live observability for a running night. The observer sees every evidence-log event as it is
// written and keeps:
//   runs/<id>/status.json  what the run is doing right now (phase, current issue/attempt/step,
//                          waits, counts, model tiers, metrics, recent events)
//   runs/<id>/live.html    the same as a page that refreshes itself every 15 seconds
// plus one timestamped console line per meaningful event. `oracle status` and `oracle watch`
// read these from another terminal. Nothing here influences the run: an observer failure is
// swallowed so it can never stop a repair.

import { renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { LedgerEntry } from "../evidence/ledger.ts";
import type { RunState } from "../run/state.ts";
import { clockOf, describeEvent } from "./describe.ts";
import { computeMetrics, type RunMetrics } from "./metrics.ts";

export type Phase = "starting" | "discovering" | "repairing" | "waiting" | "stopping" | "finished";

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
    atomicWrite(join(this.options.runDir, "live.html"), renderLivePage(st));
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
  const stalled = status.phase !== "finished" && (ageSeconds > status.heartbeatSeconds * 2 + 60 || processAlive === false);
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

const esc = (v: unknown) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function renderLivePage(status: LiveStatus): string {
  const c = status.counts;
  const finished = status.phase === "finished";
  const tiers = status.providers.map((p) => `<tr><td>${esc(p.name)}</td><td>${esc(p.status)}</td><td>${p.requestsUsed}</td></tr>`).join("");
  const steps = status.metrics.steps.slice(0, 12).map((s) => `<tr><td>${esc(s.step)}</td><td>${s.count}</td><td>${(s.totalMs / 60_000).toFixed(1)} min</td><td>${(s.maxMs / 1000).toFixed(0)} s</td><td>${s.failures}</td></tr>`).join("");
  const stat = (n: number | undefined, label: string) => `<div class="stat"><span>${n ?? 0}</span>${esc(label)}</div>`;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">${finished ? "" : '<meta http-equiv="refresh" content="15">'}
<meta name="viewport" content="width=device-width, initial-scale=1"><title>O.R.A.C.L.E live: ${esc(status.phase)}</title>
<style>
:root{--fg:#1c1e21;--muted:#5f6368;--line:#e3e5e8;--bg:#fbfbfc;--accent:#5319e7}
@media (prefers-color-scheme:dark){:root{--fg:#e8eaed;--muted:#9aa0a6;--line:#3c4043;--bg:#17181a;--accent:#b39dff}}
body{margin:0;font:15px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--fg);background:var(--bg)}main{max-width:960px;margin:0 auto;padding:32px 20px}
h1{font-size:22px;margin:0}.phase{display:inline-block;margin-left:8px;padding:2px 10px;border-radius:999px;background:var(--accent);color:var(--bg);font-size:13px;vertical-align:middle;text-transform:uppercase;letter-spacing:.04em}
.meta{color:var(--muted)}h2{font-size:16px;margin:28px 0 8px}.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px}
.stat{border:1px solid var(--line);border-radius:10px;padding:10px 12px;color:var(--muted)}.stat span{display:block;font-size:24px;font-weight:650;color:var(--fg);font-variant-numeric:tabular-nums}
.now{border:1px solid var(--line);border-left:4px solid var(--accent);border-radius:8px;padding:12px 14px}table{border-collapse:collapse;width:100%}th,td{text-align:left;border-bottom:1px solid var(--line);padding:5px 8px}th{color:var(--muted);font-weight:600}
pre{font:12.5px/1.5 ui-monospace,SFMono-Regular,Consolas,monospace;background:color-mix(in srgb,var(--line) 40%,transparent);padding:12px;border-radius:8px;overflow:auto;white-space:pre-wrap}
</style></head><body><main>
<h1>O.R.A.C.L.E <span class="phase">${esc(status.phase)}</span></h1>
<p class="meta">run ${esc(status.runId)} · started ${esc(status.startedAt)} · works until ${esc(status.deadline)} · last event ${esc(status.lastEvent?.type)} at ${esc(status.lastEvent?.at)}${finished ? ` · ${esc(status.stopReason)}` : " · this page refreshes every 15 s"}</p>
<div class="now">${status.current ? `Repairing <strong>${esc(status.current.issue)}</strong>, attempt ${status.current.attempt} on ${esc(status.current.tier)} (${esc(status.current.model)}) since ${esc(status.current.since)}${status.current.step ? `<br>Step <strong>${esc(status.current.step)}</strong> since ${esc(status.current.stepSince)}` : ""}` : status.waiting ? `Waiting until <strong>${esc(status.waiting.until)}</strong>: ${esc(status.waiting.reason)}` : finished ? "The run has finished: see report.html." : "Between steps."}</div>
<h2>Issues</h2><div class="stats">${stat(c.verified, "verified")}${stat(c.rejected, "rejected")}${stat(c.escalated, "need review")}${stat((c.queued ?? 0) + (c.in_progress ?? 0), "to go")}${stat(c.not_reached, "not reached")}${stat(status.deferred, "deferred")}</div>
<h2>Model tiers</h2><table><thead><tr><th>Tier</th><th>Status</th><th>Model requests</th></tr></thead><tbody>${tiers}</tbody></table>
<h2>Where the time went</h2><table><thead><tr><th>Step</th><th>Runs</th><th>Total</th><th>Longest</th><th>Failed</th></tr></thead><tbody>${steps}</tbody></table>
<p class="meta">Waited ${(status.metrics.waitedMs / 60_000).toFixed(0)} min across ${status.metrics.waits} waits · ${status.metrics.attempts} attempts · ${status.metrics.events} events in the evidence log</p>
<h2>Recent events (UTC)</h2><pre>${esc(status.recent.slice(-15).join("\n"))}</pre>
</main></body></html>`;
}
