// Model switching for the Repair stage. Tirion has no provider fallback of its own, so O.R.A.C.L.E
// keeps an ordered list of tiers (e.g. Claude Pro Sonnet, Claude Pro Haiku, then free API tiers)
// and picks the first usable one for each repair. A tier that reports a usage or rate limit rests
// for its cooldown (doubling on each repeat, up to 4x) and the next tier takes over. A tier with a
// configuration error (not signed in, unknown model) is disabled for the rest of the run.
//
// The state is plain JSON and is saved with the run, so a resumed run remembers which tiers rest.

import type { ProviderTier } from "../config.ts";

export interface TierState {
  name: string;
  /** Model requests this run has sent through the tier (from Tirion's result records). */
  requestsUsed: number;
  repairs: number;
  /** ISO time until which the tier rests after a usage limit. */
  restingUntil?: string;
  /** How many times in a row it hit a limit (sets the next cooldown). */
  limitStrikes: number;
  disabled?: string;
}

export interface ProviderState {
  tiers: TierState[];
}

export type TierChoice =
  | { kind: "tier"; tier: ProviderTier; state: TierState }
  | { kind: "wait"; until: Date; reason: string }
  | { kind: "none"; reason: string };

export function initialProviderState(tiers: readonly ProviderTier[]): ProviderState {
  return { tiers: tiers.map((t) => ({ name: t.name, requestsUsed: 0, repairs: 0, limitStrikes: 0 })) };
}

/** Lines the saved state up with the configured tiers (tiers added or removed since are handled). */
export function reconcileProviderState(state: ProviderState | undefined, tiers: readonly ProviderTier[]): ProviderState {
  const fresh = initialProviderState(tiers);
  if (!state) return fresh;
  return { tiers: fresh.tiers.map((t) => state.tiers.find((s) => s.name === t.name) ?? t) };
}

export function chooseTier(tiers: readonly ProviderTier[], state: ProviderState, now: Date): TierChoice {
  let soonest: Date | undefined;
  const why: string[] = [];
  for (const tier of tiers) {
    const s = state.tiers.find((x) => x.name === tier.name);
    if (!s) continue;
    if (s.disabled) {
      why.push(`${tier.name}: disabled (${s.disabled})`);
      continue;
    }
    if (tier.runRequestBudget !== undefined && s.requestsUsed >= tier.runRequestBudget) {
      why.push(`${tier.name}: its budget of ${tier.runRequestBudget} requests for this run is used`);
      continue;
    }
    if (s.restingUntil && Date.parse(s.restingUntil) > now.getTime()) {
      const until = new Date(s.restingUntil);
      if (!soonest || until < soonest) soonest = until;
      why.push(`${tier.name}: resting until ${s.restingUntil}`);
      continue;
    }
    return { kind: "tier", tier, state: s };
  }
  if (soonest) return { kind: "wait", until: soonest, reason: why.join("; ") };
  return { kind: "none", reason: why.join("; ") || "no provider tiers configured" };
}

const MAX_REPORTED_RESET_MS = 8 * 24 * 3600_000;
const UNIT_MS = { d: 86_400_000, h: 3_600_000, m: 60_000, s: 1000 } as const;

/**
 * How long the provider says until its limit resets, read from "resets in 2h 51m" (units d, h, m, s,
 * largest first, each at most once). The clock time Tirion prints beside it has no time zone and is
 * ignored. Undefined when there is no such phrase, it cannot be read reliably, it is zero or it is
 * more than 8 days away: the tier's own cooldown applies then.
 */
export function reportedResetMs(text: string | undefined): number | undefined {
  const match = text?.match(/\bresets?\s+in\s+((?:\d+[dhms](?![a-z0-9])\s*)+)/i);
  if (!match) return undefined;
  // The phrase above is only numbers each followed by its unit, so the pieces come in pairs.
  const pieces = match[1]!.match(/\d+|[dhms]/gi)!;
  const order = "dhms";
  let last = -1;
  let total = 0;
  for (let i = 0; i < pieces.length; i += 2) {
    const amount = pieces[i];
    const unit = pieces[i + 1]!.toLowerCase();
    const at = order.indexOf(unit);
    if (at <= last) return undefined;
    last = at;
    total += Number(amount) * UNIT_MS[unit as keyof typeof UNIT_MS];
  }
  if (!Number.isFinite(total) || total <= 0 || total > MAX_REPORTED_RESET_MS) return undefined;
  return total;
}

/** Records the outcome of one Tirion run on a tier. Returns a short note for the evidence log. */
export function recordTierOutcome(
  tier: ProviderTier,
  state: ProviderState,
  outcome: "success" | "quota" | "provider_unavailable" | "config_error" | "other",
  requests: number,
  now: Date,
  detail?: string
): string {
  const s = state.tiers.find((x) => x.name === tier.name);
  if (!s) return `unknown tier ${tier.name}`;
  s.requestsUsed += Math.max(0, requests);
  const reported = outcome === "quota" ? reportedResetMs(detail) : undefined;
  if (reported !== undefined) {
    // The provider named the time, so the tier rests exactly until then (plus a minute) and the
    // guessed cooldown, with its strikes, is not used.
    const resetAt = new Date(now.getTime() + reported);
    s.restingUntil = new Date(resetAt.getTime() + 60_000).toISOString();
    return `${tier.name} hit a usage or rate limit; resets at ${resetAt.toISOString()}, as the provider said; resting until ${s.restingUntil}`;
  }
  if (outcome === "quota" || outcome === "provider_unavailable") {
    s.limitStrikes += 1;
    // Usage limits rest for the cooldown, doubling per strike (max 4x); outages rest a quarter as long.
    const factor = Math.min(2 ** (s.limitStrikes - 1), 4) * (outcome === "quota" ? 1 : 0.25);
    const until = new Date(now.getTime() + tier.cooldownMinutes * factor * 60_000);
    s.restingUntil = until.toISOString();
    return `${tier.name} ${outcome === "quota" ? "hit a usage or rate limit" : "was unreachable"}; resting until ${s.restingUntil}`;
  }
  if (outcome === "config_error") {
    s.disabled = detail ? `configuration error: ${detail}` : "configuration error";
    return `${tier.name} disabled for this run: ${s.disabled}`;
  }
  s.limitStrikes = 0;
  delete s.restingUntil;
  s.repairs += 1;
  return `${tier.name} used`;
}

/**
 * Earliest time the next repair may start, to spread the work over the run instead of spending the
 * whole model allowance in the first hour.
 */
export function nextRepairNotBefore(lastRepairStart: Date | undefined, minSecondsBetween: number): Date | undefined {
  if (!lastRepairStart || minSecondsBetween <= 0) return undefined;
  return new Date(lastRepairStart.getTime() + minSecondsBetween * 1000);
}

/** The pacing interval: the configured one, or the run length divided by the repair budget. */
export function pacingSeconds(run: { durationHours: number; maxRepairs: number; minSecondsBetweenRepairs: number }): number {
  if (run.minSecondsBetweenRepairs > 0) return run.minSecondsBetweenRepairs;
  return Math.floor((run.durationHours * 3600) / Math.max(1, run.maxRepairs) / 2);
}
