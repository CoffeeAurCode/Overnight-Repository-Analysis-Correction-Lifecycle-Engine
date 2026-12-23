// `claude-code:<model>`: a model provider that asks the locally installed, signed-in `claude` program
// (the developer's Claude plan) instead of an API. One `claude -p` process per request, the prompt on
// stdin, the answer as JSON on stdout. Omega's own provider contract is kept, so the chain in models.ts
// can fall back from it to Groq like from any other model.
//
// Three things are deliberate:
// - The login is never touched. The program finds its own; O.R.A.C.L.E only takes the API keys and the
//   run's tokens out of the child's environment (an API key would make it bill the key, not the plan).
// - `claude -p` has no `omega_handoff` tool. The reply schema carries the choice instead (answer or hand
//   off), and this file turns a handoff choice into an `omega_handoff` tool call, so Omega itself still
//   routes Verifier -> Planner. When the request offers no handoff tool, the schema cannot express one.
// - Every failure is an error thrown from `generate`: a usage limit, a login problem, a missing program, a
//   non-zero exit, unreadable output, a timeout. Nothing is retried here; the chain goes on to the next model.

import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Message, ModelProvider, ModelRequest, ModelResponse, ToolCall } from "@future-agi/omega-core";
import { isObject } from "../util/json.ts";
import { run as runProcess, type RunOptions, type RunResult } from "../util/proc.ts";
import { extractJson } from "./answers.ts";
import { scrub } from "./models.ts";

export const CLAUDE_VENDOR = "claude-code";
export const DEFAULT_CLAUDE_COMMAND = "claude";
/** One Claude request's own time limit. The agent team's call limit is widened by it (see team.ts). */
export const DEFAULT_CLAUDE_TIMEOUT_MS = 180_000;

/** Secrets the claude program has no use for. The first two would make it bill an API key instead of the plan. */
export const CLAUDE_HIDDEN_ENV = ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "SONAR_TOKEN", "GITHUB_TOKEN", "GH_TOKEN", "GROQ_API_KEY"] as const;

const MINUTE_MS = 60_000;
/** How long a usage limit rests Claude when the message gives no reset time that can be read reliably. */
export const LIMIT_REST_MS = 30 * MINUTE_MS;
/** A reset time further away than this is not believed. */
const MAX_RESET_MS = 8 * 24 * 60 * MINUTE_MS;

export type Runner = (command: string, args: readonly string[], options: RunOptions) => Promise<RunResult>;

export interface ClaudeOptions {
  /** The program, default `claude`. Tests point it at node and put a fake script in `args`. */
  command?: string;
  /** Arguments that come before the real ones (for the fake script). */
  args?: readonly string[];
  /** The environment the child is derived from. Default: this process's. */
  env?: NodeJS.ProcessEnv;
  /** The limit of one request in ms, or a function that says it when the request starts (it may throw a ClaudeError when there is no time). Default 180 s. */
  timeoutMs?: number | (() => number);
  /** Ends the child's whole process tree when it fires, besides the request's own signal. */
  signal?: AbortSignal;
  now?: () => number;
  /** Where the empty working folders are made. Default: the system's temporary folder. */
  tmpRoot?: string;
  /** Starts the program. Default: `run` from util/proc.ts. Tests may inject a stand-in. */
  runner?: Runner;
}

/** A failed Claude call. `restMs` tells the chain how long Claude should rest afterwards (see restFor). */
export class ClaudeError extends Error {
  readonly restMs: number;
  constructor(message: string, restMs = 0) {
    super(message);
    this.name = "ClaudeError";
    this.restMs = restMs;
  }
}

const hidden = new Set<string>(CLAUDE_HIDDEN_ENV);

/** The child's environment: the run's, without the secrets (the name match ignores case, as Windows does). */
export function claudeEnv(base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(base).filter(([name]) => !hidden.has(name.toUpperCase())));
}

// ---------------------------------------------------------------------------------------- Schema

type Schema = Record<string, unknown>;

const words = (description: string): Schema => ({ type: "string", description });

/** What a version of the code does in the three cases a reviewer must compare. */
const behaviour = (which: "old" | "new"): Schema => ({
  type: "object",
  description: `What the ${which} code does, in a few words per case.`,
  properties: {
    normalCase: words(`What the ${which} code does in the normal case.`),
    onError: words(`What the ${which} code does when an error happens.`),
    onCancelOrStop: words(`What the ${which} code does when the work is cancelled or stopped early.`)
  },
  required: ["normalCase", "onError", "onCancelOrStop"],
  additionalProperties: false
});

/**
 * The questions that made the verifier doubt more of the bad repairs (measured on 20 real ones): what the new
 * code skips that the old code still ran, and whether the rule's problem is gone on every path. These exact
 * words are what was measured; do not reword them.
 */
const SKIPPED_WORK =
  'Find every path on which the new code leaves the function (or loop) earlier than the old code did: a raise, a cancel, a return. For each, name the later statements in the same function that used to run on that path and now do not, and what stays open, running or half done because of it. Write "none" only after checking the rest of the function.';
const REMAINING_RISK = "Whether the problem the rule describes is gone in every case, or only on some paths.";
/** The question about the callers the wide input shows (see wide.ts). */
const CALLERS =
  'For each place shown that calls the changed function: does an error, a cancel or a different return value now reach it that did not before? If so, follow it there: which later statements of the caller are skipped, and what stays open, running or half done? Write "none shown" when no callers are shown.';

/**
 * The reply form. For the verifier the descriptions come first (old code, new code, the callers, the work the
 * new code skips, the risk that remains) and the verdict comes last, so it follows from them. The verdict is
 * the one field that says what the verifier decided: `confirm` or `doubt`, and `handoff` when one is offered.
 * `targets` is undefined when no handoff is offered: the form then has no handoff field at all.
 */
export function replySchema(agentId: string, targets: readonly string[] | undefined): Schema {
  const verdict = agentId === "verifier";
  const properties: Schema = verdict
    ? {
        oldCode: behaviour("old"),
        newCode: behaviour("new"),
        callers: words(CALLERS),
        skippedWork: words(SKIPPED_WORK),
        remainingRisk: words(REMAINING_RISK),
        reasons: { type: "array", items: { type: "string" }, description: 'Concrete reasons; at least one for a "doubt".' },
        ...(targets ? { handoff: handoffField(targets, 'Only with the verdict "handoff"') } : {}),
        verdict: {
          type: "string",
          enum: targets ? ["confirm", "doubt", "handoff"] : ["confirm", "doubt"],
          description: `Your verdict, last, which follows from the descriptions above.${targets ? ' Use "handoff" to hand off as the instructions say.' : ""}`
        }
      }
    : {
        ...(targets ? { decision: { type: "string", enum: ["answer", "handoff"], description: 'Use "answer" to give your answer, "handoff" to hand off.' } } : {}),
        answer: words("Your answer, exactly as your instructions say.")
      };
  if (targets && !verdict) properties.handoff = handoffField(targets, 'Only with decision "handoff"');
  const required = verdict ? ["oldCode", "newCode", "callers", "skippedWork", "remainingRisk", "reasons", "verdict"] : targets ? ["decision"] : ["answer"];
  return { type: "object", properties, required, additionalProperties: false };
}

function handoffField(targets: readonly string[], when: string): Schema {
  return {
    type: "object",
    description: `${when}: who takes over, and your message for them.`,
    properties: { agent: targets.length > 0 ? { type: "string", enum: [...targets] } : { type: "string" }, reason: words("Your message for the next agent.") },
    required: ["agent", "reason"],
    additionalProperties: false
  };
}

/** The part of the system prompt that explains the reply form: `claude -p` has no omega_handoff tool. */
function guide(agentId: string, targets: readonly string[] | undefined): string {
  const lines = ["", "How to reply: you answer through a structured form, not through tools."];
  if (agentId === "verifier") {
    lines.push(
      "First describe, in a few words each, what the old code and the new code do in the normal case, on an error, and when the work is cancelled or stopped early. " +
        "Then, for each place shown that calls a changed function, say in the callers field whether an error, a cancel or a different return value now reaches it, and what that caller then skips. " +
        "Then follow each early exit of the new code through the rest of the function and say which work is skipped that used to run. " +
        "A rule asking for an error to be passed on does not make skipped cleanup acceptable: if closing, releasing or stopping something is now skipped, doubt. " +
        "Your verdict must follow from these descriptions. Fill in the fields in the order the form lists them, with the verdict last."
    );
    if (targets) lines.push('The verdict is "confirm" or "doubt", or "handoff" to hand off: then the handoff field of the form is the omega_handoff tool the instructions mention (agent and reason).');
  } else if (targets) {
    lines.push('Set decision to "answer" to answer as your instructions say, or to "handoff" to hand off: the handoff field of the form is the omega_handoff tool the instructions mention (agent and reason).');
  }
  if (!targets) {
    lines.push("Handing off is not possible this time: give your answer.");
  }
  return lines.join("\n");
}

/** The agents the request's omega_handoff tool offers, or undefined when it offers no such tool. */
function handoffTargets(request: ModelRequest): string[] | undefined {
  const tool = request.tools.find((t) => t.name === "omega_handoff");
  if (!tool) return undefined;
  const agent = (tool.inputSchema as { properties?: { agent?: { enum?: unknown } } }).properties?.agent;
  return Array.isArray(agent?.enum) ? agent.enum.filter((id): id is string => typeof id === "string") : [];
}

// ------------------------------------------------------------------------------------- The prompt

const textOf = (content: Message["content"]): string => (typeof content === "string" ? content : content.map((part) => ((part as { text?: unknown }).text as string | undefined) ?? "").join(""));

/** The conversation as one stdin text: the user message as it is, or a labelled transcript when there is more. */
export function promptOf(messages: readonly Message[]): string {
  const turns = messages.filter((m) => m.role !== "system" && m.role !== "developer");
  if (turns.length === 1 && turns[0]!.role === "user") return textOf(turns[0]!.content);
  return turns.map((m) => `[${m.role}${m.name ? ` ${m.name}` : ""}]\n${textOf(m.content)}`).join("\n\n");
}

const systemOf = (messages: readonly Message[]): string => messages.filter((m) => m.role === "system" || m.role === "developer").map((m) => textOf(m.content)).join("\n\n");

// -------------------------------------------------------------------------------------- The output

interface ClaudeOutput {
  is_error?: unknown;
  api_error_status?: unknown;
  result?: unknown;
  structured_output?: unknown;
  usage?: unknown;
  modelUsage?: unknown;
}

function parseOutput(stdout: string): ClaudeOutput | undefined {
  const text = stdout.trim();
  if (text === "") return undefined;
  const candidates = [text, ...text.split(/\r?\n/).reverse()];
  for (const candidate of candidates) {
    try {
      const value: unknown = JSON.parse(candidate);
      if (Array.isArray(value)) {
        const result = [...value].reverse().find((item) => isObject(item) && item.type === "result");
        if (isObject(result)) return result as ClaudeOutput;
      } else if (isObject(value)) return value as ClaudeOutput;
    } catch {
      // try the next shape
    }
  }
  return undefined;
}

/**
 * The reset time a limit message states, when it can be read reliably: a Unix time after a `|` (the
 * classic "usage limit reached|1760000000") or an ISO time with its offset. "resets 3pm" has no date and
 * is not guessed. A time in the past or more than eight days away is not believed.
 */
export function parseResetAt(text: string, now: number): number | undefined {
  const times: number[] = [];
  for (const m of text.matchAll(/\|\s*(\d{13}|\d{10})\b/g)) times.push(m[1]!.length === 13 ? Number(m[1]) : Number(m[1]) * 1000);
  for (const m of text.matchAll(/\b(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2}))/g)) times.push(Date.parse(m[1]!));
  return times.find((t) => Number.isFinite(t) && t > now && t - now <= MAX_RESET_MS);
}

const LIMIT = /usage limit|hit your limit|limit reached|rate.?limit|too many requests|quota|credit balance|out of (?:extra )?usage/i;
const LOGIN = /not (?:logged|signed) in|please run \/?login|\/login|log ?in again|sign in|invalid (?:api key|x-api-key|token)|authenticat|oauth|unauthori[sz]ed|token (?:has )?expired/i;

/** The error for a failed run, from what the program printed. The login's details are never copied into it. */
function failureOf(result: RunResult, out: ClaudeOutput | undefined, now: number, limitMs: number): ClaudeError {
  const status = typeof out?.api_error_status === "number" ? out.api_error_status : undefined;
  const said = [typeof out?.result === "string" ? out.result : "", result.stderr, out ? "" : result.stdout].join("\n").trim();
  if (status === 429 || LIMIT.test(said)) {
    const reset = parseResetAt(said, now);
    return new ClaudeError(reset ? `claude usage limit reached; it resets at ${new Date(reset).toISOString()}` : "claude usage limit reached; resting it for 30 minutes", reset ? Math.max(1000, reset - now) : LIMIT_REST_MS);
  }
  if (status === 401 || status === 403 || LOGIN.test(said)) return new ClaudeError("claude is not signed in (sign in with the claude program itself)");
  const how = result.exitCode !== null && result.exitCode !== 0 ? `exit ${result.exitCode}` : result.signal ? `signal ${result.signal}` : "an error";
  const why = said === "" ? "" : `: ${scrub(said.replace(/\s+/g, " ")).slice(0, 200)}`;
  return new ClaudeError(`claude failed (${how}${status !== undefined ? `, HTTP ${status}` : ""})${why}`, status !== undefined && status >= 500 ? limitMs : 0);
}

const count = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0);

/** The answer the form holds, as the content or tool call Omega expects. */
function responseFrom(agentId: string, reply: Record<string, unknown>, targets: readonly string[] | undefined): Pick<ModelResponse, "content" | "toolCalls"> {
  // The verifier's form has one field for it, the verdict; the other agents' form has a `decision`.
  if (targets && (agentId === "verifier" ? reply.verdict === "handoff" : reply.decision === "handoff")) {
    const handoff = reply.handoff;
    if (!isObject(handoff) || typeof handoff.agent !== "string" || handoff.agent === "") throw new ClaudeError("claude chose a handoff without saying to whom");
    if (targets.length > 0 && !targets.includes(handoff.agent)) throw new ClaudeError(`claude chose a handoff to ${scrub(handoff.agent).slice(0, 60)}, which is not offered`);
    const call: ToolCall = { id: `claude-handoff-${randomUUID()}`, name: "omega_handoff", arguments: { agent: handoff.agent, reason: typeof handoff.reason === "string" ? handoff.reason.slice(0, 4000) : "" } };
    return { content: "", toolCalls: [call] };
  }
  if (agentId !== "verifier") {
    if (typeof reply.answer !== "string") throw new ClaudeError("claude's answer has no answer text");
    return { content: reply.answer };
  }
  // A confirm needs no reasons: a missing or null list is an empty one. A doubt without one is left for parseReview to refuse.
  const reasons = reply.reasons === undefined || reply.reasons === null ? [] : reply.reasons;
  if ((reply.verdict !== "confirm" && reply.verdict !== "doubt") || !Array.isArray(reasons) || reasons.some((r) => typeof r !== "string")) throw new ClaudeError("claude's answer has no usable verdict");
  // The same JSON text the Groq verifier writes, which parseReview reads.
  return { content: JSON.stringify({ verdict: reply.verdict, reasons }) };
}

// ------------------------------------------------------------------------------------- The provider

async function inEmptyFolder<T>(root: string | undefined, use: (dir: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(join(root ?? tmpdir(), "oracle-claude-"));
  try {
    return await use(dir);
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => undefined);
  }
}

/** The provider for one `claude-code:<model>` model. */
export function claudeProvider(model: string, options: ClaudeOptions = {}): ModelProvider {
  const name = model.startsWith(`${CLAUDE_VENDOR}:`) ? model.slice(CLAUDE_VENDOR.length + 1) : model;
  const command = options.command ?? DEFAULT_CLAUDE_COMMAND;
  const runner = options.runner ?? runProcess;
  const now = options.now ?? Date.now;
  return {
    id: `${CLAUDE_VENDOR}:${name}`,
    supports: ["text"],
    requestModel: name,
    async generate(request: ModelRequest): Promise<ModelResponse> {
      const agentId = request.agent.id;
      const targets = handoffTargets(request);
      const limitMs = Math.max(1000, typeof options.timeoutMs === "function" ? options.timeoutMs() : options.timeoutMs ?? DEFAULT_CLAUDE_TIMEOUT_MS);
      const signals = [request.signal, options.signal].filter((s): s is AbortSignal => s !== undefined);
      const signal = signals.length > 1 ? AbortSignal.any(signals) : signals[0];
      const schema = JSON.stringify(replySchema(agentId, targets));
      const args = [...(options.args ?? []), "-p", "--model", name, "--output-format", "json", "--tools", "", "--system-prompt", `${systemOf(request.messages)}\n${guide(agentId, targets)}`, "--json-schema", schema, "--no-session-persistence", "--safe-mode", "--strict-mcp-config"];
      const result = await inEmptyFolder(options.tmpRoot, (cwd) => runner(command, args, { cwd, env: claudeEnv(options.env), input: promptOf(request.messages), timeoutMs: limitMs, killTree: true, ...(signal ? { signal } : {}) }));

      if (result.aborted) throw new ClaudeError("the claude request was cancelled");
      if (result.spawnError) {
        if (/ENOENT|not found/i.test(result.spawnError)) throw new ClaudeError(`the claude program was not found (${command}): install it or set agents.claudeBinary`);
        throw new ClaudeError(`the claude program could not be started: ${scrub(result.spawnError)}`);
      }
      if (result.timedOut) throw new ClaudeError(`claude timed out after ${Math.round(limitMs / 1000)} s; its processes were ended`, 30_000);
      const out = parseOutput(result.stdout);
      if (result.exitCode !== 0 || out?.is_error === true) throw failureOf(result, out, now(), 30_000);
      if (!out) throw new ClaudeError("claude's output could not be read as JSON");

      let reply: unknown = out.structured_output;
      if (!isObject(reply) && typeof out.result === "string") reply = extractJson(out.result);
      if (!isObject(reply)) throw new ClaudeError("claude's output has no structured answer");
      const answer = responseFrom(agentId, reply, targets);

      const usage = isObject(out.usage) ? out.usage : {};
      const inputTokens = count(usage.input_tokens) + count(usage.cache_creation_input_tokens) + count(usage.cache_read_input_tokens);
      const outputTokens = count(usage.output_tokens);
      const answered = isObject(out.modelUsage) ? Object.keys(out.modelUsage).filter((key) => key !== "") : [];
      return {
        ...answer,
        usage: { inputTokens, outputTokens, totalTokens: inputTokens + outputTokens },
        ...(answered.length > 0 ? { metadata: { answeredModel: `${CLAUDE_VENDOR}:${answered.join("+")}` } } : {})
      };
    }
  };
}

export function claudeProviderFactory(options: ClaudeOptions = {}): (model: string) => ModelProvider {
  return (model) => claudeProvider(model, options);
}

// -------------------------------------------------------------------------------------- Preflight

/**
 * Whether the claude program is there and signed in: `--version` and `auth status`, which cost no model
 * request. The account's e-mail and every other detail `auth status` prints are read and dropped.
 */
export async function checkClaude(options: ClaudeOptions = {}): Promise<{ ok: boolean; detail: string }> {
  const command = options.command ?? DEFAULT_CLAUDE_COMMAND;
  const runner = options.runner ?? runProcess;
  const ask = (args: string[]) => inEmptyFolder(options.tmpRoot, (cwd) => runner(command, [...(options.args ?? []), ...args], { cwd, env: claudeEnv(options.env), input: "", timeoutMs: 20_000, killTree: true }));
  const version = await ask(["--version"]);
  if (version.spawnError) return { ok: false, detail: /ENOENT|not found/i.test(version.spawnError) ? `the claude program was not found (${command})` : "the claude program could not be started" };
  if (version.timedOut) return { ok: false, detail: "claude --version did not answer within 20 s" };
  if (version.exitCode !== 0) return { ok: false, detail: `claude --version failed (exit ${version.exitCode ?? version.signal})` };
  const shown = (version.stdout.trim().split(/\r?\n/)[0] ?? "").replace(/[^\w .()+-]/g, "").slice(0, 40).trim();
  const label = shown === "" ? "claude" : shown.toLowerCase().startsWith("claude") ? shown : `claude ${shown}`;
  const status = await ask(["auth", "status"]);
  if (status.timedOut) return { ok: false, detail: `${label}, but claude auth status did not answer within 20 s` };
  const out = parseOutput(status.stdout);
  if (out && typeof (out as { loggedIn?: unknown }).loggedIn === "boolean") {
    return (out as { loggedIn: boolean }).loggedIn ? { ok: true, detail: `${label}, signed in` } : { ok: false, detail: `${label}, but not signed in (sign in with the claude program itself)` };
  }
  return { ok: false, detail: `${label}, but claude auth status gave no readable answer` };
}
