// Stage 04 · Repair. Drives one Tirion headless run (`tirion --prompt`) for one repair attempt.
//
// Tirion edits files in an isolated git worktree and exits. Its exit code, result file and answer
// are recorded as evidence, but they are the repairer's own account: whether the repair is good is
// decided later from the diff, the tests and SonarQube. See the tirion-expert skill for each flag.

import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { OracleConfig, ProviderTier } from "../config.ts";
import type { TirionOutcomeKind } from "../pipeline/decide.ts";
import { isObject, type JsonValue } from "../util/json.ts";
import { envWithout, run, type RunResult } from "../util/proc.ts";

export interface TirionRunRequest {
  worktree: string;
  /** Folder for this attempt's evidence: task.md, schema, result, events, logs. */
  attemptDir: string;
  prompt: string;
  outputSchema: object;
  sessionId: string;
  /** Continue the session a pause or crash cut short instead of starting one. */
  resume?: boolean;
  tier: ProviderTier;
}

export interface TirionRunSummary {
  outcome: TirionOutcomeKind;
  detail?: string;
  exitCode: number | null;
  exitClassification?: string;
  outcomeStatus?: string;
  outcomeReason?: string;
  /** Tirion's own session id (it records the id we pass as an alias, and reports its own). */
  sessionId?: string;
  provider?: string;
  model?: string;
  modelSteps?: number;
  toolCalls?: number;
  tokens?: { input: number; output: number; cachedInput: number };
  /** Tirion's local cost estimate; on a subscription it is covered by the plan. */
  estimatedUsdMicros?: number;
  /** Model requests actually sent to the provider. */
  providerRequests?: number;
  claim?: { summary?: string; filesChanged?: string[]; checksRun?: string[]; fixed?: boolean };
  /** How often this repair was paused and continued in the same session. */
  continued?: number;
  durationMs: number;
}

export function tirionArgs(request: TirionRunRequest, config: OracleConfig["tirion"]): string[] {
  const dir = request.attemptDir;
  const args = [
    "-C", request.worktree,
    "--prompt", `@${join(dir, "task.md")}`,
    "--mode", "build",
    "--access", config.access,
    "--prompt-permission-mode", "fail-on-ask",
    "--shell-sandbox", config.shellSandbox,
    "--max-model-requests", String(request.tier.maxModelRequests ?? config.maxModelRequests),
    "--timeout", String(config.timeoutSec),
    "--session-id", request.sessionId,
    "--build-provider-profile", request.tier.providerProfile,
    "--build-base-model", request.tier.model,
    "--format", "jsonl",
    "--result-file", join(dir, "tirion-result.json"),
    "-o", join(dir, "tirion-answer.md"),
    "--no-memory-auto-save",
    "--quiet"
  ];
  // Reopens the saved session, with everything it had read and changed. If the session was never
  // saved, Tirion starts a new one, which is why the prompt repeats the whole task.
  if (request.resume) args.push("--resume-existing");
  if (request.tier.reasoningEffort) args.push("--reasoning-effort", request.tier.reasoningEffort);
  // Not every provider supports a forced answer schema (Tirion refuses it for claude_code, checked
  // 2026-12-20), so it is opt-in per tier; otherwise the answer's trailing JSON block is parsed.
  if (request.tier.structuredOutput) args.push("--output-schema", `@${join(dir, "output-schema.json")}`);
  return args;
}

const QUOTA_PATTERN = /rate[ _-]?limit|usage[ _-]?limit|quota|\b429\b|too many requests|limit (?:reached|exceeded)|resource[ _-]?exhausted|out of credits|insufficient[ _-]?(?:balance|credits?)|overloaded/i;

const STREAM_FAILURE_PATTERN = /provider stream failed|stopped before it answered|reconnect attempts/i;

/** Maps Tirion's exit code and result record to one outcome. The exit-code contract is in `tirion --help`. */
export function classifyTirion(exitCode: number | null, result: Record<string, unknown> | undefined, stderr: string, timedOut: boolean): { outcome: TirionOutcomeKind; detail?: string } {
  const classification = typeof result?.exit_classification === "string" ? result.exit_classification : undefined;
  const outcome = isObject(result?.outcome) ? result.outcome : undefined;
  const reason = typeof outcome?.reason === "string" ? outcome.reason : undefined;
  const error = typeof result?.error === "string" ? result.error : undefined;
  const text = [reason, classification, error, stderr.slice(-4000)].filter(Boolean).join(" ");
  const detail = (error ?? reason ?? stderr.trim().split(/\r?\n/).filter(Boolean).at(-1) ?? "").slice(0, 300) || undefined;
  const withDetail = (kind: TirionOutcomeKind) => (detail ? { outcome: kind, detail } : { outcome: kind });

  if (exitCode === 0 && (classification === undefined || classification === "success")) return { outcome: "success" };
  // Refused before any model request with a setup message (unsupported flag for the provider,
  // unknown model, not signed in): the tier is misconfigured, the repair itself never started.
  if (result?.model_steps === 0 && error && /(?:^cli:)|(?:not supported|unknown (?:model|provider)|not configured|not signed in|sign in|no credentials)/i.test(error)) {
    return withDetail("config_error");
  }
  if (classification === "structured_output_invalid") return withDetail("invalid_output");
  // The provider connection died mid-turn (seen with claude_code when a tool call ran for minutes):
  // an outage, not a failed repair (run 1, 2026-12-20).
  if (STREAM_FAILURE_PATTERN.test(text)) return withDetail("provider_unavailable");
  if (exitCode === 75 || classification === "connection_lost") return QUOTA_PATTERN.test(text) ? withDetail("quota") : withDetail("provider_unavailable");
  if (classification === "budget_cap" || QUOTA_PATTERN.test(text)) return withDetail("quota");
  if (classification === "permission_fail") return withDetail("permission_denied");
  if (reason === "step_limit") return withDetail("step_limit");
  // Tirion's own completion check gave up (e.g. a suite with pre-existing failures it cannot make
  // green). Whatever it changed is still verified independently.
  if (reason === "recovery_exhausted" || classification === "incomplete") return withDetail("incomplete");
  if (timedOut || exitCode === 143 || exitCode === 130 || classification === "cancelled") return withDetail("timeout");
  if (exitCode === 2 || exitCode === 3) return withDetail("config_error");
  if (exitCode === null) return { outcome: "failed", detail: detail ?? "tirion could not be started" };
  return withDetail("failed");
}

export function summariseResult(result: Record<string, unknown> | undefined): Omit<TirionRunSummary, "outcome" | "exitCode" | "durationMs" | "detail"> {
  if (!result) return {};
  const outcome = isObject(result.outcome) ? result.outcome : {};
  const usage = isObject(result.usage) ? result.usage : {};
  const session = isObject(usage.session) ? usage.session : isObject(usage.turn) ? usage.turn : {};
  const tools = isObject(result.tools) ? result.tools : {};
  const structured = isObject(result.structured_output)
    ? result.structured_output
    : typeof result.final_text === "string"
      ? trailingJson(result.final_text)
      : undefined;
  const num = (v: unknown) => (typeof v === "number" ? v : undefined);
  const out: Omit<TirionRunSummary, "outcome" | "exitCode" | "durationMs" | "detail"> = {};
  if (typeof result.exit_classification === "string") out.exitClassification = result.exit_classification;
  if (typeof outcome.status === "string") out.outcomeStatus = outcome.status;
  if (typeof outcome.reason === "string") out.outcomeReason = outcome.reason;
  if (typeof result.session_id === "string") out.sessionId = result.session_id;
  if (typeof result.provider === "string") out.provider = result.provider;
  if (typeof result.effective_model === "string") out.model = result.effective_model;
  if (num(result.model_steps) !== undefined) out.modelSteps = num(result.model_steps)!;
  if (num(tools.calls) !== undefined) out.toolCalls = num(tools.calls)!;
  if (num(session.input_tokens) !== undefined) {
    out.tokens = { input: num(session.input_tokens) ?? 0, output: num(session.output_tokens) ?? 0, cachedInput: num(session.cached_input_tokens) ?? 0 };
  }
  if (num(session.estimated_usd_micros) !== undefined) out.estimatedUsdMicros = num(session.estimated_usd_micros)!;
  const attempts = num(session.provider_request_attempts) ?? (Array.isArray(session.provider_requests) ? session.provider_requests.length : undefined);
  if (attempts !== undefined) out.providerRequests = attempts;
  if (structured) {
    out.claim = {
      ...(typeof structured.summary === "string" ? { summary: structured.summary } : {}),
      ...(Array.isArray(structured.files_changed) ? { filesChanged: structured.files_changed.filter((f): f is string => typeof f === "string") } : {}),
      ...(Array.isArray(structured.checks_run) ? { checksRun: structured.checks_run.filter((f): f is string => typeof f === "string") } : {}),
      ...(typeof structured.fixed === "boolean" ? { fixed: structured.fixed } : {})
    };
  }
  return out;
}

/** The last ```json fenced block in an answer (else a final line-starting {...}), if it parses to an object. */
export function trailingJson(text: string): Record<string, unknown> | undefined {
  const fenced = [...text.matchAll(/```(?:json)?[ \t]*\r?\n([\s\S]*?)```/g)].map((m) => m[1]!).reverse();
  const lastBrace = text.lastIndexOf("\n{");
  const bare = lastBrace >= 0 ? [text.slice(lastBrace + 1)] : text.trimStart().startsWith("{") ? [text] : [];
  for (const candidate of [...fenced, ...bare]) {
    try {
      const parsed = JSON.parse(candidate.trim()) as unknown;
      if (isObject(parsed)) return parsed;
    } catch {
      // not JSON; try the next candidate
    }
  }
  return undefined;
}

export type TirionRunner = (command: string, args: string[], options: Parameters<typeof run>[2]) => Promise<RunResult>;

export async function runTirion(request: TirionRunRequest, config: OracleConfig["tirion"], runner: TirionRunner = run): Promise<TirionRunSummary> {
  const dir = request.attemptDir;
  const continued = request.resume ? keepEarlierPart(dir) : 0;
  writeFileSync(join(dir, "task.md"), request.resume ? continuePrompt(request.prompt) : request.prompt, "utf8");
  writeFileSync(join(dir, "output-schema.json"), JSON.stringify(request.outputSchema, null, 2), "utf8");
  const resultFile = join(dir, "tirion-result.json");
  const args = tirionArgs(request, config);
  writeFileSync(join(dir, "tirion-command.json"), JSON.stringify({ command: config.binary, args }, null, 2), "utf8");
  const proc = await runner(config.binary, args, {
    cwd: request.worktree,
    env: envWithout(config.hiddenEnv),
    // Tirion enforces --timeout itself and still writes its result; this outer limit is a backstop.
    timeoutMs: (config.timeoutSec + 120) * 1000,
    stdoutFile: join(dir, "tirion-events.jsonl"),
    stderrFile: join(dir, "tirion-stderr.log")
  });
  let result: Record<string, unknown> | undefined;
  if (existsSync(resultFile)) {
    try {
      const parsed = JSON.parse(readFileSync(resultFile, "utf8")) as JsonValue;
      if (isObject(parsed)) result = parsed;
    } catch {
      result = undefined;
    }
  }
  // The old session can be unusable (still marked as open elsewhere, say). Nothing was sent then, so
  // the same task starts in a new session; the edits made before the pause are still in the files.
  if (request.resume && proc.exitCode !== 0 && !result?.model_steps) {
    return runTirion({ ...request, resume: false, prompt: continuePrompt(request.prompt), sessionId: `${request.sessionId.slice(0, 120)}-r${continued}` }, config, runner).then((r) => ({ ...r, continued }));
  }
  const { outcome, detail } = classifyTirion(proc.exitCode, result, proc.spawnError ?? proc.stderr, proc.timedOut);
  return {
    outcome,
    ...(detail ? { detail } : {}),
    exitCode: proc.exitCode,
    durationMs: proc.durationMs,
    ...(continued ? { continued } : {}),
    ...summariseResult(result)
  };
}

/** Sets the files of the part before a pause aside (they are evidence); returns which part this was. */
function keepEarlierPart(dir: string): number {
  let part = 1;
  while (existsSync(join(dir, `before-pause-${part}-tirion-events.jsonl`))) part += 1;
  for (const name of ["task.md", "tirion-command.json", "tirion-events.jsonl", "tirion-stderr.log", "tirion-result.json", "tirion-answer.md"]) {
    if (existsSync(join(dir, name))) renameSync(join(dir, name), join(dir, `before-pause-${part}-${name}`));
  }
  return part;
}

export function continuePrompt(task: string): string {
  return `You were paused in the middle of this task and are now resumed. Every edit you made before the pause is still in the files.

Carry on from exactly where you stopped. Do not start over and do not redo finished edits. If you were in the middle of an edit, read that file again first to see what is there.

The task, unchanged:

${task}`;
}

/** `tirion --version`, for the run's environment record. */
export async function tirionVersion(binary: string): Promise<string | undefined> {
  const result = await run(binary, ["--version"], { timeoutMs: 30_000 });
  return result.exitCode === 0 ? result.stdout.trim() : undefined;
}
