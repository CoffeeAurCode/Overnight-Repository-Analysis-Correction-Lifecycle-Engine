// The agent team inside the real night: what triage and review change, and what they never may.
// Everything runs offline: the team is a stand-in on `ports.team`, like Tirion and SonarQube.

import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { teamUnavailable, type PrepareResult, type RepairFinding, type ReviewInput, type ReviewResult } from "../src/agents/index.ts";
import { verifyLedger } from "../src/evidence/ledger.ts";
import { checkAgentTeam, startRun } from "../src/run/driver.ts";
import { realPorts, type Ports } from "../src/run/ports.ts";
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
  world.ports.team = team;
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

test("unavailable: the same outcome as a run without the team, and the reason is logged", { timeout: 180_000 }, async () => {
  const withTeam = await night({ maxRepairs: 3, script: { "ISSUE-B": ["break", "fix"] } });
  const without = await night({ maxRepairs: 3, script: { "ISSUE-B": ["break", "fix"] }, agentsEnabled: false });
  const outcome = (r: typeof withTeam) => Object.values(r.state.issues).map((i) => [i.issueKey, i.status, i.attempts.map((x) => [x.decision?.verdict, x.counted])]);
  assert.deepEqual(outcome(withTeam), outcome(without));
  assert.equal(withTeam.world.calls.prs.length, without.world.calls.prs.length);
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
