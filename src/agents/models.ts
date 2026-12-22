// The model side of the agent team: one provider per agent that tries its models in order, and a
// recorder that keeps what actually happened for the evidence log.
//
// Why a wrapper instead of Omega's own retry: the free tiers answer 429 for minutes, and Omega's
// retry would sit and wait for them. Here a 429 or an outage moves straight to the next model, and
// when none is left the run is "unavailable" and the pipeline carries on without the agents.

import { createProviderFromModel, type ModelProvider, type ModelRequest, type ModelResponse } from "@future-agi/omega-core";

export type AgentRole = "scout" | "planner" | "engineer" | "verifier";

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
}

const MINUTE_MS = 60_000;

/** Secrets must never reach the log, so provider errors are cut down and scrubbed before they are kept. */
export function scrub(text: string): string {
  let out = text;
  for (const [name, value] of Object.entries(process.env)) {
    if (value && value.length >= 8 && /(_TOKEN|_API_KEY|_SECRET|_PASSWORD)$/i.test(name)) out = out.split(value).join("[redacted]");
  }
  return out.replace(/\b(gsk|sk|ghp|github_pat)_[A-Za-z0-9_-]{8,}/g, "[redacted]").slice(0, 300);
}

const errorText = (error: unknown): string => scrub(error instanceof Error ? `${error.name}: ${error.message}` : String(error));

function statusOf(error: unknown): number | undefined {
  const e = error as { status?: unknown; statusCode?: unknown; response?: { status?: unknown } } | null;
  for (const candidate of [e?.status, e?.statusCode, e?.response?.status]) if (typeof candidate === "number") return candidate;
  return undefined;
}

/** How long a failed model rests, or 0 when the failure says nothing about the model itself. */
export function restFor(error: unknown): number {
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

export interface ChainOptions {
  models: Record<AgentRole, string[]>;
  providerFor: ProviderFactory;
  cooldowns: Cooldowns;
  signal: AbortSignal;
  now: () => number;
  calls: ModelCallRecord[];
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
      for (const model of options.models[role]) {
        if (options.signal.aborted) throw new Error("the time limit for the agent team ran out");
        const restingUntil = options.cooldowns.get(model) ?? 0;
        if (restingUntil > options.now()) {
          failures.push(`${model}: resting after a rate limit`);
          continue;
        }
        const started = options.now();
        const record: ModelCallRecord = { agent: role, model, ok: false, durationMs: 0, inputTokens: 0, outputTokens: 0, totalTokens: 0 };
        options.calls.push(record);
        try {
          const response = await abortable(providerOf(model).generate(request), options.signal);
          const usage = response.usage;
          record.ok = true;
          record.inputTokens = usage?.inputTokens ?? 0;
          record.outputTokens = (usage?.outputTokens ?? 0) + (usage?.reasoningTokens ?? 0);
          record.totalTokens = usage?.totalTokens ?? record.inputTokens + record.outputTokens;
          const handoff = handoffOf(response);
          if (handoff) record.handoff = handoff;
          return response;
        } catch (error) {
          record.error = errorText(error);
          failures.push(`${model}: ${record.error}`);
          if (options.signal.aborted) throw error;
          const rest = restFor(error);
          if (rest > 0) options.cooldowns.set(model, options.now() + rest);
        } finally {
          record.durationMs = options.now() - started;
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

/** The real provider: no Omega-side retry (it would wait on Retry-After), and a short idle limit per call. */
export function groqProviderFactory(timeoutMs: number): ProviderFactory {
  return (model) => createProviderFromModel(model, { retry: false, timeoutMs: Math.max(1000, timeoutMs), totalTimeoutMs: Math.max(1000, timeoutMs) });
}
