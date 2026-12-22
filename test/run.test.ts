import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { verifyLedger } from "../src/evidence/ledger.ts";
import { startRun } from "../src/run/driver.ts";
import type { RunState } from "../src/run/state.ts";
import { createRepo, makeWorld, PROJECT, pushNewBug, VERIFY, worldConfig } from "./helpers/world.ts";

const events = (runDir: string) => readFileSync(join(runDir, "events.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as { type: string; at: string; pid: number; data: Record<string, unknown> });

test("a whole run: verified before any push, rejects for tests and new issues, provider switch, flaky test tolerated", { timeout: 120_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "oracle-run-"));
  const repo = createRepo(dir);
  const config = worldConfig(dir, repo);
  const world = makeWorld({ "ISSUE-A": ["fix"], "ISSUE-B": ["break", "smell"], "ISSUE-C": ["quota", "fix"] }, undefined, true);
  const { runDir, state, reportPath } = await startRun({ config, ports: world.ports, skipPreflight: true, handleSignals: false, print: () => undefined, observe: { console: null } });

  const status = Object.fromEntries(Object.values(state.issues).map((i) => [i.issueKey, i.status]));
  assert.deepEqual(status, { "ISSUE-A": "verified", "ISSUE-B": "rejected", "ISSUE-C": "verified" });
  assert.deepEqual(state.deferred.map((d) => d.issueKey), ["ISSUE-D"], "the issue in test code is deferred, not attempted");
  assert.equal(state.stopReason, "every queued issue was handled");

  // The baseline suite ran twice; the test that failed in one of those runs is never blamed.
  assert.deepEqual(world.testRuns.filter((r) => r.label.startsWith("baseline")).map((r) => r.label), ["baseline", "baseline-2"]);
  assert.equal(state.baseline?.tests?.flaky, 1);
  const a = state.issues["ISSUE-A"]!.attempts[0]!;
  assert.deepEqual(a.evidence?.tests?.newlyFailing, [], "the flaky test fails after the repair too, but it is a known failure");

  // Verification ran in the public verification project, against its own baseline analysis.
  assert.deepEqual(world.calls.projects, [VERIFY]);
  assert.equal(world.calls.scans.filter((s) => s === `${PROJECT}@main`).length, 1, "the real project is analysed once, for the baseline only");
  assert.equal(a.evidence?.sonar?.targetFixed, true);
  assert.deepEqual(a.evidence?.sonar?.target, { rule: "python:S1481", file: "app/service.py", before: 1, after: 0 });
  assert.ok(a.verifyAnalysisId && a.verifyBaselineAnalysisId);

  // B: attempt 1 broke a test; attempt 2 fixed the target but added a new issue. Neither left the machine.
  const b = state.issues["ISSUE-B"]!;
  assert.deepEqual(b.attempts.map((x) => [x.decision?.verdict, x.decision?.failed]), [["retry", ["no_new_test_failures"]], ["reject", ["no_new_issues"]]]);
  assert.equal(b.attempts[1]!.evidence?.sonar?.targetFixed, true);
  assert.equal(b.attempts[1]!.evidence?.sonar?.newIssues[0]?.rule, "python:S9999");
  assert.equal(b.attempts.some((x) => x.pr || x.commit), false, "rejected repairs are never committed or pushed");

  // C: the Pro tier hit its usage limit (not counted), the free tier then fixed it.
  const c = state.issues["ISSUE-C"]!;
  assert.deepEqual(c.attempts.map((x) => [x.tier, x.decision?.verdict, x.counted]), [["pro", "provider_retry", false], ["free", "accept", true]]);

  // Only verified repairs were pushed, and their PRs are opened ready for review.
  assert.equal(world.calls.pushes.length, 2);
  assert.deepEqual(world.calls.prs.map((p) => [p.number, p.draft]), [[1, false], [2, false]]);
  const body = readFileSync(join(a.evidenceDir, "pr-body.md"), "utf8");
  assert.match(body, /Independently verified before this pull request was opened/);
  assert.match(body, /1 before → \*\*0 after\*\*/);
  assert.match(body, /\*\*0 newly failing\*\*/);
  assert.match(body, /Tirion's own account \(recorded, \*\*not\*\* used to decide\)/);

  // The prompt told Tirion about the known failures and not to run git or the full suite.
  const prompt = readFileSync(join(a.evidenceDir, "task.md"), "utf8");
  assert.match(prompt, /tests already fail before your change[\s\S]*test_latency/);
  assert.match(prompt, /Do not run git commands/);
  assert.match(prompt, /Do not run the full test suite/);

  // The log is intact and the report has the three sections.
  const v = verifyLedger(join(runDir, "events.jsonl"));
  assert.equal(v.ok, true, v.errors.join("; "));
  const md = readFileSync(reportPath, "utf8");
  const section = (title: string, next: string) => md.slice(md.indexOf(title), md.indexOf(next));
  assert.match(section("## 1. Verified fixes", "## 2."), /ISSUE-A[\s\S]*ISSUE-C|ISSUE-C[\s\S]*ISSUE-A/);
  assert.match(section("## 2. Failed or rejected repairs", "## 3."), /ISSUE-B[\s\S]*Attempt 1[\s\S]*Attempt 2/);
  assert.match(section("## 3. Unresolved work", "## Model usage"), /tests\/test_service.py.*test code/);
  assert.match(md, /Tests at baseline-1 \| 3 tests × 2 runs, 1 known failing \(1 flaky\)/);
  const live = JSON.parse(readFileSync(join(runDir, "status.json"), "utf8"));
  assert.equal(live.phase, "finished");
  assert.equal(live.metrics.steps.find((s: { step: string }) => s.step === "pr")?.count, 2, "skipped steps are not counted as runs");
});

test("a bug pushed during the run is picked up by the next re-sync, ranked as new code and repaired", { timeout: 120_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "oracle-resync-"));
  const repo = createRepo(dir);
  const config = worldConfig(dir, repo, { resyncMinutes: 20, durationHours: 1.5, maxRepairs: 10 });
  const world = makeWorld({}, "2026-12-20T22:00:00.000Z");
  world.at("2026-12-20T22:25:00.000Z", () => pushNewBug(repo));
  const { runDir, state } = await startRun({ config, ports: world.ports, skipPreflight: true, handleSignals: false, print: () => undefined, observe: { console: null } });

  assert.equal(state.baselines.length, 2, "the base branch moved once, so a second baseline was pinned");
  assert.equal(state.baselines[1]!.subject, "add a new bug");
  const e = state.issues["ISSUE-E"];
  assert.ok(e, "the new issue joined the queue");
  assert.equal(e.status, "verified");
  assert.ok(e.notes.some((n) => n.startsWith("new code")), "it is ranked as new code");
  assert.equal(e.attempts[0]!.baselineSha, state.baselines[1]!.sha, "it was repaired on the new baseline");
  assert.equal(state.issues["ISSUE-A"]!.status, "verified");
  assert.equal(state.stopReason, "the run's time limit was reached", "with an empty queue the run keeps watching for new commits until its deadline");
  const log = events(runDir);
  assert.ok(log.some((x) => x.type === "sync.new_commits"));
  assert.ok(log.some((x) => x.type === "sync.checked" && x.data.changed === false));
  assert.ok(log.some((x) => x.type === "wait.started" && String(x.data.reason).includes("waiting for new commits")));
  const ranked = log.filter((x) => x.type === "queue.ranked");
  assert.deepEqual(ranked.at(-1)!.data.added, ["ISSUE-E"]);
  assert.equal(verifyLedger(join(runDir, "events.jsonl")).ok, true);
});

const prBodyFor = (key: string) => `Automated repair of SonarQube issue [\`${key}\`](https://sonar.example/project/issues?id=${PROJECT}&open=${key}) by O.R.A.C.L.E, run \`earlier\`.`;

test("an issue that already has an open pull request is not repaired again, and the reports say why", { timeout: 120_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "oracle-openpr-"));
  const repo = createRepo(dir);
  const config = worldConfig(dir, repo);
  const world = makeWorld({});
  world.calls.openPrs.push(
    { number: 41, url: "https://github.com/owner/world/pull/41", headRefName: "oracle/earlier/ISSUE-B-a1", body: prBodyFor("ISSUE-B") },
    // Not ours (another branch), so it does not count: ISSUE-C is repaired.
    { number: 42, url: "https://github.com/owner/world/pull/42", headRefName: "someone/else", body: prBodyFor("ISSUE-C") }
  );
  const { runDir, state, reportPath } = await startRun({ config, ports: world.ports, skipPreflight: true, handleSignals: false, print: () => undefined, observe: { console: null } });

  assert.deepEqual(Object.keys(state.issues).sort(), ["ISSUE-A", "ISSUE-C"], "the issue with an open pull request took no repair slot");
  assert.equal(world.calls.tirion.some((t) => t.issue === "ISSUE-B"), false, "no repair was made for it");
  assert.deepEqual(world.calls.prs.map((p) => p.head.includes("ISSUE-B")), [false, false], "and no second pull request was opened");
  assert.equal(world.calls.openPrListings, 1, "GitHub is asked once for the baseline");
  const waiting = state.deferred.find((d) => d.issueKey === "ISSUE-B")!;
  assert.equal(waiting.reason, "it already has an open pull request: #41 (https://github.com/owner/world/pull/41)");
  assert.deepEqual(waiting.pullRequests, [{ number: 41, url: "https://github.com/owner/world/pull/41" }]);
  assert.deepEqual(state.deferred.map((d) => d.issueKey).sort(), ["ISSUE-B", "ISSUE-D"]);

  const ranked = events(runDir).filter((x) => x.type === "queue.ranked");
  assert.equal(ranked[0]!.data.awaitingPullRequest, 1);
  assert.equal(ranked[0]!.data.openPullRequests, 2);
  assert.equal(ranked[0]!.data.pullRequestCheck, "read");
  assert.equal(verifyLedger(join(runDir, "events.jsonl")).ok, true);

  const md = readFileSync(reportPath, "utf8");
  const section = md.slice(md.indexOf("### Already has a pull request"), md.indexOf("## Model usage"));
  assert.match(section, /\[#41\]\(https:\/\/github.com\/owner\/world\/pull\/41\)/);
  assert.doesNotMatch(md.slice(md.indexOf("### Deferred as out of bounds"), md.indexOf("### Already has a pull request")), /ISSUE-B|service\.py:7/, "it is not listed as out of bounds");
  assert.match(md, /Already has an open pull request \| \*\*1\*\*/);
  const html = readFileSync(join(runDir, "report.html"), "utf8");
  assert.match(html, /Already has a pull request/);
  assert.match(html, /pull request #41/);
});

test("when GitHub cannot be asked for open pull requests the run goes on and the log says so", { timeout: 120_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "oracle-openpr-down-"));
  const repo = createRepo(dir);
  const config = worldConfig(dir, repo);
  const world = makeWorld({});
  world.calls.openPrError = "gh pr list failed (exit 1): not logged in";
  const { runDir, state } = await startRun({ config, ports: world.ports, skipPreflight: true, handleSignals: false, print: () => undefined, observe: { console: null } });

  assert.deepEqual(Object.values(state.issues).map((i) => i.status), ["verified", "verified", "verified"], "every issue was repaired as before");
  assert.equal(state.deferred.some((d) => d.pullRequests), false);
  const log = events(runDir);
  const unchecked = log.find((x) => x.type === "queue.pull_requests_unchecked");
  assert.ok(unchecked, "the evidence log says the check was not possible");
  assert.match(String(unchecked.data.error), /not logged in/);
  assert.equal(log.find((x) => x.type === "queue.ranked")!.data.pullRequestCheck, "not possible");
  assert.equal(verifyLedger(join(runDir, "events.jsonl")).ok, true);
});

test("the HTML report is self-contained, escapes repo text, and adapts to a night without fixes", async () => {
  const { renderHtml } = await import("../src/report/page.ts");
  const attempt = { n: 1, counted: true, startedAt: "", branch: "", evidenceDir: "", epochId: "", baselineEpoch: "", baselineSha: "", decision: { verdict: "accept", failed: [], unchecked: [], reasons: [] }, pr: { number: 7, url: "https://github.com/me/shop/pull/7", createdAt: "", finalState: "ready" } };
  const issue = { issueKey: "A", rule: "python:S7497", message: "<script>alert(1)</script>", file: "a.py", line: 3, qualities: ["RELIABILITY"], status: "verified", attempts: [attempt], finalReasons: [], issueUrl: "javascript:alert(1)" };
  const state = { runId: "r", startedAt: "2026-12-20T22:00:00Z", finishedAt: "2026-12-21T04:00:00Z", stopReason: "done", target: { repo: "me/shop", prRepo: "me/shop" }, queue: ["A"], issues: { A: issue }, deferred: [{ rule: "python:S1", file: "b.py", reason: "ranked below the run's repair budget of 1", issueUrl: "https://sonarcloud.io/x" }], providers: { tiers: [] }, resumes: [] };
  const render = (s: unknown, ok = true) => renderHtml({ state: s as RunState, ledger: { ok, entries: 5, headHash: "h", spanSeconds: 60, writers: [], errors: ok ? [] : ["line 3 changed"] } as never, ledgerPath: "events.jsonl", sonarHost: "", generatedAt: "2026-12-21T04:00:00Z" });
  const html = render(state);
  assert.match(html, /I fixed 1 problem while you slept/);
  assert.match(html, /Tasks that ignored “stop”[\s\S]*Read these slowly/);
  assert.match(html, /The limit was 1 fix</);
  assert.ok(!/<script|javascript:/i.test(html), "no scripts, and no links that run one");
  assert.ok(!/(?:src|href)="https?:\/\/fonts/.test(html) && html.includes("data:font/woff2"), "the font is embedded");
  const bad = render({ ...state, issues: { A: { ...issue, status: "rejected", finalReasons: ["1 test newly failing"] } } }, false);
  assert.match(bad, /No fix made it through/);
  assert.match(bad, /This one is broken: line 3 changed/);
  assert.match(bad, /data-mood="think"/);
  assert.match(render({ ...state, queue: [], stopReason: "preflight failed: git" }), /I couldn’t start/);
});
