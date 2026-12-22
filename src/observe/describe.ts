// One readable line per evidence-log event, for the console, `oracle watch` and the live page.
// Returns undefined for events that are not worth a line of their own.

import type { LedgerEntry } from "../evidence/ledger.ts";

type Data = Record<string, unknown>;
const s = (v: unknown) => (v === undefined || v === null ? "" : String(v));
const ms = (v: unknown) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return "";
  return n >= 60_000 ? `${(n / 60_000).toFixed(1)} min` : `${(n / 1000).toFixed(1)} s`;
};

/** Steps that can take minutes: their start gets a console line so a long silence is explained. */
const SLOW_STEPS = new Set(["clone", "baseline", "baseline-tests", "baseline-scan", "issues", "repair", "tests", "branch-scan", "push", "pr", "pr-scan", "pr-finalize"]);

export function describeEvent(entry: Pick<LedgerEntry, "type" | "data">, options: { heartbeats?: boolean } = {}): string | undefined {
  const d = (entry.data ?? {}) as Data;
  switch (entry.type) {
    case "run.started":
      return `run started, works until ${s(d.deadline)}`;
    case "run.resumed":
      return `run resumed, works until ${s(d.deadline)}`;
    case "preflight": {
      const checks = Array.isArray(entry.data) ? (entry.data as { ok: boolean; fatal: boolean }[]) : [];
      const failed = checks.filter((c) => !c.ok && c.fatal).length;
      return `preflight: ${checks.length - failed}/${checks.length} checks passed${failed ? `, ${failed} fatal` : ""}`;
    }
    case "step.started":
      return SLOW_STEPS.has(s(d.step)) ? `  ▸ ${s(d.step)}…` : undefined;
    case "step.finished":
      if (d.skipped) return undefined;
      return `  ${d.ok ? "✓" : "✗"} ${s(d.step)} (${ms(d.durationMs)})${d.error ? `: ${s(d.error)}` : ""}`;
    case "baseline.pinned":
      return `baseline ${s(d.sha).slice(0, 12)} pinned: ${s(d.openIssues)} open issues, gate ${s(d.gate)}, analysis ${s(d.sonarAnalysisId)}`;
    case "queue.ranked":
      return `queue: ${Array.isArray(d.queued) ? d.queued.length : 0} issues to repair, ${s(d.deferred)} deferred, from ${s(d.candidates)} candidates`;
    case "loop.started":
      return `repair loop started (pacing ${s(d.pacingSeconds)} s between repairs)`;
    case "attempt.started":
      return `▶ ${s(d.issue)} attempt ${s(d.attempt)} on ${s(d.tier)} (${s(d.model)}): ${s(d.rule)} in ${s(d.file)}`;
    case "tirion.started":
      return `  Tirion repairing with ${s(d.provider)}/${s(d.model)}`;
    case "attempt.finished":
      return `■ ${s(d.issue)} attempt ${s(d.attempt)}: ${s(d.verdict).toUpperCase()}${Array.isArray(d.reasons) && d.reasons.length ? `: ${d.reasons.join("; ")}` : ""}`;
    case "attempt.error":
      return `■ ${s(d.issue)} attempt ${s(d.attempt)}: ERROR: ${s(d.reason)}`;
    case "attempt.interrupted":
      return `■ ${s(d.issue)} attempt ${s(d.attempt)}: interrupted: ${s(d.reason)}`;
    case "attempt.resumed":
      return `▶ ${s(d.issue)} attempt ${s(d.attempt)} resumed (${s(d.recovery)})`;
    case "provider.status":
      return `⚠ ${s(d.note)}`;
    case "wait.started":
      return `… waiting until ${s(d.until)}: ${s(d.reason)}`;
    case "wait.ended":
      return undefined;
    case "heartbeat":
      return options.heartbeats ? `  ♥ ${s(d.activity)}${d.runningForSeconds !== undefined ? ` (${s(d.runningForSeconds)} s)` : d.until ? ` until ${s(d.until)}` : ""}` : undefined;
    case "run.stop_requested":
      return `stop requested (${s(d.by)}): finishing the current step`;
    case "run.recovery": {
      const done = Array.isArray(d.alreadyDone) ? d.alreadyDone : [];
      const again = Array.isArray(d.startingAgain) ? d.startingAgain : [];
      return `recovered ${s(d.epoch)}: ${done.length} steps already done, not repeated (${done.join(", ")})${again.length ? `; starting again: ${again.join(", ")}` : ""}`;
    }
    case "run.orphans_ended":
      return `ended ${s(d.count)} leftover process(es) of the interrupted run`;
    case "run.killed":
      return `stopped at once (${s(d.signal)}): \`oracle resume\` continues from here`;
    case "run.error":
      return `ERROR: ${s(d.message)}`;
    case "run.finished":
      return `run finished: ${s(d.stopReason)}`;
    case "log.torn_tail_quarantined":
      return `log: an incomplete last line from a crash was set aside (${s(d.bytes)} bytes)`;
    case "setup.step":
    case "attempt.step":
      return d.status === "failed" ? `  ✗ ${s(d.step)} failed: ${s(d.error)}` : undefined;
    default:
      return undefined;
  }
}

/** "HH:MM:SS" in UTC for a line prefix. */
export const clockOf = (iso: string) => iso.slice(11, 19);
