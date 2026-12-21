// Run metrics, computed from the evidence log alone, so anyone holding the log can recompute them.

import type { LedgerEntry } from "../evidence/ledger.ts";

export interface StepStat {
  step: string;
  count: number;
  totalMs: number;
  maxMs: number;
  failures: number;
}

export interface TierStat {
  tier: string;
  runs: number;
  modelRequests: number;
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  limitHits: number;
}

export interface RunMetrics {
  events: number;
  steps: StepStat[];
  tiers: TierStat[];
  waitedMs: number;
  waits: number;
  attempts: number;
  heartbeats: number;
}

export function computeMetrics(entries: readonly Pick<LedgerEntry, "type" | "data" | "at">[]): RunMetrics {
  const steps = new Map<string, StepStat>();
  const tiers = new Map<string, TierStat>();
  const tierOfAttempt = new Map<string, string>();
  const tier = (name: string) => {
    let t = tiers.get(name);
    if (!t) tiers.set(name, (t = { tier: name, runs: 0, modelRequests: 0, inputTokens: 0, outputTokens: 0, cachedInputTokens: 0, limitHits: 0 }));
    return t;
  };
  let waitedMs = 0;
  let waits = 0;
  let waitStart: number | undefined;
  let attempts = 0;
  let heartbeats = 0;
  for (const e of entries) {
    const d = (e.data ?? {}) as Record<string, unknown>;
    if (e.type === "step.finished" && !d.skipped) {
      const key = String(d.step);
      let st = steps.get(key);
      if (!st) steps.set(key, (st = { step: key, count: 0, totalMs: 0, maxMs: 0, failures: 0 }));
      const dur = Number(d.durationMs) || 0;
      st.count += 1;
      st.totalMs += dur;
      st.maxMs = Math.max(st.maxMs, dur);
      if (!d.ok) st.failures += 1;
    } else if (e.type === "attempt.started") {
      attempts += 1;
      tierOfAttempt.set(`${String(d.issue)}#${String(d.attempt)}`, String(d.tier));
    } else if (e.type === "attempt.step" && d.step === "repair" && d.status === "succeeded" && !d.replayed) {
      const t = tier(tierOfAttempt.get(`${String(d.issue)}#${String(d.attempt)}`) ?? "unknown");
      t.runs += 1;
      t.modelRequests += Number(d.providerRequests ?? d.modelSteps ?? 0) || 0;
      const tokens = (d.tokens ?? {}) as Record<string, number>;
      t.inputTokens += tokens.input ?? 0;
      t.outputTokens += tokens.output ?? 0;
      t.cachedInputTokens += tokens.cachedInput ?? 0;
      if (d.outcome === "quota" || d.outcome === "provider_unavailable") t.limitHits += 1;
    } else if (e.type === "wait.started") {
      waits += 1;
      waitStart = Date.parse(e.at);
    } else if (e.type === "wait.ended" && waitStart !== undefined) {
      waitedMs += Date.parse(e.at) - waitStart;
      waitStart = undefined;
    } else if (e.type === "heartbeat") heartbeats += 1;
  }
  return { events: entries.length, steps: [...steps.values()].sort((a, b) => b.totalMs - a.totalMs), tiers: [...tiers.values()], waitedMs, waits, attempts, heartbeats };
}
