// One readable line per evidence-log event, for the console, `oracle watch` and the live page.
// Returns undefined for events that are not worth a line of their own.

import { agentName } from "../agents/names.ts";
import type { LedgerEntry } from "../evidence/ledger.ts";
import { duringText, type During } from "../run/progress.ts";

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
      return `run resumed${d.pausedAt ? ` after ${ms(Number(d.pausedForSeconds) * 1000)} ${d.how === "pause" ? "paused" : "stopped by a crash"} (since ${s(d.pausedAt)}), was: ${duringText(d.during as During | undefined)}` : ""}; works until ${s(d.deadline)}`;
    case "run.pause_requested":
      return `pause requested (${s(d.by)}): ${d.finishingFirst ? `finishing "${s(d.finishingFirst)}" first` : "saving the last result first"}`;
    case "run.paused":
      return `PAUSED (${s(d.by)}): ${duringText(d.during as During | undefined)}${d.during ? `, ${ms((d.during as During).runningForSeconds * 1000)} into it` : ""}; \`oracle resume\` goes on from here`;
    case "tests.round_kept":
      return `  = test round ${s(d.round)} kept from before (${s(d.total)} tests)`;
    case "tirion.resumed": {
      const b = (d.before ?? {}) as { reads?: number; edits?: number; files?: string[] };
      return `  Tirion continues its session with ${s(d.provider)}/${s(d.model)}: before the break it read ${s(b.reads)} files and made ${s(b.edits)} edits${b.files?.length ? ` (${b.files.join(", ")})` : ""}`;
    }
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
    // The agent team, one line per thing that happened. Old logs have only turns and handoffs, or none.
    case "agent.started":
      return `  ${agentName(s(d.agent))} starts on ${s(d.model)}`;
    case "agent.fallback":
      return `  ⚠ ${agentName(s(d.agent))}: ${s(d.model)} failed (${s(d.reason)}); ${d.next ? `asking ${s(d.next)}` : "no other model to ask"}`;
    case "agent.turn": {
      const failed = Number(d.failedRequests) || 0;
      const answered = failed < (Number(d.requests) || 0);
      return `  ${agentName(s(d.agent))} ${answered ? "answered" : "got no answer"} on ${s(d.model)} (${s(d.requests)} request${Number(d.requests) === 1 ? "" : "s"}${failed ? `, ${failed} failed` : ""}, ${s(d.totalTokens)} tokens, ${ms(d.durationMs)})`;
    }
    case "agent.handoff":
      return `  ${agentName(s(d.from))} hands over to ${agentName(s(d.to))}${d.reason ? `: ${s(d.reason)}` : ""}`;
    case "agent.answer": {
      const reasons = Array.isArray(d.reasons) ? d.reasons.map(String).filter(Boolean).join("; ") : "";
      switch (d.kind) {
        case "work_order":
          return `  Work order: ${s(d.approach)}`;
        case "rework":
          return `  The Verifier asks for a new work order: ${s(d.approach)}`;
        case "needs_person":
          return `  The ${agentName(s(d.agent))} says a person should look at this: ${s(d.reason)}`;
        case "confirm":
          return `  The Verifier has nothing to object to${reasons ? `: ${reasons}` : ""}`;
        case "doubt":
          return `  The Verifier doubts the fix${reasons ? `: ${reasons}` : ""}`;
        default:
          return undefined;
      }
    }
    case "agent.unavailable":
      return `  ⚠ The agent team could not answer: ${s(d.reason)}`;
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
