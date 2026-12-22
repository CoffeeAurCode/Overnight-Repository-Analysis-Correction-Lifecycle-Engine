import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { ProviderTier } from "../src/config.ts";
import { chooseTier, initialProviderState, pacingSeconds, reconcileProviderState, recordTierOutcome } from "../src/repair/providers.ts";
import { classifyTirion, summariseResult, tirionArgs, trailingJson } from "../src/repair/tirion.ts";
import { config } from "./helpers/issues.ts";

const fixture = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8")) as Record<string, unknown>;

// ------------------------------------------------------------------------------------ Tirion

test("a real successful Tirion result (captured 2026-12-20) is read correctly", () => {
  const result = fixture("tirion-result-success.json");
  assert.deepEqual(classifyTirion(0, result, "", false), { outcome: "success" });
  const s = summariseResult(result);
  assert.equal(s.sessionId, "sess_40a00e0864220a49");
  assert.equal(s.provider, "claude_code");
  assert.equal(s.model, "claude-haiku-5-5");
  assert.equal(s.modelSteps, 1);
  assert.equal(s.providerRequests, 1);
  assert.deepEqual(s.tokens, { input: 16659, output: 9, cachedInput: 0 });
  assert.equal(s.toolCalls, 0);
});

test("a real refusal before any model request (unsupported --output-schema) is a configuration error", () => {
  const result = fixture("tirion-result-schema-refused.json");
  const c = classifyTirion(1, result, "error: cli: --output-schema is not supported", false);
  assert.equal(c.outcome, "config_error");
  assert.match(c.detail!, /output-schema is not supported/);
});

test("exit codes and classifications map to outcomes", () => {
  assert.equal(classifyTirion(75, undefined, "provider unreachable after retries", false).outcome, "provider_unavailable");
  assert.equal(classifyTirion(75, undefined, "429 Too Many Requests", false).outcome, "quota");
  assert.equal(classifyTirion(1, { exit_classification: "failure", outcome: { status: "failed" } }, "error: usage limit reached, resets at 03:00", false).outcome, "quota");
  assert.equal(classifyTirion(1, { exit_classification: "permission_fail" }, "", false).outcome, "permission_denied");
  assert.equal(classifyTirion(1, { exit_classification: "incomplete", outcome: { status: "incomplete", reason: "step_limit" } }, "", false).outcome, "step_limit");
  assert.equal(classifyTirion(143, { exit_classification: "cancelled" }, "", false).outcome, "timeout");
  assert.equal(classifyTirion(null, undefined, "", true).outcome, "timeout");
  assert.equal(classifyTirion(3, undefined, "provider profile not found", false).outcome, "config_error");
  assert.equal(classifyTirion(1, { exit_classification: "structured_output_invalid" }, "", false).outcome, "invalid_output");
  assert.equal(classifyTirion(1, { exit_classification: "failure" }, "something broke", false).outcome, "failed");
  assert.equal(classifyTirion(0, { exit_classification: "success" }, "we discussed credit card validation", false).outcome, "success");
  // Seen on the first real run (2026-12-20): the claude_code stream died while a tool ran for minutes.
  assert.equal(classifyTirion(1, { exit_classification: "failure", outcome: { status: "failed" }, error: "provider stream failed: Claude Code stopped before it answered · try again; gave up after 5 reconnect attempts over 24s; try again" }, "", false).outcome, "provider_unavailable");
  // And Tirion's completion check giving up on a suite with pre-existing failures.
  assert.equal(classifyTirion(1, { exit_classification: "incomplete", outcome: { status: "incomplete", reason: "recovery_exhausted" } }, "", false).outcome, "incomplete");
});

test("the repairer's account is read from the answer's trailing JSON block", () => {
  const answer = "I replaced the bare except.\n\n```json\n{\"summary\": \"Catch ValueError only\", \"files_changed\": [\"app/x.py\"], \"checks_run\": [\"pytest\"], \"fixed\": true}\n```\n";
  assert.deepEqual(trailingJson(answer), { summary: "Catch ValueError only", files_changed: ["app/x.py"], checks_run: ["pytest"], fixed: true });
  assert.deepEqual(summariseResult({ final_text: answer }).claim, { summary: "Catch ValueError only", filesChanged: ["app/x.py"], checksRun: ["pytest"], fixed: true });
  assert.equal(trailingJson("no json here"), undefined);
  assert.deepEqual(trailingJson('done\n{"fixed": false}'), { fixed: false });
});

test("the headless invocation is bounded and fails on any permission ask", () => {
  const cfg = config();
  const tier: ProviderTier = { name: "pro", providerProfile: "claude-plan", model: "claude-sonnet-5-5", reasoningEffort: "medium", cooldownMinutes: 30 };
  const args = tirionArgs({ worktree: "/w", attemptDir: "/e", prompt: "", outputSchema: {}, sessionId: "s", tier }, cfg.tirion);
  const flag = (name: string) => args[args.indexOf(name) + 1];
  assert.equal(flag("--mode"), "build");
  assert.equal(flag("--access"), "workspace");
  assert.equal(flag("--prompt-permission-mode"), "fail-on-ask");
  assert.equal(flag("--shell-sandbox"), "required");
  assert.equal(flag("--build-provider-profile"), "claude-plan");
  assert.equal(flag("--build-base-model"), "claude-sonnet-5-5");
  assert.equal(flag("--max-model-requests"), "40");
  assert.equal(flag("--reasoning-effort"), "medium");
  assert.ok(!args.includes("--output-schema"), "claude_code refuses --output-schema, so it is off unless a tier opts in");
  const withSchema = tirionArgs({ worktree: "/w", attemptDir: "/e", prompt: "", outputSchema: {}, sessionId: "s", tier: { ...tier, structuredOutput: true, maxModelRequests: 12 } }, cfg.tirion);
  assert.ok(withSchema.includes("--output-schema"));
  assert.equal(withSchema[withSchema.indexOf("--max-model-requests") + 1], "12");
});

// --------------------------------------------------------------------------------- Providers

const tiers: ProviderTier[] = [
  { name: "pro-sonnet", providerProfile: "claude-plan", model: "claude-sonnet-5-5", cooldownMinutes: 30 },
  { name: "cerebras", providerProfile: "cerebras", model: "gpt-oss-120b", cooldownMinutes: 60, runRequestBudget: 50 }
];
const t0 = new Date("2026-12-20T22:00:00Z");
const at = (minutes: number) => new Date(t0.getTime() + minutes * 60_000);

test("the first usable tier is chosen; a limited tier rests and the next takes over", () => {
  const state = initialProviderState(tiers);
  let choice = chooseTier(tiers, state, t0);
  assert.equal(choice.kind === "tier" && choice.tier.name, "pro-sonnet");
  recordTierOutcome(tiers[0]!, state, "quota", 3, t0);
  choice = chooseTier(tiers, state, at(1));
  assert.equal(choice.kind === "tier" && choice.tier.name, "cerebras");
  assert.equal(chooseTier(tiers, state, at(31)).kind === "tier" && (chooseTier(tiers, state, at(31)) as { tier: ProviderTier }).tier.name, "pro-sonnet");
});

test("cooldowns double on repeated limits, up to 4x, and reset after a success", () => {
  const state = initialProviderState(tiers);
  recordTierOutcome(tiers[0]!, state, "quota", 0, t0);
  assert.equal(state.tiers[0]!.restingUntil, at(30).toISOString());
  recordTierOutcome(tiers[0]!, state, "quota", 0, t0);
  assert.equal(state.tiers[0]!.restingUntil, at(60).toISOString());
  recordTierOutcome(tiers[0]!, state, "quota", 0, t0);
  recordTierOutcome(tiers[0]!, state, "quota", 0, t0);
  assert.equal(state.tiers[0]!.restingUntil, at(120).toISOString());
  recordTierOutcome(tiers[0]!, state, "success", 20, at(200));
  assert.equal(state.tiers[0]!.limitStrikes, 0);
  assert.equal(state.tiers[0]!.restingUntil, undefined);
  assert.equal(state.tiers[0]!.requestsUsed, 20);
});

test("when every tier rests, the answer is to wait until the first one is back", () => {
  const state = initialProviderState(tiers);
  recordTierOutcome(tiers[0]!, state, "quota", 0, t0);
  recordTierOutcome(tiers[1]!, state, "quota", 0, t0);
  const choice = chooseTier(tiers, state, at(5));
  assert.equal(choice.kind, "wait");
  assert.equal(choice.kind === "wait" && choice.until.toISOString(), at(30).toISOString());
});

test("budgets and configuration errors take a tier out; with nothing left the answer is none", () => {
  const state = initialProviderState(tiers);
  recordTierOutcome(tiers[1]!, state, "success", 50, t0);
  recordTierOutcome(tiers[0]!, state, "config_error", 0, t0, "not signed in");
  const choice = chooseTier(tiers, state, t0);
  assert.equal(choice.kind, "none");
  assert.match(choice.kind === "none" ? choice.reason : "", /not signed in.*budget of 50/);
});

test("saved provider state survives tier changes; pacing spreads repairs over the run", () => {
  const saved = initialProviderState(tiers);
  saved.tiers[0]!.requestsUsed = 7;
  const next = reconcileProviderState(saved, [tiers[0]!, { name: "gemini", providerProfile: "google", model: "gemini-3.5-flash-lite", cooldownMinutes: 60 }]);
  assert.deepEqual(next.tiers.map((t) => [t.name, t.requestsUsed]), [["pro-sonnet", 7], ["gemini", 0]]);
  assert.equal(pacingSeconds({ durationHours: 6, maxRepairs: 12, minSecondsBetweenRepairs: 0 }), 900);
  assert.equal(pacingSeconds({ durationHours: 6, maxRepairs: 12, minSecondsBetweenRepairs: 60 }), 60);
});

test("a continued repair reopens the same session, keeps the earlier part's files, and falls back to a new session", async () => {
  const { runTirion } = await import("../src/repair/tirion.ts");
  const fs = await import("node:fs");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const dir = fs.mkdtempSync(join(tmpdir(), "oracle-tirion-"));
  const config = { binary: "tirion", access: "workspace", shellSandbox: "required", maxModelRequests: 40, timeoutSec: 60, hiddenEnv: [], providers: [] } as never;
  const request = { worktree: dir, attemptDir: dir, prompt: "FIX THE THING", outputSchema: {}, sessionId: "s1", resume: true, tier: { name: "pro", providerProfile: "claude-plan", model: "m", cooldownMinutes: 1 } } as never;
  fs.writeFileSync(join(dir, "tirion-events.jsonl"), "old events");
  fs.writeFileSync(join(dir, "tirion-result.json"), '{"exit_classification":"success"}');
  const calls: string[][] = [];
  const reply = (exitCode: number, result?: object) => async (_c: string, args: string[]) => {
    calls.push(args);
    if (result) fs.writeFileSync(join(dir, "tirion-result.json"), JSON.stringify(result));
    return { command: "", args: [], exitCode, signal: null, timedOut: false, stdout: "", stderr: "", durationMs: 5 };
  };
  const ok = await runTirion(request, config, reply(0, { exit_classification: "success", model_steps: 3 }) as never);
  assert.deepEqual([ok.outcome, ok.continued], ["success", 1]);
  assert.ok(calls[0]!.includes("--resume-existing") && calls[0]![calls[0]!.indexOf("--session-id") + 1] === "s1");
  assert.equal(fs.readFileSync(join(dir, "before-pause-1-tirion-events.jsonl"), "utf8"), "old events");
  assert.match(fs.readFileSync(join(dir, "task.md"), "utf8"), /Carry on from exactly where you stopped[\s\S]*FIX THE THING/);

  calls.length = 0;
  let n = 0;
  const second = await runTirion(request, config, ((c: string, args: string[]) => (n++ === 0 ? reply(2) : reply(0, { exit_classification: "success", model_steps: 1 }))(c, args)) as never);
  assert.equal(second.outcome, "success");
  assert.deepEqual(calls.map((a) => [a.includes("--resume-existing"), a[a.indexOf("--session-id") + 1]]), [[true, "s1"], [false, "s1-r2"]]);
});
