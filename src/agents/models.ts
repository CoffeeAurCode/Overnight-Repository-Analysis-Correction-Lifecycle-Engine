// The model side of the agent team: one provider per agent that tries its models in order, and a
// recorder that keeps what actually happened for the evidence log.
//
// Why a wrapper instead of Omega's own retry: the free tiers answer 429 for minutes, and Omega's
// retry would sit and wait for them. Here a 429 or an outage moves straight to the next model, and
// when none is left the run is "unavailable" and the pipeline carries on without the agents.

import { createProviderFromModel, type ModelProvider, type ModelRequest, type ModelResponse } from "@future-agi/omega-core";

import { hideOrgIds } from "../util/hide.ts";
import type { AgentRole } from "./names.ts";

export type { AgentRole } from "./names.ts";

/** Free-tier models, one chain per agent: its own model first, then the others. */
export const DEFAULT_MODELS: Record<AgentRole, string[]> = {
  scout: ["groq:openai/gpt-oss-20b", "groq:openai/gpt-oss-120b", "groq:qwen/qwen3.8-27b"],
  planner: ["groq:openai/gpt-oss-120b", "groq:openai/gpt-oss-20b", "groq:qwen/qwen3.8-27b"],
  engineer: ["groq:openai/gpt-oss-20b", "groq:openai/gpt-oss-120b", "groq:qwen/qwen3.8-27b"],
  verifier: ["groq:openai/gpt-oss-120b", "groq:openai/gpt-oss-20b", "groq:qwen/qwen3.8-27b"]
};

/** Builds the real provider for a `vendor:model` string. Tests inject a scripted one instead. */
export type ProviderFactory = (model: string) => ModelProvider;

/** Models that answered 429 or were down: shared between calls so a resting model is not hit again at once. */
export type Cooldowns = Map<string, number>;

export interface ModelCallRecord {
  agent: string;
  /** The model that was asked. */
  model: string;
  ok: boolean;
  error?: string;
  durationMs: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  /** The handoff the model asked for on this turn, as it came back from the provider. */
  handoff?: { to: string; reason: string };
  /** The model that really answered, as `vendor:model`, when the provider says (Claude names it; it can differ from the one asked). */
  answeredModel?: string;
}

const MINUTE_MS = 60_000;

/** Secrets must never reach the log, so provider errors are cut down and scrubbed before they are kept. */
export function scrub(text: string, max = 300): string {
  let out = hideOrgIds(text);
  for (const [name, value] of Object.entries(process.env)) {
    if (value && value.length >= 8 && /(_TOKEN|_API_KEY|_SECRET|_PASSWORD)$/i.test(name)) out = out.split(value).join("[redacted]");
  }
  return out.replace(/\b(gsk|sk|ghp|github_pat)_[A-Za-z0-9_-]{8,}/g, "[redacted]").slice(0, max);
}

const errorText = (error: unknown): string => scrub(error instanceof Error ? `${error.name}: ${error.message}` : String(error));

function statusOf(error: unknown): number | undefined {
  const e = error as { status?: unknown; statusCode?: unknown; response?: { status?: unknown } } | null;
  for (const candidate of [e?.status, e?.statusCode, e?.response?.status]) if (typeof candidate === "number") return candidate;
  return undefined;
}

/**
 * How long a failed model rests, or 0 when the failure says nothing about the model itself. A provider that
 * knows better (the Claude provider reads a usage limit's reset time) says so in a `restMs` field.
 */
export function restFor(error: unknown): number {
  const own = (error as { restMs?: unknown } | null)?.restMs;
  if (typeof own === "number" && Number.isFinite(own) && own >= 0) return own;
  const text = error instanceof Error ? error.message : String(error);
  const status = statusOf(error);
  if (status === 429 || /\b429\b|rate.?limit|too many requests|quota/i.test(text)) return /per day|daily|\bTPD\b|\bRPD\b/i.test(text) ? 30 * MINUTE_MS : MINUTE_MS;
  if ((status !== undefined && status >= 500) || status === 408 || status === 413) return MINUTE_MS / 2;
  if (/ECONN|ENOTFOUND|EAI_AGAIN|fetch failed|socket|overloaded|unavailable|timed? ?out/i.test(text)) return MINUTE_MS / 2;
  return 0;
}

/** The handoff a model response asks for: the reserved omega_handoff tool call, or a ready-made request. */
function handoffOf(response: ModelResponse): { to: string; reason: string } | undefined {
  if (response.handoff) return { to: response.handoff.toAgentId, reason: response.handoff.reason };
  const call = response.toolCalls?.find((c) => c.name === "omega_handoff");
  if (!call) return undefined;
  const to = call.arguments.agent;
  const reason = call.arguments.reason;
  return typeof to === "string" ? { to, reason: typeof reason === "string" ? reason : "" } : undefined;
}

/** The most model requests one call may make, retries and fallbacks included, whatever the time limit says. */
export const MAX_REQUESTS = 8;
/** A 429 that says how long to wait is waited out once, but only when the wait is this short. */
export const MAX_WAIT_MS = 20_000;

/** Thrown when the request cap is reached; it ends the whole call, not just one model. */
export class RequestCapError extends Error {
  readonly limit: number;
  constructor(limit: number) {
    super(`request cap reached: ${limit} model requests made without a usable answer`);
    this.limit = limit;
    this.name = "RequestCapError";
  }
}

export type Sleep = (ms: number, signal: AbortSignal) => Promise<void>;

export const realSleep: Sleep = (ms, signal) =>
  new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason instanceof Error ? signal.reason : new Error("aborted"));
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason instanceof Error ? signal.reason : new Error("aborted"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });

const UNIT_MS: Record<string, number> = { ms: 1, s: 1000, m: MINUTE_MS, h: 60 * MINUTE_MS };

/** How long a rate-limit error says to wait, in ms: a field, a Retry-After header, or "try again in 6.5s". */
export function waitHint(error: unknown): number | undefined {
  const e = error as { retryAfterMs?: unknown; retryAfter?: unknown; headers?: unknown; response?: { headers?: unknown } } | null;
  if (typeof e?.retryAfterMs === "number" && e.retryAfterMs >= 0) return e.retryAfterMs;
  if (typeof e?.retryAfter === "number" && e.retryAfter >= 0) return e.retryAfter * 1000;
  for (const headers of [e?.headers, e?.response?.headers]) {
    let raw: unknown;
    if (headers && typeof (headers as { get?: unknown }).get === "function") raw = (headers as { get(name: string): unknown }).get("retry-after");
    else if (headers && typeof headers === "object") raw = (headers as Record<string, unknown>)["retry-after"];
    const seconds = typeof raw === "string" || typeof raw === "number" ? Number(raw) : Number.NaN;
    if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  }
  const text = error instanceof Error ? error.message : String(error);
  const match = /(?:try again|retry)\s+(?:in|after)\s+((?:\d+(?:\.\d+)?\s*(?:ms|s|m|h)(?![a-z])\s*)+)/i.exec(text);
  if (!match) return undefined;
  let total = 0;
  // The phrase above is only numbers each followed by its unit, so the pieces come in pairs.
  const pieces = match[1]!.match(/\d+(?:\.\d+)?|ms|[smh]/gi)!;
  for (let i = 0; i < pieces.length; i += 2) total += Number(pieces[i]) * UNIT_MS[pieces[i + 1]!.toLowerCase()]!;
  return Math.ceil(total);
}

/**
 * What a chain tells the live report (see live.ts) while it works. Neither method may throw, and neither
 * changes what the chain does.
 */
export interface ChainReport {
  /** A model is about to be asked; `record` is the newest of `calls`. */
  asking(record: ModelCallRecord): void;
  /** A model failed; `next` is the model that is asked in its place (the same one again after a wait), if any. */
  failed(record: ModelCallRecord, next: string | undefined): void;
}

export interface ChainOptions {
  models: Record<AgentRole, string[]>;
  providerFor: ProviderFactory;
  cooldowns: Cooldowns;
  signal: AbortSignal;
  now: () => number;
  calls: ModelCallRecord[];
  /** When the whole call must be over, on the `now` clock. */
  deadline: number;
  sleep: Sleep;
  maxRequests: number;
  /** What this model is sent: the request as Omega built it, or a variant for this model (the verifier's wider input for Claude). */
  requestFor?: (model: string, request: ModelRequest) => ModelRequest;
  /** Told when a model is asked and when one fails, so the call can be followed as it happens. */
  report?: ChainReport;
}

/** The id the agents name as their model; the runtime looks the provider up by it. */
export const chainId = (role: AgentRole): string => `oracle-team:${role}`;

/**
 * One provider for one agent. It tries the agent's models in order and skips the ones resting from an
 * earlier 429. Failures are recorded, never thrown, until every model has failed.
 */
export function chainProvider(role: AgentRole, options: ChainOptions): ModelProvider {
  const cache = new Map<string, ModelProvider>();
  const providerOf = (model: string): ModelProvider => {
    let provider = cache.get(model);
    if (!provider) {
      provider = options.providerFor(model);
      cache.set(model, provider);
    }
    return provider;
  };
  return {
    id: chainId(role),
    supports: ["text"],
    async generate(request: ModelRequest): Promise<ModelResponse> {
      const failures: string[] = [];
      const chain = options.models[role];
      /** The model asked after a failure of the one at `index`: the next that is not resting, unless the cap or the clock ends the call first. */
      const askedAfter = (index: number): string | undefined => {
        if (options.signal.aborted || options.calls.length >= options.maxRequests) return undefined;
        return chain.slice(index + 1).find((m) => (options.cooldowns.get(m) ?? 0) <= options.now());
      };
      for (const [index, model] of chain.entries()) {
        if (options.signal.aborted) throw new Error("the time limit for the agent team ran out");
        const restingUntil = options.cooldowns.get(model) ?? 0;
        if (restingUntil > options.now()) {
          failures.push(`${model}: resting after a rate limit`);
          continue;
        }
        // A short 429 is normal on a free tier: wait it out once and ask the same model again.
        for (let attempt = 0; attempt < 2; attempt += 1) {
          if (options.calls.length >= options.maxRequests) throw new RequestCapError(options.maxRequests);
          const started = options.now();
          const record: ModelCallRecord = { agent: role, model, ok: false, durationMs: 0, inputTokens: 0, outputTokens: 0, totalTokens: 0 };
          options.calls.push(record);
          options.report?.asking(record);
          let wait: number | undefined;
          try {
            const response = await abortable(providerOf(model).generate(options.requestFor?.(model, request) ?? request), options.signal);
            const usage = response.usage;
            record.ok = true;
            const answered = response.metadata?.answeredModel;
            if (typeof answered === "string" && answered !== "") record.answeredModel = answered;
            record.inputTokens = usage?.inputTokens ?? 0;
            record.outputTokens = (usage?.outputTokens ?? 0) + (usage?.reasoningTokens ?? 0);
            record.totalTokens = usage?.totalTokens ?? record.inputTokens + record.outputTokens;
            const handoff = handoffOf(response);
            if (handoff) record.handoff = handoff;
            return response;
          } catch (error) {
            record.error = errorText(error);
            failures.push(`${model}: ${record.error}`);
            if (options.signal.aborted) {
              options.report?.failed(record, undefined);
              throw error;
            }
            const rest = restFor(error);
            const hint = rest > 0 ? waitHint(error) : undefined;
            if (attempt === 0 && hint !== undefined && hint <= MAX_WAIT_MS && options.now() + hint < options.deadline) wait = hint;
            else if (rest > 0) options.cooldowns.set(model, options.now() + Math.max(rest, hint ?? 0));
            options.report?.failed(record, wait !== undefined && options.calls.length < options.maxRequests ? model : askedAfter(index));
          } finally {
            record.durationMs = options.now() - started;
          }
          if (wait === undefined) break; // no usable wait hint: on to the next model
          await options.sleep(wait, options.signal);
        }
      }
      throw new Error(`every model failed (${failures.join("; ").slice(0, 600)})`);
    }
  };
}

/** Settles when the call does, or as soon as the signal fires, even if the provider ignores the signal. */
export function abortable<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) {
    promise.catch(() => undefined);
    return Promise.reject(signal.reason instanceof Error ? signal.reason : new Error("aborted"));
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason instanceof Error ? signal.reason : new Error("aborted"));
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      }
    );
  });
}

/** The vendor of a `vendor:model` string. */
export const vendorOf = (model: string): string => model.slice(0, Math.max(0, model.indexOf(":")));

/** The real provider: no Omega-side retry (it would wait on Retry-After), and a short idle limit per call. */
export function groqProviderFactory(timeoutMs: number): ProviderFactory {
  return (model) => createProviderFromModel(model, { retry: false, timeoutMs: Math.max(1000, timeoutMs), totalTimeoutMs: Math.max(1000, timeoutMs) });
}
