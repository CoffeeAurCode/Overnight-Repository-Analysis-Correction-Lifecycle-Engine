// The wording of the reports: plain words for what went wrong, each reason once, "no proof" once. Only the
// shown text is made here; what the run recorded is never changed.

import assert from "node:assert/strict";
import { test } from "node:test";
import { NO_OPINION } from "../src/agents/verdict.ts";
import type { ProviderTier } from "../src/config.ts";
import { renderMarkdown, type ReportInput } from "../src/report/morning.ts";
import { renderHtml } from "../src/report/page.ts";
import { renderPrBody } from "../src/report/pr.ts";
import { teamNotes } from "../src/report/team.ts";
import { modelName, sentence, unsaid } from "../src/report/words.ts";
import type { IssueRecord, RunState, TeamReview } from "../src/run/state.ts";

/** As the 6-hour run recorded it, cut off where the run cut it. */
const RATE_LIMITED =
  'every model failed (groq:openai/gpt-oss-20b: resting after a rate limit; groq:openai/gpt-oss-120b: resting after a rate limit; groq:qwen/qwen3.8-27b: Error: Model provider groq:qwen/qwen3.8-27b failed: 429 {"error":{"message":"Rate limit reached for model `qwen/qwen3.8-27b` in organization `org_[hid';

const VERIFIER = [{ agent: "verifier", model: "claude-code:claude-sonnet-5-5" }];
const DOUBTS = ["The diff swallows the error.", "Cleanup is now skipped.", "No test covers the cancel path", "The sibling swallow at <line 170> is unchanged."];
const SCAN = "the SonarQube analysis of the change could not be completed: the scanner failed (exit 1): [ERROR] ScannerEngine: Error during SonarScanner Engine execution | [ERROR] Bootstrapper: An error occurred";

const count = (text: string, part: string | RegExp) => text.split(part).length - 1;

/** For hostile input of 100,000 characters, which quadratic code takes seconds on. */
function quick<T>(fn: () => T): T {
  const started = performance.now();
  const result = fn();
  const ms = performance.now() - started;
  assert.ok(ms < 500, `took ${Math.round(ms)} ms`);
  return result;
}

test("linear: the punctuation at the end of a reason", () => {
  assert.equal(sentence("a; b;:, ;"), "a; b.");
  const run = ";".repeat(100_000);
  assert.equal(quick(() => sentence(`${run}a`)), `${run}a.`);
});

test("linear: why the Verifier gave no opinion", () => {
  const shown = (rest: string) => unsaid([`${NO_OPINION}${rest}`], new Set())[0];
  const none = "Every check passed, but the Verifier gave no opinion, so a person should look at the fix.";
  assert.equal(shown(" (timed out (twice)), so a person should look at the fix"), "Every check passed, but the Verifier gave no opinion (time ran out), so a person should look at the fix.");
  assert.equal(shown(" (), so a person should look at the fix"), none);
  assert.equal(quick(() => shown("(".repeat(100_000))), none);
});

function issue(key: string, status: IssueRecord["status"], reasons: string[], review?: TeamReview, evidence?: unknown): IssueRecord {
  const verdict = status === "verified" ? "accept" : "escalate";
  const attempt = {
    n: 1, epochId: "e1", counted: true, startedAt: "", branch: "", evidenceDir: `attempts/${key}/a1`, baselineEpoch: "baseline-1", baselineSha: "",
    tier: "claude", model: "claude-sonnet-5-5",
    ...(evidence ? { evidence } : {}),
    decision: { verdict, failed: [], unchecked: [], reasons, ...(review ? { review } : {}) },
    ...(status === "verified" ? { pr: { number: 7, url: `https://github.com/me/shop/pull/${key}`, createdAt: "", finalState: "ready" } } : {})
  };
  return { issueKey: key, rule: "python:S1", ruleName: "r", message: `problem ${key}`, file: "a.py", severity: "MAJOR", qualities: [], score: 1, factors: { impact: 1, verifiability: 1, risk: 1 }, notes: [], scopeFiles: [], status, attempts: [attempt], finalReasons: reasons, issueUrl: "https://sonarcloud.io/x", seenAt: "baseline-1" } as unknown as IssueRecord;
}

function reports(...issues: IssueRecord[]): { md: string; html: string } {
  const state = { runId: "r", startedAt: "2026-12-20T22:00:00Z", finishedAt: "2026-12-21T04:00:00Z", target: { repo: "me/shop", prRepo: "me/shop" }, queue: issues.map((i) => i.issueKey), issues: Object.fromEntries(issues.map((i) => [i.issueKey, i])), deferred: [], baselines: [], resumes: [], providers: { tiers: [] } } as unknown as RunState;
  const input = { state, ledger: { ok: true, entries: 1, headHash: "h", spanSeconds: 1, writers: [], errors: [] } as never, ledgerPath: "events.jsonl", sonarHost: "", generatedAt: "2026-12-21T04:00:00Z" } satisfies ReportInput;
  return { md: renderMarkdown(input), html: renderHtml(input) };
}

/** No punctuation left over from putting reasons side by side. */
const tidy = (text: string) => {
  assert.doesNotMatch(text, /\.;/);
  assert.doesNotMatch(text, /[^./]\.\.(?![./])/);
  assert.doesNotMatch(text, /verifier doubts the repair/);
};

test("each kind of unavailable team is one plain sentence, with no raw error in it", () => {
  const cases: [string, string, string][] = [
    [RATE_LIMITED, "their model limits were used up", "its model limits were used up"],
    ["claude usage limit reached; resting it for 30 minutes", "their model limits were used up", "its model limits were used up"],
    ["GROQ_API_KEY is not set, so the agent team is not asked", "there was no working key or sign-in for their models", "there was no working key or sign-in for its model"],
    ["no valid answer after one repair try: planner answered where the work order was expected; the answer began: a rate limit is", "their models gave no usable answer", "its model gave no usable answer"],
    ["the request cap was reached (8 model requests) without a usable answer", "their models gave no usable answer", "its model gave no usable answer"],
    ["timed out after 240000 ms", "time ran out", "time ran out"],
    ["the agent team failed: cannot read properties of undefined", "something went wrong while asking them", "something went wrong while asking it"]
  ];
  for (const [reason, planning, verifier] of cases) {
    assert.deepEqual(teamNotes({ triage: { kind: "unavailable", reason } }), [`The planning agents were not available (${planning}), so Tirion worked from the fixed plan.`]);
    assert.deepEqual(teamNotes({ review: { kind: "unavailable", reason } }), [`The Verifier was not available (${verifier}).`]);
  }
  const waiting = issue("A", "escalated", [`${NO_OPINION} (${RATE_LIMITED.slice(0, 300)}), so a person should look at the fix`], { kind: "unavailable", reason: RATE_LIMITED });
  waiting.attempts[0]!.decision!.policy = { verdict: "accept", failed: [], unchecked: [], reasons: [] };
  const { md, html } = reports(waiting);
  for (const text of [md, html]) {
    assert.match(text, /Every check passed, but the Verifier gave no opinion \(its model limits were used up\), so a person should look at the fix\./);
    assert.doesNotMatch(text, /every model failed|429|org_|\{"error|&quot;error|The Verifier was not available/);
    tidy(text);
  }
  assert.ok(waiting.finalReasons[0]!.includes("429"), "the record keeps the full reason");
});

test("a confirm names the model in short, and the report says once that this is no proof", () => {
  assert.deepEqual(teamNotes({ review: { kind: "confirm", agents: VERIFIER } }), ["The Verifier (Claude Sonnet 5.5) had no objection."]);
  assert.equal(modelName("groq:openai/gpt-oss-120b"), "GPT-OSS 120B");
  assert.equal(modelName("claude-code:claude-haiku-4-5-20251001"), "Claude Haiku 4.5");
  assert.equal(modelName("groq:meta/some-new-model"), "some-new-model");

  const verified = ["A", "B", "C"].map((key) => issue(key, "verified", ["verified: it works"], { kind: "confirm", agents: VERIFIER }));
  const { md, html } = reports(...verified);
  for (const text of [md, html]) {
    assert.equal(count(text, "not proof that"), 1);
    assert.equal(count(text, "The Verifier (Claude Sonnet 5.5) had no objection."), 3);
    assert.doesNotMatch(text, /claude-code:/);
  }

  const item = verified[0]!;
  const body = renderPrBody({
    run: { runId: "r" } as RunState,
    baseline: { commit: { sha: "abc", subject: "s" }, scan: {} } as never,
    item,
    task: { dataPath: [], maxChangedLines: 80, criteria: [] } as never,
    attempt: item.attempts[0]!,
    tier: { providerProfile: "claude", model: "claude-sonnet-5-5" } as ProviderTier,
    tirion: {} as never,
    evidence: {} as never,
    decision: { verdict: "accept", failed: [], unchecked: [], reasons: ["verified: it works.", "Tirion stopped early, but its change passed"] },
    team: { triage: { kind: "unavailable", reason: RATE_LIMITED }, review: { kind: "confirm", agents: VERIFIER } },
    verifyProjectKey: "p",
    sonarHost: "https://sonarcloud.io"
  });
  assert.equal(count(body, "not proof that"), 1);
  assert.match(body, /- The planning agents were not available \(their model limits were used up\), so Tirion worked from the fixed plan\.\n- The Verifier \(Claude Sonnet 5\.5\) had no objection\./);
  assert.match(body, /\*\*Decision:\*\* accept: verified: it works\. Tirion stopped early, but its change passed\./);
  assert.doesNotMatch(body, /429|org_/);
  tidy(body);
});

test("a doubt with four reasons: who stopped it first, the others as a list in the closed details, none twice", () => {
  const item = issue("A", "escalated", DOUBTS.map((r) => `verifier doubts the repair: ${r}`), { kind: "doubt", agents: VERIFIER, reasons: DOUBTS });
  const { md, html } = reports(item);

  assert.match(md, /- \*\*Why a person is needed:\*\* The Verifier stopped this: The diff swallows the error\.\n  - Cleanup is now skipped\.\n  - No test covers the cancel path\.\n  - The sibling swallow at <line 170> is unchanged\.\n- \*\*Attempt 1\*\* \(claude\): escalate · /);
  assert.match(md, /The Verifier \(Claude Sonnet 5\.5\) doubted the fix\.\n/);
  assert.match(html, /<p class="proof">The Verifier stopped this: The diff swallows the error\.<\/p><details class="tries"><summary>What I tried \(1\)<\/summary><ul class="why"><li>Cleanup is now skipped\.<\/li>/);
  assert.match(html, /at &lt;line 170&gt; is unchanged/);
  for (const text of [md, html]) {
    for (const reason of ["The diff swallows", "Cleanup is now skipped", "No test covers", "The sibling swallow"]) assert.equal(count(text, reason), 1, reason);
    tidy(text);
  }
  assert.equal(item.finalReasons[0], "verifier doubts the repair: The diff swallows the error.", "the record is not touched");
});

test("a failed scan is one plain sentence; the scanner's text stays in the details and the evidence line", () => {
  const item = issue("A", "escalated", [SCAN], undefined, { tirion: { outcome: "success" }, sonar: { ok: false, error: "the scanner failed (exit 1): [ERROR] Bootstrapper", targetFixed: "unknown", newIssues: [] } });
  const { md, html } = reports(item);

  assert.match(md, /- \*\*Why a person is needed:\*\* SonarQube could not scan this fix, so nothing is proved\.\n- \*\*Attempt 1\*\* \(claude\): escalate · SonarQube analysis failed: the scanner failed \(exit 1\): \[ERROR\] Bootstrapper/);
  assert.equal(count(md, "[ERROR]"), 1, "only on the evidence line");
  assert.match(html, /<p class="proof">SonarQube could not scan this fix, so nothing is proved\.<\/p><details class="tries">/);
  assert.doesNotMatch(html.replace(/<details[\s\S]*?<\/details>/g, ""), /\[ERROR\]/);
  assert.equal(count(html, "SonarQube could not scan this fix"), 1);
  tidy(html);
});
