// The Omega agent team: Scout -> Planner -> Engineer before a repair, Verifier (-> Planner ->
// Engineer for a retry) after it. Each agent is a real Omega agent with its own model calls, and the
// handoffs between them are Omega's own `omega_handoff` tool, routed by `app.run`.
//
// None of this decides anything: the fixed policy in pipeline/decide.ts still does. The team prepares
// the work order for Tirion and can only make the final verdict stricter (see verdict.ts). Because the
// pipeline must keep working when a free tier is down, nothing here throws: every failure comes back
// as `unavailable` with the reason and the trace of what did run.

import { agent, createOmega, type Message, type ModelRequest, type OmegaAgent, type RunOutput } from "@future-agi/omega-core";
import { CLAUDE_VENDOR, ClaudeError, claudeProviderFactory, DEFAULT_CLAUDE_TIMEOUT_MS, type ClaudeOptions } from "./claude-code.ts";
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
  vendorOf,
  type AgentRole,
  type Cooldowns,
  type ModelCallRecord,
  type ProviderFactory,
  type Sleep
} from "./models.ts";
import { firstSentence, LiveReport, type TeamAnswer, type TeamEventSink } from "./live.ts";
import { INSTRUCTIONS, renderPrepareInput, renderReviewInput, type RepairFinding, type ReviewInput } from "./prompts.ts";

export type { RepairFinding, ReviewInput } from "./prompts.ts";
export type { WorkOrder } from "./answers.ts";
export type { TeamAnswer, TeamEvent, TeamEventSink } from "./live.ts";

const DEFAULT_TIMEOUT_MS = 60_000;
/** When Claude is asked, this much of the call's time is kept back for the Groq models behind it. */
const GROQ_RESERVE_MS = 20_000;
/** A Claude request with less time than this is not started: it would only time out. */
const MIN_CLAUDE_MS = 10_000;
/** Scout -> planner -> engineer and verifier -> planner -> engineer are two hops each. */
const MAX_HANDOFFS = 2;

export interface TeamOptions {
  /** Model chain per agent, tried in order; the first is the agent's own. */
  models?: Partial<Record<AgentRole, string[]>>;
  /** Builds the provider for a `vendor:model` string. Tests pass a scripted one; the default reads GROQ_API_KEY from the environment. */
  providerFor?: ProviderFactory;
  /**
   * The most the whole call may take, retries and fallbacks included. Default 60 s. A call whose chains
   * name a Claude model gets one Claude request's limit on top (`claude.timeoutMs`), so a Claude timeout
   * still leaves the time for Groq.
   */
  timeoutMs?: number;
  /** The `claude` program for `claude-code:` models: its command, environment and per-request limit (default 180 s). Ignored with `providerFor`. */
  claude?: Omit<ClaudeOptions, "timeoutMs" | "signal"> & { timeoutMs?: number };
  /** False when the verifier may not hand off to the planner: the planner or engineer could not answer, or nothing failed (see `ReviewInput.allowHandoff`). Default true. */
  allowHandoff?: boolean;
  /** Models resting after a 429. Share one map between calls so a resting model is not asked again at once. */
  cooldowns?: Cooldowns;
  /** Clock in ms, for tests. */
  now?: () => number;
  /** Waits out a short 429; tests pass a fake that records the wait. */
  sleep?: Sleep;
  /** Hard cap on model requests per call, failed ones included. Default 8. */
  maxRequests?: number;
  /**
   * Told of each thing as it happens: an agent's turn begins or ends, a model fails, a handoff is carried out,
   * the team answers or cannot. It may throw or fail: the call never notices.
   */
  onEvent?: TeamEventSink;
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
      entry.model = call.answeredModel ?? call.model;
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
  conversation: { entry: AgentRole; input: string; wideInput?: string; retryLeft: boolean; roles: AgentRole[]; interpret: (final: Final) => Interpreted<T>; answer: (value: T) => TeamAnswer; dropped: () => string[] }
): Promise<Outcome<T>> {
  const now = options.now ?? Date.now;
  const startedAt = now();
  const baseMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const claudeMs = options.claude?.timeoutMs ?? DEFAULT_CLAUDE_TIMEOUT_MS;
  const models = { ...DEFAULT_MODELS, ...options.models } as Record<AgentRole, string[]>;
  const isClaude = (model: string) => vendorOf(model) === CLAUDE_VENDOR;
  // A Claude request has its own, longer limit. The call's limit grows by it, so Groq still has its time after a Claude timeout.
  const timeoutMs = baseMs + (conversation.roles.some((role) => models[role].some(isClaude)) ? claudeMs : 0);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error(`timed out after ${timeoutMs} ms`)), timeoutMs);
  const calls: ModelCallRecord[] = [];
  const handoffs: HandoffTrace[] = [];
  const fullChain: string[] = [];
  let repairTried = false;
  let lastAgent: string = conversation.entry;
  const trace = () => buildTrace(calls, handoffs, startedAt, now(), conversation.dropped(), repairTried);
  // What is reported live comes from the same records as the trace: a turn is what the trace calls an agent.
  const live = new LiveReport(options.onEvent, calls, (upTo) => buildTrace(calls.slice(0, upTo), [], 0, 0, [], false).agents.at(-1));
  /** The call is over: the last agent's turn ends, then the team says what it concluded, or why it could not. */
  const finish = (result: Outcome<T>["result"]): Outcome<T> => {
    live.close();
    live.emit(result.ok ? { type: "agent.answer", agent: lastAgent, answer: conversation.answer(result.value) } : { type: "agent.unavailable", reason: result.reason });
    return { result, trace: trace() };
  };
  try {
    const deadline = startedAt + timeoutMs;
    const groq = groqProviderFactory(baseMs);
    // A Claude request may take its own limit, but never so long that the Groq models behind it have no time left.
    const claude = claudeProviderFactory({
      ...options.claude,
      timeoutMs: () => {
        const left = Math.min(claudeMs, deadline - now() - Math.min(baseMs, GROQ_RESERVE_MS));
        if (left < MIN_CLAUDE_MS) throw new ClaudeError("there is no time left in this call to ask claude");
        return left;
      },
      signal: controller.signal,
      now
    });
    const chainOptions = {
      models,
      providerFor: options.providerFor ?? ((model: string) => (isClaude(model) ? claude(model) : groq(model))),
      cooldowns: options.cooldowns ?? new Map<string, number>(),
      signal: controller.signal,
      now,
      calls,
      report: live,
      deadline,
      sleep: options.sleep ?? realSleep,
      maxRequests: options.maxRequests ?? MAX_REQUESTS,
      // Claude reads the wider input; every other model, and Claude's fallbacks, keep the small one.
      ...(conversation.wideInput === undefined
        ? {}
        : {
            requestFor: (model: string, request: ModelRequest): ModelRequest =>
              !isClaude(model) ? request : { ...request, messages: request.messages.map((m) => (m.role === "user" && textOf(m.content) === conversation.input ? { ...m, content: conversation.wideInput! } : m)) }
          })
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
      lastAgent = output.agentId;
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
    if (!interpreted.ok) {
      // The start of the answer, so the next failure can be understood from the log alone.
      const began = scrub(final.content.replace(/\s+/g, " ").trim(), 100_000).slice(0, 160);
      return finish({ ok: false, reason: `no valid answer after one repair try: ${interpreted.error}${began === "" ? "" : `; the answer began: ${began}`}` });
    }
    return finish({ ok: true, value: interpreted.value });
  } catch (error) {
    const timedOut = controller.signal.aborted;
    const reason = findCap(error) ? `the request cap was reached (${options.maxRequests ?? MAX_REQUESTS} model requests) without a usable answer` : timedOut ? `timed out after ${timeoutMs} ms` : scrub(error instanceof Error ? error.message : String(error));
    return finish({ ok: false, reason });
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
      answer: (value) => (value.kind === "work_order" ? { kind: "work_order", approach: firstSentence(value.order.approach) } : { kind: "needs_person", reason: value.reason }),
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
    // A hand-off needs a retry left, and a planner and engineer that can answer (see `allowHandoff`).
    const retryLeft = input.attemptsUsed < input.maxAttempts && options.allowHandoff !== false && input.allowHandoff !== false;
    const claudeVerifies = ({ ...DEFAULT_MODELS, ...options.models } as Record<AgentRole, string[]>).verifier.some((model) => vendorOf(model) === CLAUDE_VENDOR);
    const outcome = await converse<Reviewed>(options, {
      entry: "verifier",
      roles: ["verifier", "planner", "engineer"],
      input: renderReviewInput(input, { handoff: retryLeft }),
      ...(claudeVerifies ? { wideInput: renderReviewInput(input, { handoff: retryLeft, wide: true }) } : {}),
      retryLeft,
      dropped: () => dropped,
      answer: (value) => (value.kind === "rework" ? { kind: "rework", approach: firstSentence(value.order.approach) } : { kind: value.kind, reasons: value.reasons }),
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
