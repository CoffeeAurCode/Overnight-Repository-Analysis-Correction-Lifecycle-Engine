// The Omega agent team: Scout -> Planner -> Engineer before a repair, Verifier (-> Planner ->
// Engineer for a retry) after it. Each agent is a real Omega agent with its own model calls, and the
// handoffs between them are Omega's own `omega_handoff` tool, routed by `app.run`.
//
// None of this decides anything: the fixed policy in pipeline/decide.ts still does. The team prepares
// the work order for Tirion and can only make the final verdict stricter (see verdict.ts). Because the
// pipeline must keep working when a free tier is down, nothing here throws: every failure comes back
// as `unavailable` with the reason and the trace of what did run.

import { agent, createOmega, type Message, type OmegaAgent, type RunOutput } from "@future-agi/omega-core";
import { parseReview, parseScoutDecision, parseWorkOrder, type Parsed, type Review, type WorkOrder } from "./answers.ts";
import {
  abortable,
  chainId,
  chainProvider,
  DEFAULT_MODELS,
  groqProviderFactory,
  MAX_REQUESTS,
  realSleep,
  RequestCapError,
  scrub,
  type AgentRole,
  type Cooldowns,
  type ModelCallRecord,
  type ProviderFactory,
  type Sleep
} from "./models.ts";
import { INSTRUCTIONS, renderPrepareInput, renderReviewInput, type RepairFinding, type ReviewInput } from "./prompts.ts";

export type { RepairFinding, ReviewInput } from "./prompts.ts";
export type { WorkOrder } from "./answers.ts";

const DEFAULT_TIMEOUT_MS = 60_000;
/** Scout -> planner -> engineer and verifier -> planner -> engineer are two hops each. */
const MAX_HANDOFFS = 2;

export interface TeamOptions {
  /** Model chain per agent, tried in order; the first is the agent's own. */
  models?: Partial<Record<AgentRole, string[]>>;
  /** Builds the provider for a `vendor:model` string. Tests pass a scripted one; the default reads GROQ_API_KEY from the environment. */
  providerFor?: ProviderFactory;
  /** The most the whole call may take, retries and fallbacks included. Default 60 s. */
  timeoutMs?: number;
  /** Models resting after a 429. Share one map between calls so a resting model is not asked again at once. */
  cooldowns?: Cooldowns;
  /** Clock in ms, for tests. */
  now?: () => number;
  /** Waits out a short 429; tests pass a fake that records the wait. */
  sleep?: Sleep;
  /** Hard cap on model requests per call, failed ones included. Default 8. */
  maxRequests?: number;
}

// ------------------------------------------------------------------------------------- Trace

export interface AgentTrace {
  agent: AgentRole;
  /** The model that answered (or, when none did, the last one tried). */
  model: string;
  requests: number;
  failedRequests: number;
  /** Models that failed first on this agent's turn, with why (a 429, an outage). */
  fallbacks: { model: string; error: string }[];
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  durationMs: number;
}

export interface HandoffTrace {
  from: string;
  to: string;
  reason: string;
}

/** What happened, for the evidence log. */
export interface TeamTrace {
  /** The agents that ran, in order. */
  agents: AgentTrace[];
  /** Handoffs as Omega routed them (`metadata.handoffChain`), with the reason the agent gave. */
  handoffs: HandoffTrace[];
  requests: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  durationMs: number;
  /** Files the engineer named that are outside the allowed scope; they were dropped. */
  droppedFiles: string[];
  /** Whether an invalid answer got its one repair try. */
  repairTried: boolean;
}

export type PrepareResult =
  | { kind: "work_order"; order: WorkOrder; trace: TeamTrace }
  | { kind: "needs_person"; reason: string; trace: TeamTrace }
  | { kind: "unavailable"; reason: string; trace: TeamTrace };

export type ReviewResult =
  | { kind: "confirm" | "doubt"; reasons: string[]; trace: TeamTrace }
  | { kind: "rework"; order: WorkOrder; trace: TeamTrace }
  | { kind: "unavailable"; reason: string; trace: TeamTrace };

function buildTrace(calls: readonly ModelCallRecord[], handoffs: HandoffTrace[], startedAt: number, now: number, dropped: string[], repairTried: boolean): TeamTrace {
  const agents: AgentTrace[] = [];
  let current: { entry: AgentTrace; role: string } | undefined;
  for (const call of calls) {
    if (!current || current.role !== call.agent) {
      const entry: AgentTrace = { agent: call.agent as AgentRole, model: call.model, requests: 0, failedRequests: 0, fallbacks: [], inputTokens: 0, outputTokens: 0, totalTokens: 0, durationMs: 0 };
      agents.push(entry);
      current = { entry, role: call.agent };
    }
    const { entry } = current;
    entry.requests += 1;
    entry.durationMs += call.durationMs;
    if (call.ok) {
      entry.model = call.model;
      entry.inputTokens += call.inputTokens;
      entry.outputTokens += call.outputTokens;
      entry.totalTokens += call.totalTokens;
    } else {
      entry.failedRequests += 1;
      entry.fallbacks.push({ model: call.model, error: call.error ?? "failed" });
      entry.model = call.model;
    }
  }
  const sum = (pick: (a: AgentTrace) => number) => agents.reduce((total, a) => total + pick(a), 0);
  return {
    agents,
    handoffs,
    requests: calls.length,
    inputTokens: sum((a) => a.inputTokens),
    outputTokens: sum((a) => a.outputTokens),
    totalTokens: sum((a) => a.totalTokens),
    durationMs: Math.max(0, now - startedAt),
    droppedFiles: dropped,
    repairTried
  };
}

// ------------------------------------------------------------------------------ Conversation

interface Final {
  /** The agent whose answer ended the run. */
  agent: string;
  /** Every agent that took part, in order, including a repair try's. */
  chain: string[];
  content: string;
  /** A handoff the agent asked for that Omega did not carry out. */
  surfaced: boolean;
}

type Interpreted<T> = Parsed<T>;

const textOf = (content: RunOutput["content"]): string => (typeof content === "string" ? content : content.map((part) => ((part as { text?: unknown }).text as string | undefined) ?? "").join(""));

/** The reasons Omega's own tool results report for the last `count` handoffs of a transcript. */
function reportedReasons(messages: readonly Message[], count: number): string[] {
  const reasons: string[] = [];
  for (const message of messages) {
    if (message.role !== "tool" || message.name !== "omega_handoff" || typeof message.content !== "string") continue;
    try {
      const parsed = JSON.parse(message.content) as { ok?: unknown; handoff?: { reason?: unknown } };
      if (parsed.ok === true) reasons.push(typeof parsed.handoff?.reason === "string" ? parsed.handoff.reason : "");
    } catch {
      // not a handoff result
    }
  }
  return count > 0 ? reasons.slice(-count) : [];
}

/** The cap error, however Omega wrapped it on the way out. */
function findCap(error: unknown): boolean {
  for (let e: unknown = error, depth = 0; e && depth < 4; depth += 1, e = (e as { cause?: unknown }).cause) {
    if (e instanceof RequestCapError || (e as { name?: unknown }).name === "RequestCapError") return true;
  }
  return error instanceof Error && /request cap reached/.test(error.message);
}

const agentDefinition = (role: AgentRole, name: string, handoffs?: AgentRole[]): OmegaAgent =>
  agent({ id: role, name, instructions: INSTRUCTIONS[role], model: chainId(role), tools: [], ...(handoffs && handoffs.length > 0 ? { handoffs } : {}) });

interface Outcome<T> {
  result: { ok: true; value: T } | { ok: false; reason: string };
  trace: TeamTrace;
}

/**
 * Runs the team from `entry` and reads the final answer with `interpret`. An invalid answer gets one
 * repair try (the same agent, with the transcript and what was wrong); a second invalid answer, a
 * failure of every model, or the time limit gives `unavailable`.
 */
async function converse<T>(
  options: TeamOptions,
  conversation: { entry: AgentRole; input: string; retryLeft: boolean; roles: AgentRole[]; interpret: (final: Final) => Interpreted<T>; dropped: () => string[] }
): Promise<Outcome<T>> {
  const now = options.now ?? Date.now;
  const startedAt = now();
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error(`timed out after ${timeoutMs} ms`)), timeoutMs);
  const calls: ModelCallRecord[] = [];
  const handoffs: HandoffTrace[] = [];
  const fullChain: string[] = [];
  let repairTried = false;
  const trace = () => buildTrace(calls, handoffs, startedAt, now(), conversation.dropped(), repairTried);
  try {
    const models = { ...DEFAULT_MODELS, ...options.models } as Record<AgentRole, string[]>;
    const chainOptions = {
      models,
      providerFor: options.providerFor ?? groqProviderFactory(timeoutMs),
      cooldowns: options.cooldowns ?? new Map<string, number>(),
      signal: controller.signal,
      now,
      calls,
      deadline: startedAt + timeoutMs,
      sleep: options.sleep ?? realSleep,
      maxRequests: options.maxRequests ?? MAX_REQUESTS
    };
    const definitions: Record<AgentRole, OmegaAgent> = {
      scout: agentDefinition("scout", "Quality Scout", ["planner"]),
      planner: agentDefinition("planner", "Repair Planner", ["engineer"]),
      engineer: agentDefinition("engineer", "Repair Engineer"),
      verifier: agentDefinition("verifier", "Verifier", conversation.retryLeft ? ["planner"] : [])
    };
    // Only the agents this call can reach are registered, and Omega's default agent-to-agent asking is
    // off: the one tool a model may be offered is omega_handoff, so agents hand off instead of questioning each other.
    const app = createOmega({
      providers: conversation.roles.map((role) => chainProvider(role, chainOptions)),
      agents: conversation.roles.map((role) => definitions[role]),
      askAgents: false
    });

    const observed = () => calls.filter((c) => c.ok && c.handoff).map((c) => c.handoff!);
    const step = async (agentId: AgentRole, input: string, history?: Message[]): Promise<{ final: Final; messages: Message[] }> => {
      const observedBefore = observed().length;
      const output = await abortable(app.run(agentId, input, { maxHandoffs: MAX_HANDOFFS, signal: controller.signal, ...(history ? { history } : {}) }), controller.signal);
      const meta = (output.metadata ?? {}) as { handoffChain?: unknown; handoffBlocked?: unknown };
      const chain = Array.isArray(meta.handoffChain) ? meta.handoffChain.filter((id): id is string => typeof id === "string") : [output.agentId];
      const reported = reportedReasons(output.messages, chain.length - 1);
      const seen = observed().slice(observedBefore);
      chain.slice(0, -1).forEach((from, i) => {
        handoffs.push({ from, to: chain[i + 1]!, reason: reported[i] ?? seen[i]?.reason ?? "" });
      });
      if (fullChain.length > 0 && fullChain[fullChain.length - 1] === chain[0]) fullChain.push(...chain.slice(1));
      else fullChain.push(...chain);
      return {
        final: { agent: output.agentId, chain: [...fullChain], content: textOf(output.content), surfaced: output.handoff !== undefined || meta.handoffBlocked !== undefined },
        messages: output.messages
      };
    };

    let { final, messages } = await step(conversation.entry, conversation.input);
    let interpreted = conversation.interpret(final);
    if (!interpreted.ok) {
      repairTried = true;
      const note = `Your previous answer could not be used: ${interpreted.error}. Answer again, exactly as your instructions say.`;
      const history = messages.filter((m) => m.role !== "system" && m.role !== "developer");
      ({ final, messages } = await step(final.agent as AgentRole, note, history));
      interpreted = conversation.interpret(final);
    }
    if (!interpreted.ok) return { result: { ok: false, reason: `no valid answer after one repair try: ${interpreted.error}` }, trace: trace() };
    return { result: { ok: true, value: interpreted.value }, trace: trace() };
  } catch (error) {
    const timedOut = controller.signal.aborted;
    const reason = findCap(error) ? `the request cap was reached (${options.maxRequests ?? MAX_REQUESTS} model requests) without a usable answer` : timedOut ? `timed out after ${timeoutMs} ms` : scrub(error instanceof Error ? error.message : String(error));
    return { result: { ok: false, reason }, trace: trace() };
  } finally {
    clearTimeout(timer);
  }
}

// ------------------------------------------------------------------------------- Public API

/** The team could not be asked at all (switched off, no key): `unavailable` with an empty trace, like any other failure. */
export function teamUnavailable(reason: string): { kind: "unavailable"; reason: string; trace: TeamTrace } {
  return { kind: "unavailable", reason, trace: buildTrace([], [], 0, 0, [], false) };
}

type Prepared = { kind: "work_order"; order: WorkOrder } | { kind: "needs_person"; reason: string };

/** Scout -> planner -> engineer: a work order for Tirion, or the reason a person should look at it. */
export async function prepareRepair(input: RepairFinding, options: TeamOptions = {}): Promise<PrepareResult> {
  let dropped: string[] = [];
  try {
    const outcome = await converse<Prepared>(options, {
      entry: "scout",
      roles: ["scout", "planner", "engineer"],
      input: renderPrepareInput(input),
      retryLeft: false,
      dropped: () => dropped,
      interpret: (final) => {
        if (final.surfaced) return { ok: false, error: `${final.agent} asked for a handoff that was not carried out` };
        if (final.agent === "scout") {
          const decision = parseScoutDecision(final.content);
          return decision.ok ? { ok: true, value: { kind: "needs_person", reason: decision.value.reason } } : { ok: false, error: decision.error };
        }
        if (final.agent === "engineer" && final.chain.includes("planner")) {
          const order = parseWorkOrder(final.content, input.task.allowedFiles);
          if (!order.ok) return order;
          dropped = order.value.dropped;
          return { ok: true, value: { kind: "work_order", order: order.value.order } };
        }
        return { ok: false, error: `${final.agent} answered where the work order was expected` };
      }
    });
    if (!outcome.result.ok) return { kind: "unavailable", reason: outcome.result.reason, trace: outcome.trace };
    return { ...outcome.result.value, trace: outcome.trace };
  } catch (error) {
    return { kind: "unavailable", reason: scrub(error instanceof Error ? error.message : String(error)), trace: buildTrace([], [], 0, 0, [], false) };
  }
}

type Reviewed = { kind: "confirm" | "doubt"; reasons: string[] } | { kind: "rework"; order: WorkOrder };

/** Verifier, and for a failed attempt with a retry left, planner -> engineer for the next work order. */
export async function reviewRepair(input: ReviewInput, options: TeamOptions = {}): Promise<ReviewResult> {
  let dropped: string[] = [];
  try {
    const outcome = await converse<Reviewed>(options, {
      entry: "verifier",
      roles: ["verifier", "planner", "engineer"],
      input: renderReviewInput(input),
      retryLeft: input.attemptsUsed < input.maxAttempts,
      dropped: () => dropped,
      interpret: (final) => {
        if (final.surfaced) return { ok: false, error: `${final.agent} asked for a handoff that was not carried out` };
        if (final.agent === "verifier") {
          const review: Parsed<Review> = parseReview(final.content);
          return review.ok ? { ok: true, value: { kind: review.value.verdict, reasons: review.value.reasons } } : review;
        }
        if (final.agent === "engineer" && final.chain.includes("planner")) {
          const order = parseWorkOrder(final.content, input.task.allowedFiles);
          if (!order.ok) return order;
          dropped = order.value.dropped;
          return { ok: true, value: { kind: "rework", order: order.value.order } };
        }
        return { ok: false, error: `${final.agent} answered where the verdict or a new work order was expected` };
      }
    });
    if (!outcome.result.ok) return { kind: "unavailable", reason: outcome.result.reason, trace: outcome.trace };
    return { ...outcome.result.value, trace: outcome.trace };
  } catch (error) {
    return { kind: "unavailable", reason: scrub(error instanceof Error ? error.message : String(error)), trace: buildTrace([], [], 0, 0, [], false) };
  }
}
