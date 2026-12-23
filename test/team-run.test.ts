// The agent team inside the real night: what triage and review change, and what they never may.
// Everything runs offline: the team is a stand-in on `ports.team`, like Tirion and SonarQube.

import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { ModelProvider, ModelResponse } from "@future-agi/omega-core";
import { teamUnavailable, type PrepareResult, type RepairFinding, type ReviewInput, type ReviewResult } from "../src/agents/index.ts";
import type { OracleConfig } from "../src/config.ts";
import { verifyLedger } from "../src/evidence/ledger.ts";
import { checkAgentTeam, startRun } from "../src/run/driver.ts";
import { realPorts, type Ports } from "../src/run/ports.ts";
import type { RecordedDecision } from "../src/run/state.ts";
import type { SonarClient } from "../src/sonar/client.ts";
import { createRepo, makeWorld, worldConfig, type Behaviour } from "./helpers/world.ts";
import { FORWARD_HANDOFFS, ORDER, OTHER_ORDER, traceOf } from "./helpers/team.ts";

const events = (runDir: string) => readFileSync(join(runDir, "events.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as { type: string; data: Record<string, unknown> });

interface Night {
  prepare?: (finding: RepairFinding, n: number) => PrepareResult;
  review?: (input: ReviewInput, n: number) => ReviewResult;
  script?: Record<string, Behaviour[]>;
  maxRepairs?: number;
  agentsEnabled?: boolean;
  /** The team itself, built once the config is known (the real team on scripted models, or a stand-in that reports). Replaces `prepare` and `review`. */
  team?: (config: OracleConfig) => Ports["team"];
}

/** A whole run with the team scripted by `prepare` and `review`; by default one issue (ISSUE-A) is attempted. */
async function night(options: Night = {}) {
  const dir = mkdtempSync(join(tmpdir(), "oracle-team-"));
  const repo = createRepo(dir);
  const base = worldConfig(dir, repo, { maxRepairs: options.maxRepairs ?? 1 });
  const config = options.agentsEnabled === false ? { ...base, agents: { ...base.agents, enabled: false } } : base;
  const world = makeWorld(options.script ?? {});
  const prepared: RepairFinding[] = [];
  const reviewed: ReviewInput[] = [];
  const team: Ports["team"] = {
    prepare: async (finding) => {
      prepared.push(finding);
      return options.prepare ? options.prepare(finding, prepared.length) : teamUnavailable("scripted: unavailable");
    },
    review: async (input) => {
      reviewed.push(input);
      return options.review ? options.review(input, reviewed.length) : teamUnavailable("scripted: unavailable");
    }
  };
  world.ports.team = options.team ? options.team(config) : team;
  const { runDir, state } = await startRun({ config, ports: world.ports, skipPreflight: true, handleSignals: false, print: () => undefined, observe: { console: null } });
  return { dir, world, runDir, state, log: events(runDir), prepared, reviewed };
}

const workOrder = (trace = traceOf(["scout", "planner", "engineer"], FORWARD_HANDOFFS)): PrepareResult => ({ kind: "work_order", order: ORDER, trace });
const confirm = (): ReviewResult => ({ kind: "confirm", reasons: [], trace: traceOf(["verifier"]) });

test("a work order reaches Tirion's prompt below the bounds and criteria, and the verifier gets the real evidence", { timeout: 120_000 }, async () => {
  const { state, world, prepared, reviewed, runDir } = await night({ prepare: () => workOrder(), review: () => confirm() });
  const a = state.issues["ISSUE-A"]!;
  assert.equal(a.status, "verified");
  const prompt = readFileSync(join(a.attempts[0]!.evidenceDir, "task.md"), "utf8");
  assert.ok(prompt.includes("## Work order from the planning team"));
  assert.ok(prompt.includes(ORDER.approach) && prompt.includes("do not change the signature of area"));
  assert.ok(prompt.indexOf("## Bounds") < prompt.indexOf("## Work order from the planning team"));
  assert.ok(prompt.indexOf("## Acceptance criteria") < prompt.indexOf("## Work order from the planning team"));
  assert.match(prompt, /bounds and the acceptance criteria above stay as they are and win on any conflict/);
  assert.equal(prepared.length, 1);
  assert.ok(prepared[0]!.code.length > 0, "the Scout is shown the code around the issue");
  // The reviewer saw the diff that was really made, and the real test and SonarQube evidence.
  assert.equal(reviewed.length, 1);
  assert.match(reviewed[0]!.diff, /# fixed/);
  assert.deepEqual(reviewed[0]!.order, ORDER);
  assert.equal(reviewed[0]!.tests?.configured, true);
  assert.equal(reviewed[0]!.sonar?.targetFixed, true);
  assert.deepEqual([reviewed[0]!.attemptsUsed, reviewed[0]!.maxAttempts], [1, 2]);
  // Both sayings are recorded: the policy's and the team's.
  const decision = a.attempts[0]!.decision;
  assert.equal(decision?.verdict, "accept");
  assert.equal(decision?.policy?.verdict, "accept");
  assert.equal(decision?.review?.kind, "confirm");
  assert.equal(world.calls.prs.length, 1);
  assert.equal(verifyLedger(join(runDir, "events.jsonl")).ok, true);
});

test("the Scout sending an issue to a person ends it as escalated: no Tirion, no change, not a failed repair", { timeout: 120_000 }, async () => {
  const { state, world, reviewed, log } = await night({ prepare: () => ({ kind: "needs_person", reason: "this needs a design decision about the API", trace: traceOf(["scout"]) }), review: () => confirm() });
  const a = state.issues["ISSUE-A"]!;
  assert.equal(a.status, "escalated");
  assert.ok(a.finalReasons.some((r) => r.includes("this needs a design decision about the API")));
  assert.equal(world.calls.tirion.length, 0, "Tirion is not called");
  assert.equal(reviewed.length, 0);
  assert.deepEqual(world.testRuns.filter((r) => r.label === "repair"), [], "no repair tests");
  assert.deepEqual([world.calls.pushes.length, world.calls.prs.length], [0, 0]);
  assert.equal(a.attempts.length, 1);
  assert.equal(a.attempts[0]!.counted, false, "it does not count as a failed repair");
  assert.equal(a.attempts[0]!.commit, undefined);
  assert.equal(a.attempts[0]!.decision?.verdict, "escalate");
  const steps = log.filter((e) => e.type === "attempt.step" && e.data.issue === "ISSUE-A");
  const skipped = steps.filter((e) => e.data.skipped).map((e) => e.data.step);
  assert.deepEqual(skipped, ["plan", "repair", "diff", "scope", "tests", "verify", "review", "commit", "push", "pr"]);
  assert.equal(steps.find((e) => e.data.step === "triage")?.data.kind, "needs_person");
});

for (const kind of ["doubt", "rework"] as const) {
  test(`a repair that passes every check but is doubted (${kind}) is escalated: no commit, no push, no pull request`, { timeout: 120_000 }, async () => {
    const review = (): ReviewResult => (kind === "doubt" ? { kind: "doubt", reasons: ["the early return hides an error"], trace: traceOf(["verifier"]) } : { kind: "rework", order: OTHER_ORDER, trace: traceOf(["verifier", "planner", "engineer"]) });
    const { state, world } = await night({ prepare: () => workOrder(), review });
    const a = state.issues["ISSUE-A"]!;
    assert.equal(a.status, "escalated");
    assert.equal(a.attempts.length, 1, "an escalation is final: no second attempt");
    assert.equal(a.attempts[0]!.decision?.policy?.verdict, "accept", "the fixed policy was happy");
    assert.equal(a.attempts[0]!.decision?.verdict, "escalate", "the final verdict is stricter");
    assert.equal(a.attempts[0]!.decision?.review?.kind, kind);
    assert.equal(a.attempts[0]!.commit, undefined);
    assert.deepEqual([world.calls.pushes.length, world.calls.prs.length], [0, 0]);
    if (kind === "doubt") assert.ok(a.finalReasons.some((r) => r.includes("the early return hides an error")));
  });
}

test("a failed repair that the reviewer confirms is still not accepted", { timeout: 120_000 }, async () => {
  const { state, world } = await night({ script: { "ISSUE-A": ["break"] }, prepare: () => workOrder(), review: () => confirm() });
  const a = state.issues["ISSUE-A"]!;
  assert.deepEqual(a.attempts.map((x) => [x.decision?.verdict, x.decision?.policy?.verdict, x.decision?.review?.kind]), [["retry", "retry", "confirm"], ["reject", "reject", "confirm"]]);
  assert.equal(a.status, "rejected");
  assert.deepEqual([world.calls.pushes.length, world.calls.prs.length], [0, 0]);
});

test("rework: attempt 2 gets the verifier's new order and the planning team is not asked again", { timeout: 120_000 }, async () => {
  const { state, world, prepared, reviewed, log } = await night({
    script: { "ISSUE-A": ["break", "fix"] },
    prepare: () => workOrder(),
    review: (_input, n) => (n === 1 ? { kind: "rework", order: OTHER_ORDER, trace: traceOf(["verifier", "planner", "engineer"], [{ from: "verifier", to: "planner", reason: "a test broke" }, { from: "planner", to: "engineer", reason: "change only the marker" }]) } : confirm())
  });
  const a = state.issues["ISSUE-A"]!;
  assert.equal(prepared.length, 1, "triage ran for attempt 1 only");
  assert.equal(a.attempts.length, 2);
  assert.equal(a.attempts[0]!.decision?.verdict, "retry");
  assert.equal(a.attempts[0]!.decision?.review?.kind, "rework");
  const second = readFileSync(join(a.attempts[1]!.evidenceDir, "task.md"), "utf8");
  assert.ok(second.includes(OTHER_ORDER.approach) && !second.includes(ORDER.approach), "attempt 2 is given the new order, not the first one");
  const first = readFileSync(join(a.attempts[0]!.evidenceDir, "task.md"), "utf8");
  assert.ok(first.includes(ORDER.approach));
  assert.deepEqual(a.attempts[1]!.team?.triage?.source, "rework");
  assert.deepEqual(reviewed.map((r) => [r.attemptsUsed, r.order.approach]), [[1, ORDER.approach], [2, OTHER_ORDER.approach]], "the verifier of attempt 2 judges against the order Tirion was given");
  assert.equal(a.status, "verified");
  // Triage of attempt 2 asked no model, so it wrote no agent events.
  assert.equal(log.filter((e) => e.type === "agent.turn" && e.data.step === "triage" && e.data.attempt === 2).length, 0);
});

test("a provider failure gives the verifier nothing to judge, and the next tier reuses the order", { timeout: 120_000 }, async () => {
  const { state, reviewed, prepared } = await night({ script: { "ISSUE-A": ["quota", "fix"] }, prepare: () => workOrder(), review: () => confirm() });
  const a = state.issues["ISSUE-A"]!;
  assert.deepEqual(a.attempts.map((x) => [x.decision?.verdict, x.counted]), [["provider_retry", false], ["accept", true]]);
  assert.equal(reviewed.length, 1, "only the repair that was made is reviewed");
  assert.equal(prepared.length, 1, "the order of the interrupted attempt is not asked for again");
});

test("no diff, no request to the reviewer", { timeout: 120_000 }, async () => {
  const { state, reviewed, log } = await night({ script: { "ISSUE-A": ["nochange"] }, prepare: () => workOrder(), review: () => confirm() });
  assert.equal(reviewed.length, 0);
  assert.equal(state.issues["ISSUE-A"]!.status, "escalated", "no change and the repairer says it cannot fix it: a person decides");
  assert.ok(log.some((e) => e.type === "attempt.step" && e.data.step === "review" && String(e.data.skipped).includes("no change")));
});

test("unavailable: a fix that passed every check waits for a person, a switched-off team accepts by the policy alone, and the reason is logged", { timeout: 180_000 }, async () => {
  const withTeam = await night({ maxRepairs: 3, script: { "ISSUE-B": ["break", "fix"] } });
  const without = await night({ maxRepairs: 3, script: { "ISSUE-B": ["break", "fix"] }, agentsEnabled: false });
  const outcome = (r: typeof withTeam) => Object.values(r.state.issues).map((i) => [i.issueKey, i.status, i.attempts.map((x) => [x.decision?.verdict, x.counted])]);
  const waiting = outcome(without).map(([key, status, attempts]) => [key, status === "verified" ? "escalated" : status, (attempts as unknown[][]).map(([verdict, counted]) => [verdict === "accept" ? "escalate" : verdict, counted])]);
  assert.deepEqual(outcome(withTeam), waiting, "the same run, except that what the policy accepted now waits");
  assert.ok(without.world.calls.prs.length > 0);
  assert.equal(withTeam.world.calls.prs.length, 0, "no pull request without a second opinion");
  assert.equal(withTeam.world.calls.pushes.length, 0);
  for (const item of Object.values(withTeam.state.issues)) {
    const last = item.attempts.at(-1)!.decision!;
    assert.equal(last.policy?.verdict, "accept");
    assert.equal(last.review?.kind, "unavailable");
    assert.match(item.finalReasons.join(" "), /every check passed, but the Verifier gave no opinion \(scripted: unavailable\)/);
  }
  const { underReview } = await import("../src/report/review.ts");
  assert.ok(Object.values(withTeam.state.issues).every(underReview));
  assert.equal(Object.values(without.state.issues).some(underReview), false);
  const finished = withTeam.log.filter((e) => e.type === "attempt.finished" && e.data.verdict === "escalate");
  assert.ok(finished.length > 0 && finished.every((e) => e.data.underReview === true), "the log says so, for the dashboard");
  assert.equal(without.log.some((e) => e.data.underReview === true), false);
  // The report keeps these apart from "Needs human review" and links the patch.
  const md = readFileSync(join(withTeam.runDir, "report.md"), "utf8");
  assert.match(md, /### Fix under review[\s\S]*no pull request was opened[\s\S]*\[`repair\.patch`\]\(<attempts\/ISSUE-A\/a1\/repair\.patch>\)/);
  assert.match(md, /### Needs human review\s+_None\._/);
  assert.match(md, /Fix under review \(every check passed, no second opinion\) \| \*\*3\*\*/);
  const html = readFileSync(join(withTeam.runDir, "report.html"), "utf8");
  assert.match(html, /<h2>Fix under review<\/h2>[\s\S]*href="attempts\/ISSUE-A\/a1\/repair\.patch"/);
  assert.match(html, /<h2>Needs you<\/h2><p class="lead">Nothing got stuck/);
  assert.equal(readFileSync(join(without.runDir, "report.md"), "utf8").includes("Fix under review"), false, "left out when empty");
  assert.equal(readFileSync(join(without.runDir, "report.html"), "utf8").includes("Fix under review"), false);
  const prompt = (r: typeof withTeam) => readFileSync(join(r.state.issues["ISSUE-A"]!.attempts[0]!.evidenceDir, "task.md"), "utf8");
  assert.equal(prompt(withTeam), prompt(without), "Tirion gets the fixed plan, word for word");
  assert.ok(!prompt(withTeam).includes("planning team"));
  const unavailable = withTeam.log.filter((e) => e.type === "agent.unavailable");
  assert.ok(unavailable.length > 0 && unavailable.every((e) => e.data.reason === "scripted: unavailable"));
  assert.deepEqual(without.prepared.length + without.reviewed.length, 0, "a switched-off team is not asked");
  assert.equal(without.log.filter((e) => e.type.startsWith("agent.")).length, 0);
});

test("the agent events match the trace one to one, and no key reaches the log", { timeout: 120_000 }, async () => {
  const secret = ["gsk", "teamrunsecret0123456789"].join("_");
  const saved = process.env.GROQ_API_KEY;
  process.env.GROQ_API_KEY = secret;
  try {
    const prepareTrace = traceOf(["scout", "planner", "engineer"], FORWARD_HANDOFFS);
    const reviewTrace = traceOf(["verifier"]);
    const { runDir, log } = await night({
      prepare: () => workOrder(prepareTrace),
      // Even a provider message that carried the key could not get into the log.
      review: (): ReviewResult => ({ kind: "unavailable", reason: `Groq said: invalid key ${secret}`, trace: reviewTrace })
    });
    const turns = log.filter((e) => e.type === "agent.turn");
    assert.deepEqual(
      turns.map((e) => [e.data.step, e.data.agent, e.data.model, e.data.requests, e.data.totalTokens, e.data.durationMs]),
      [...prepareTrace.agents, ...reviewTrace.agents].map((t, i) => [i < 3 ? "triage" : "review", t.agent, t.model, t.requests, t.totalTokens, t.durationMs])
    );
    assert.deepEqual(
      log.filter((e) => e.type === "agent.handoff").map((e) => [e.data.from, e.data.to, e.data.reason]),
      FORWARD_HANDOFFS.map((h) => [h.from, h.to, h.reason])
    );
    const unavailable = log.filter((e) => e.type === "agent.unavailable");
    assert.equal(unavailable.length, 1);
    assert.match(String(unavailable[0]!.data.reason), /Groq said: invalid key \[redacted\]/);
    assert.equal(readFileSync(join(runDir, "events.jsonl"), "utf8").includes(secret), false);
    assert.equal(JSON.stringify(readFileSync(join(runDir, "state.json"), "utf8")).includes(secret), false);
    assert.equal(verifyLedger(join(runDir, "events.jsonl")).ok, true);
  } finally {
    if (saved === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = saved;
  }
});

// ------------------------------------------------------------------ the real team, reporting live

const usage = { inputTokens: 100, outputTokens: 20, totalTokens: 120 };
const say = (content: string): ModelResponse => ({ content, usage });
const handTo = (to: string, reason: string): ModelResponse => ({ content: "", toolCalls: [{ id: `call-${to}`, name: "omega_handoff", arguments: { agent: to, reason } }], usage });
const CONFIRM = '{"verdict":"confirm","reasons":[]}';
const limited = (text = "429 Too Many Requests: rate limit reached") => Object.assign(new Error(text), { status: 429 });

/** The real team (prepareRepair and reviewRepair) on scripted models, behind the real ports. */
const realTeam = (script: (call: { agent: string; model: string }) => ModelResponse) => (config: OracleConfig): Ports["team"] => {
  const providerFor = (model: string): ModelProvider => ({ id: model, supports: ["text"], generate: async (request) => script({ agent: request.agent.id, model }) });
  return realPorts(config, {} as SonarClient, "token", { GROQ_API_KEY: "test-key-0123456789" }, { providerFor }).team;
};
const forward = ({ agent }: { agent: string }): ModelResponse => (agent === "scout" ? handTo("planner", "small local fix") : agent === "planner" ? handTo("engineer", "delete the unused line") : agent === "engineer" ? say(JSON.stringify(ORDER)) : say(CONFIRM));

/** The team's events in the evidence log, one short line each: step, event, who. */
const story = (log: { type: string; data: Record<string, unknown> }[], step?: string) =>
  log
    .filter((e) => e.type.startsWith("agent.") && (!step || e.data.step === step))
    .map((e) => [e.data.step, e.type.slice(6), e.data.agent ?? (e.data.from ? `${e.data.from}>${e.data.to}` : undefined), e.data.kind].filter(Boolean).join(" "));

test("the real team's events are in the evidence log once each, in order, and they reach the report and the pull request", { timeout: 120_000 }, async () => {
  const { state, runDir, log } = await night({
    team: realTeam((call) => {
      if (call.agent === "scout" && call.model === "groq:openai/gpt-oss-20b") throw limited();
      return forward(call);
    })
  });
  assert.deepEqual(story(log), [
    "triage started scout", "triage fallback scout", "triage turn scout", "triage handoff scout>planner",
    "triage started planner", "triage turn planner", "triage handoff planner>engineer",
    "triage started engineer", "triage turn engineer", "triage answer engineer work_order",
    "review started verifier", "review turn verifier", "review answer verifier confirm"
  ]);
  const agent = log.filter((e) => e.type.startsWith("agent."));
  assert.ok(agent.every((e) => e.data.issue === "ISSUE-A" && e.data.attempt === 1));
  const fallback = agent.find((e) => e.type === "agent.fallback")!.data;
  assert.deepEqual([fallback.model, fallback.next], ["groq:openai/gpt-oss-20b", "groq:openai/gpt-oss-120b"]);
  assert.match(String(fallback.reason), /429/);
  assert.equal(agent.find((e) => e.type === "agent.started")!.data.model, "groq:openai/gpt-oss-20b", "the model that was asked first");
  const turns = agent.filter((e) => e.type === "agent.turn");
  assert.equal(turns[0]!.data.model, "groq:openai/gpt-oss-120b", "the model that answered");
  assert.deepEqual(turns[0]!.data.fallbacks, [{ model: "groq:openai/gpt-oss-20b", error: fallback.reason }]);
  assert.deepEqual(agent.find((e) => e.type === "agent.answer")!.data.approach, ORDER.approach);
  // Time order: an agent starts after the one before it ended, and each event is in the log before the next step's.
  const seq = log.map((e) => e.type);
  assert.ok(seq.indexOf("agent.answer") < seq.indexOf("tirion.started"));
  assert.equal(verifyLedger(join(runDir, "events.jsonl")).ok, true);

  // The morning report and the pull request say what the team did, and do not call it proof.
  const a = state.issues["ISSUE-A"]!;
  const report = readFileSync(join(runDir, "report.md"), "utf8");
  assert.match(report, /\*\*Agent team:\*\* Planned by the agent team \(Scout on GPT-OSS 120B, Planner on GPT-OSS 120B, Engineer on GPT-OSS 120B\): Remove the unused variable in area\(\) and nothing else\. The Verifier \(GPT-OSS 120B\) had no objection\./);
  assert.match(report, /not proof that a fix is right/);
  assert.match(readFileSync(join(runDir, "report.html"), "utf8"), /Planned by the agent team[^<]*The Verifier \(GPT-OSS 120B\)/);
  const body = readFileSync(join(a.attempts[0]!.evidenceDir, "pr-body.md"), "utf8");
  assert.match(body, /## The agent team\n\n- Planned by the agent team \(Scout on .*\n- The Verifier \(GPT-OSS 120B\) had no objection/);
  assert.match(body, /not proof that the fix is right/);
  assert.doesNotMatch(body + report, /Verifier (proves|has proven|verified that)/i);
});

test("a rework is reported turn by turn, and the next attempt, which asks no model for its plan, reports no planning", { timeout: 120_000 }, async () => {
  let verifier = 0;
  let engineer = 0;
  const { state, log } = await night({
    script: { "ISSUE-A": ["break", "fix"] },
    team: realTeam((call) => {
      if (call.agent === "verifier") return (verifier += 1) === 1 ? handTo("planner", "a test broke") : say(CONFIRM);
      if (call.agent === "engineer") return say(JSON.stringify((engineer += 1) === 1 ? ORDER : OTHER_ORDER));
      return forward(call);
    })
  });
  assert.equal(state.issues["ISSUE-A"]!.status, "verified");
  const first = log.filter((e) => e.data.attempt === 1 && e.type.startsWith("agent.") && e.data.step === "review");
  assert.deepEqual(story(first), [
    "review started verifier", "review turn verifier", "review handoff verifier>planner",
    "review started planner", "review turn planner", "review handoff planner>engineer",
    "review started engineer", "review turn engineer", "review answer engineer rework"
  ]);
  assert.equal(first.at(-1)!.data.approach, OTHER_ORDER.approach);
  const second = log.filter((e) => e.data.attempt === 2 && e.type.startsWith("agent."));
  assert.deepEqual(story(second), ["review started verifier", "review turn verifier", "review answer verifier confirm"]);
});

test("a doubt is reported with its reasons, and the report shows them for the escalated fix", { timeout: 120_000 }, async () => {
  const { state, runDir, log } = await night({ team: realTeam((call) => (call.agent === "verifier" ? say('{"verdict":"doubt","reasons":["the early return hides an error","no test covers it"]}') : forward(call))) });
  assert.equal(state.issues["ISSUE-A"]!.status, "escalated");
  const answer = log.find((e) => e.type === "agent.answer" && e.data.step === "review")!;
  assert.deepEqual([answer.data.kind, answer.data.reasons], ["doubt", ["the early return hides an error", "no test covers it"]]);
  const report = readFileSync(join(runDir, "report.md"), "utf8");
  assert.match(report, /\*\*Why a person is needed:\*\* The Verifier stopped this: the early return hides an error\.\n  - no test covers it\./);
  assert.match(report, /\*\*Agent team, attempt 1:\*\* Planned by the agent team .* The Verifier \([^)]*\) doubted the fix\./);
  assert.match(readFileSync(join(runDir, "report.html"), "utf8"), /The Verifier stopped this: the early return hides an error\.<\/p><details class="tries">[\s\S]*<li>no test covers it\.<\/li>/);
});

test("the Scout sending an issue to a person is reported as such, and the report names the Scout's model", { timeout: 120_000 }, async () => {
  const { runDir, log } = await night({ team: realTeam(() => say('{"decision":"needs_person","reason":"this needs a design decision"}')) });
  assert.deepEqual(story(log), ["triage started scout", "triage turn scout", "triage answer scout needs_person"]);
  assert.match(readFileSync(join(runDir, "report.md"), "utf8"), /The Scout stopped this: this needs a design decision\.[\s\S]*The Scout \(GPT-OSS 20B\) said a person should look at this\./);
});

test("unavailable is reported once with a scrubbed reason, whether the models failed or all of them were resting", { timeout: 120_000 }, async () => {
  const secret = ["gsk", "liveunavailable0123456789"].join("_");
  const saved = process.env.GROQ_API_KEY;
  process.env.GROQ_API_KEY = secret;
  try {
    const { runDir, log } = await night({
      team: realTeam(() => {
        throw limited(`429 rate limit for key ${secret}`);
      })
    });
    assert.deepEqual(story(log), [
      "triage started scout", "triage fallback scout", "triage fallback scout", "triage fallback scout", "triage turn scout", "triage unavailable",
      // every model rests after its 429: the verifier has nobody to ask, so nothing starts
      "review unavailable"
    ]);
    const fallbacks = log.filter((e) => e.type === "agent.fallback");
    assert.deepEqual(fallbacks.map((e) => e.data.next), ["groq:openai/gpt-oss-120b", "groq:qwen/qwen3.8-27b", undefined]);
    assert.ok(fallbacks.every((e) => String(e.data.reason).includes("[redacted]")));
    assert.equal(readFileSync(join(runDir, "events.jsonl"), "utf8").includes(secret), false);
    assert.equal(verifyLedger(join(runDir, "events.jsonl")).ok, true);
  } finally {
    if (saved === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = saved;
  }
});

test("whatever a team did not report while it ran is written from its trace afterwards, and nothing twice", { timeout: 120_000 }, async () => {
  const trace = traceOf(["scout", "planner", "engineer"], FORWARD_HANDOFFS);
  const { log } = await night({
    team: () => ({
      // A team that reported only the Scout's turn before it gave its result.
      prepare: async (_finding, onEvent) => {
        await onEvent?.({ type: "agent.turn", turn: trace.agents[0]! });
        return { kind: "work_order", order: ORDER, trace };
      },
      review: async () => confirm()
    })
  });
  assert.deepEqual(story(log, "triage"), ["triage turn scout", "triage turn planner", "triage turn engineer", "triage handoff scout>planner", "triage handoff planner>engineer"]);
  assert.equal(log.filter((e) => e.type === "agent.turn" && e.data.step === "triage").length, 3);
});

test("without GROQ_API_KEY the real team ports say unavailable instead of failing", async () => {
  const config = worldConfig(mkdtempSync(join(tmpdir(), "oracle-team-cfg-")), "unused");
  const ports = realPorts(config, {} as SonarClient, "token", {});
  const finding = { task: { issueKey: "K", allowedFiles: ["a.py"] }, severity: "LOW", code: [] } as unknown as RepairFinding;
  const prepared = await ports.team.prepare(finding);
  assert.equal(prepared.kind, "unavailable");
  assert.match((prepared as { reason: string }).reason, /GROQ_API_KEY is not set/);
  assert.equal((await ports.team.review({ ...finding, order: ORDER, diff: "x", attemptsUsed: 1, maxAttempts: 2 } as unknown as ReviewInput)).kind, "unavailable");
});

test("preflight check 'agent team' is never fatal, never shows the key, and lists models instead of chatting", async () => {
  const config = worldConfig(mkdtempSync(join(tmpdir(), "oracle-team-cfg-")), "unused");
  const key = "gsk_preflightsecret1234567890";
  const seen: { url: string; auth: string | undefined; signal: boolean }[] = [];
  const fakeFetch = (status: number, body: unknown = { data: [{ id: "a" }, { id: "b" }] }) =>
    (async (url: string | URL | Request, init?: RequestInit) => {
      seen.push({ url: String(url), auth: (init?.headers as Record<string, string> | undefined)?.authorization, signal: init?.signal instanceof AbortSignal });
      return new Response(JSON.stringify(body), { status });
    }) as typeof fetch;

  const none = await checkAgentTeam(config, {}, fakeFetch(200));
  assert.deepEqual([none.ok, none.fatal, seen.length], [false, false, 0], "no key: nothing is sent");

  const good = await checkAgentTeam(config, { GROQ_API_KEY: key }, fakeFetch(200));
  assert.deepEqual([good.name, good.ok, good.fatal], ["agent team", true, false]);
  assert.match(seen[0]!.url, /\/models$/, "the model list, not a chat request");
  assert.equal(seen[0]!.signal, true, "with a time limit");

  const rejected = await checkAgentTeam(config, { GROQ_API_KEY: key }, fakeFetch(401, { error: "bad key" }));
  assert.deepEqual([rejected.ok, rejected.fatal], [false, false]);

  const down = await checkAgentTeam(config, { GROQ_API_KEY: key }, (async () => {
    throw new Error(`connect failed for ${key}`);
  }) as typeof fetch);
  assert.deepEqual([down.ok, down.fatal], [false, false]);
  for (const check of [none, good, rejected, down]) assert.ok(!JSON.stringify(check).includes(key), "the key is never part of a message");

  const off = await checkAgentTeam({ ...config, agents: { ...config.agents, enabled: false } }, { GROQ_API_KEY: key }, fakeFetch(500));
  assert.equal(off.ok, true);
});

test("the verifier is offered a handoff only after a failed check: a retry that is left is not enough", { timeout: 120_000 }, async () => {
  const night3 = await night({ maxRepairs: 2, script: { "ISSUE-A": ["break", "fix"] }, prepare: () => workOrder(), review: () => confirm() });
  const reviewed = night3.reviewed.filter((r) => r.task.issueKey === "ISSUE-A");
  assert.equal(reviewed.length, 2);
  assert.equal(reviewed[0]!.allowHandoff, undefined, "attempt 1 failed a check and a retry is left: the handoff stays as it was");
  assert.equal(reviewed[1]!.allowHandoff, false, "every check passed: confirm or doubt only");
});

test("an old run (a decision with no policy, a verified fix) still renders, and nothing in it is under review", async () => {
  const { underReview, isUnderReview } = await import("../src/report/review.ts");
  const dec = (over: Partial<RecordedDecision> & { verdict: RecordedDecision["verdict"] }): RecordedDecision => ({ failed: [], unchecked: [], reasons: ["x"], ...over });
  assert.equal(isUnderReview(dec({ verdict: "escalate" })), false);
  assert.equal(isUnderReview(dec({ verdict: "escalate", policy: dec({ verdict: "accept" }), review: { kind: "doubt", reasons: ["y"] } })), false);
  assert.equal(isUnderReview(dec({ verdict: "accept", policy: dec({ verdict: "accept" }), review: { kind: "unavailable", reason: "z" } })), false, "an old accept stays accepted");
  assert.equal(isUnderReview(dec({ verdict: "escalate", policy: dec({ verdict: "accept" }), review: { kind: "unavailable", reason: "z" } })), true);
  assert.equal(underReview({ status: "verified", attempts: [] } as never), false);
});
