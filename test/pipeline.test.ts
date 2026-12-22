import assert from "node:assert/strict";
import { test } from "node:test";
import { ConfigError, resolveConfig } from "../src/config.ts";
import { blockedBefore, decide, type RepairEvidence } from "../src/pipeline/decide.ts";
import { planRepair, renderRepairPrompt } from "../src/pipeline/plan.ts";
import { effortMinutes, prioritise, pullRequestsByIssue } from "../src/pipeline/prioritise.ts";
import { config, issue, PROJECT } from "./helpers/issues.ts";

// ------------------------------------------------------------------------------- Prioritise

test("effort strings convert to minutes (a day is 8 hours)", () => {
  assert.equal(effortMinutes("5min"), 5);
  assert.equal(effortMinutes("1h30min"), 90);
  assert.equal(effortMinutes("2d"), 960);
  assert.equal(effortMinutes(undefined), 0);
});

test("ranking favours high impact, well-tested, small repairs, and explains every factor", () => {
  const cfg = config();
  const issues = [
    issue({ key: "low-maint", impacts: [{ softwareQuality: "MAINTAINABILITY", severity: "LOW" }] }),
    issue({ key: "high-sec", component: `${PROJECT}:app/api.py`, impacts: [{ softwareQuality: "SECURITY", severity: "HIGH" }] }),
    issue({ key: "high-sec-untested", component: `${PROJECT}:app/legacy.py`, impacts: [{ softwareQuality: "SECURITY", severity: "HIGH" }] })
  ];
  const coverage = new Map([
    ["app/service.py", { lineRate: 0.9 }],
    ["app/api.py", { lineRate: 0.9 }]
  ]);
  const { ranked, deferred } = prioritise(issues, cfg, coverage);
  assert.deepEqual(ranked.map((r) => r.issue.key), ["high-sec", "high-sec-untested", "low-maint"]);
  assert.equal(deferred.length, 0);
  const top = ranked[0]!;
  assert.equal(top.factors.impact, 5.2); // HIGH (4) × SECURITY (1.3)
  assert.equal(top.factors.verifiability, 1.32); // 0.6 + 0.8 × 0.9
  assert.ok(ranked[1]!.notes.includes("no tests cover the files in scope"));
});

test("new code is boosted, with the reason in the notes", () => {
  const cfg = config();
  const now = new Date("2026-12-21T06:00:00Z");
  const { ranked } = prioritise(
    [issue({ key: "old", impacts: [{ softwareQuality: "RELIABILITY", severity: "HIGH" }], creationDate: "2026-01-01T00:00:00+0000" }), issue({ key: "fresh", component: `${PROJECT}:app/new.py`, impacts: [{ softwareQuality: "MAINTAINABILITY", severity: "MEDIUM" }], creationDate: "2026-12-21T05:03:53+0000" })],
    cfg,
    undefined,
    now
  );
  assert.deepEqual(ranked.map((r) => r.issue.key), ["fresh", "old"], "a MEDIUM regression from this morning outranks an old HIGH");
  assert.equal(ranked[0]!.factors.impact, 6); // MEDIUM 3 × MAINTAINABILITY 1.0 × boost 2
  assert.match(ranked[0]!.notes.join(" "), /new code: introduced 2026-12-21 05:03 UTC \(impact ×2\)/);
});

test("out-of-bounds issues are deferred with a reason, never silently dropped", () => {
  const cfg = config({ selection: { maxFilesPerRepair: 2, maxEffortMinutes: 30, excludeRules: ["python:S9999"] } });
  const flow = (file: string) => ({ locations: [{ component: `${PROJECT}:${file}`, textRange: { startLine: 1, endLine: 1 } }] });
  const issues = [
    issue({ key: "too-slow", effort: "2h" }),
    issue({ key: "too-wide", flows: [flow("a.py"), flow("b.py")] }),
    issue({ key: "in-tests", component: `${PROJECT}:tests/test_service.py` }),
    issue({ key: "whole-file", textRange: undefined }),
    issue({ key: "excluded", rule: "python:S9999" }),
    issue({ key: "fine" })
  ];
  const { ranked, deferred } = prioritise(issues, cfg, undefined);
  assert.deepEqual(ranked.map((r) => r.issue.key), ["fine"]);
  const reasons = Object.fromEntries(deferred.map((d) => [d.issue.key, d.reason]));
  assert.match(reasons["too-slow"]!, /2h of work/);
  assert.match(reasons["too-wide"]!, /spans 3 files/);
  assert.match(reasons["in-tests"]!, /test code/);
  assert.match(reasons["whole-file"]!, /whole file/);
  assert.match(reasons["excluded"]!, /excluded/);
});

const prBody = (key: string) => `Automated repair of SonarQube issue [\`${key}\`](https://sonar.example/issues?open=${key}) by O.R.A.C.L.E, run \`r1\`.\n\nmore text`;

test("an open pull request belongs to the issue whose full key its body names, on an oracle/ branch only", () => {
  const byIssue = pullRequestsByIssue([
    { number: 9, url: "https://github.com/o/r/pull/9", headRefName: "oracle/run-1/ISSUE-A-a1", body: prBody("ISSUE-A") },
    { number: 10, url: "https://github.com/o/r/pull/10", headRefName: "oracle/run-2/ISSUE-A-a1", body: prBody("ISSUE-A") },
    { number: 11, url: "https://github.com/o/r/pull/11", headRefName: "oracle/run-1/ISSUE-AB-a1", body: prBody("ISSUE-AB") },
    { number: 12, url: "https://github.com/o/r/pull/12", headRefName: "feature/mine", body: prBody("ISSUE-C") },
    { number: 13, url: "https://github.com/o/r/pull/13", headRefName: "oracle/run-1/x", body: "Fixes ISSUE-D and ISSUE-A-extra, no key in the usual place" }
  ]);
  assert.deepEqual([...byIssue.keys()].sort(), ["ISSUE-A", "ISSUE-AB"], "a key that is part of another one, or a branch of somebody else, never matches");
  assert.deepEqual(byIssue.get("ISSUE-A")!.map((pr) => pr.number), [9, 10], "several pull requests can belong to one issue");
  assert.deepEqual(byIssue.get("ISSUE-AB")!.map((pr) => pr.number), [11]);
});

test("an issue with an open pull request is not ranked: it is deferred with the pull request named", () => {
  const issues = [issue({ key: "ISSUE-A" }), issue({ key: "ISSUE-B" }), issue({ key: "ISSUE-C" })];
  const open = new Map([["ISSUE-A", [{ number: 9, url: "https://github.com/o/r/pull/9" }, { number: 12, url: "https://github.com/o/r/pull/12" }]]]);
  const { ranked, deferred } = prioritise(issues, config(), undefined, new Date(), open);
  assert.deepEqual(ranked.map((r) => r.issue.key).sort(), ["ISSUE-B", "ISSUE-C"]);
  assert.equal(deferred.length, 1);
  assert.equal(deferred[0]!.issue.key, "ISSUE-A");
  assert.equal(deferred[0]!.reason, "it already has an open pull request: #9 (https://github.com/o/r/pull/9), #12 (https://github.com/o/r/pull/12)");
  assert.deepEqual(deferred[0]!.pullRequests?.map((pr) => pr.number), [9, 12]);
  assert.equal(prioritise(issues, config(), undefined).ranked.length, 3, "without open pull requests nothing changes");
  // An issue outside the configured scope stays silent, pull request or not.
  const quiet = prioritise([issue({ key: "LOW", impacts: [{ softwareQuality: "MAINTAINABILITY", severity: "INFO" }] })], config({ selection: { minSeverity: "MEDIUM" } }), undefined, new Date(), new Map([["LOW", [{ number: 1, url: "u" }]]]));
  assert.equal(quiet.ranked.length + quiet.deferred.length, 0);
});

test("issues below the severity floor or outside the chosen qualities are not candidates", () => {
  const cfg = config({ selection: { minSeverity: "MEDIUM", qualities: ["SECURITY", "RELIABILITY"] } });
  const { ranked, deferred } = prioritise(
    [issue({ key: "low", impacts: [{ softwareQuality: "RELIABILITY", severity: "LOW" }] }), issue({ key: "maint", impacts: [{ softwareQuality: "MAINTAINABILITY", severity: "HIGH" }] })],
    cfg,
    undefined
  );
  assert.equal(ranked.length + deferred.length, 0);
});

// ------------------------------------------------------------------------------------- Plan

test("the plan bounds the repair to the issue's data path, source first, with fixed criteria", () => {
  const cfg = config();
  const taint = issue({
    key: "taint",
    rule: "pythonsecurity:S2083",
    component: `${PROJECT}:app/files.py`,
    flows: [{ locations: [{ component: `${PROJECT}:app/files.py`, textRange: { startLine: 10, endLine: 10 }, msg: "sink" }, { component: `${PROJECT}:app/routes.py`, textRange: { startLine: 3, endLine: 3 }, msg: "source" }] }]
  });
  const [ranked] = prioritise([taint], cfg, undefined).ranked;
  const task = planRepair(ranked!, { key: "pythonsecurity:S2083", name: "Path injection" }, cfg);
  assert.deepEqual(task.allowedFiles, ["app/files.py", "app/routes.py"]);
  assert.deepEqual(task.dataPath.map((s) => s.message), ["source", "sink"]);
  assert.deepEqual(task.criteria.map((c) => c.id), ["target_fixed", "no_new_issues", "no_new_test_failures", "diff_in_scope", "diff_in_budget", "tests_untouched"]);
  const prompt = renderRepairPrompt(task, { code: [{ line: 10, text: "open(path)" }], testCommand: ["python", "-m", "pytest", "--junitxml={junit}"], previous: [{ attempt: 1, outcome: "retry", reasons: ["1 test(s) newly failing"] }] });
  assert.match(prompt, /Change only: `app\/files.py`, `app\/routes.py`/);
  assert.match(prompt, />    10 \| open\(path\)/);
  assert.match(prompt, /`python -m pytest <path to that test file>`/, "placeholders are not shown to the repairer, and only a targeted run is suggested");
  assert.match(prompt, /Attempt 1 \(retry\): 1 test\(s\) newly failing/);
  assert.match(prompt, /```json/);
});

// ----------------------------------------------------------------------------------- Decide

const good: RepairEvidence = {
  tirion: { outcome: "success", claimFixed: true },
  diff: { files: ["app/service.py"], added: 1, removed: 1, violations: [] },
  tests: { configured: true, ran: true, total: 10, failing: ["t::old"], baselineFailing: ["t::old"], newlyFailing: [] },
  sonar: { ok: true, targetFixed: true, target: { rule: "python:S1", file: "app/service.py", before: 1, after: 0 }, newIssues: [] }
};

test("all checks passing: accept", () => {
  const d = decide(good, 1, 2);
  assert.equal(d.verdict, "accept");
  assert.deepEqual(d.failed, []);
});

test("the repairer's claim never makes a failing repair pass", () => {
  const e = { ...good, tests: { ...good.tests!, failing: ["t::old", "t::new"], newlyFailing: ["t::new"] } };
  const d = decide(e, 1, 2);
  assert.equal(d.verdict, "retry");
  assert.deepEqual(d.failed, ["no_new_test_failures"]);
  assert.equal(decide(e, 2, 2).verdict, "reject", "the last attempt rejects instead of retrying");
});

test("SonarQube decides the target and new issues; several failures are named together", () => {
  const notFixed = { ...good, sonar: { ...good.sonar!, targetFixed: false, target: { rule: "python:S1", file: "app/service.py", before: 1, after: 1 } } };
  assert.deepEqual(decide(notFixed, 1, 2).failed, ["target_fixed"]);
  assert.match(decide(notFixed, 1, 2).reasons[0]!, /still reports 1 × python:S1 in app\/service.py \(baseline 1\)/);
  const smelly = { ...good, sonar: { ...good.sonar!, newIssues: [{ rule: "python:S9", file: "x.py", line: 3, message: "m" }] } };
  assert.deepEqual(decide(smelly, 1, 2).failed, ["no_new_issues"]);
  const outOfBounds: RepairEvidence = { ...good, diff: { files: ["x.py"], added: 200, removed: 0, violations: [{ criterion: "diff_in_scope", detail: "changes x.py" }, { criterion: "diff_in_budget", detail: "200 lines" }] } };
  assert.deepEqual(decide(outOfBounds, 1, 3).failed, ["diff_in_scope", "diff_in_budget"]);
});

test("provider trouble does not count; a stopped repairer's change is still judged on evidence", () => {
  assert.equal(decide({ tirion: { outcome: "quota" } }, 1, 2).verdict, "provider_retry");
  assert.equal(decide({ tirion: { outcome: "provider_unavailable" } }, 1, 2).verdict, "provider_retry");
  for (const outcome of ["permission_denied", "incomplete", "step_limit", "timeout"] as const) {
    const d = decide({ ...good, tirion: { outcome } }, 1, 2);
    assert.equal(d.verdict, "accept", outcome);
    assert.match(d.reasons.join(" "), new RegExp(`Tirion stopped early \\(${outcome}`));
  }
  assert.equal(decide({ tirion: { outcome: "permission_denied" }, diff: { files: [], added: 0, removed: 0, violations: [] } }, 1, 2).verdict, "escalate");
  assert.equal(decide({ tirion: { outcome: "timeout" }, diff: { files: [], added: 0, removed: 0, violations: [] } }, 1, 2).verdict, "retry");
});

test("no change: retry, or escalate when the repairer says it cannot be done in bounds", () => {
  assert.equal(decide({ tirion: { outcome: "success" }, diff: { files: [], added: 0, removed: 0, violations: [] } }, 1, 2).verdict, "retry");
  const d = decide({ tirion: { outcome: "success", claimFixed: false, claimSummary: "needs an API change" }, diff: { files: [], added: 0, removed: 0, violations: [] } }, 1, 2);
  assert.equal(d.verdict, "escalate");
  assert.match(d.reasons[0]!, /needs an API change/);
});

test("anything that could not be checked keeps a repair out of 'verified'", () => {
  const noTests = { ...good, tests: { configured: false, ran: false, total: 0, failing: [], baselineFailing: [], newlyFailing: [] } };
  assert.equal(decide(noTests, 1, 2).verdict, "escalate");
  assert.deepEqual(decide(noTests, 1, 2).unchecked, ["no_new_test_failures"]);
  assert.equal(decide({ ...good, sonar: { ...good.sonar!, targetFixed: "unknown" } }, 1, 2).verdict, "escalate");
  assert.equal(decide({ ...good, sonar: { ok: false, error: "403", targetFixed: "unknown", newIssues: [] } }, 1, 2).verdict, "escalate");
  assert.equal(decide({ ...good, tests: { ...good.tests!, ran: false, error: "timed out" } }, 1, 2).verdict, "escalate");
  const { sonar: _sonar, ...withoutSonar } = good;
  assert.equal(decide(withoutSonar, 1, 2).verdict, "escalate");
});

test("expensive checks are skipped once an attempt is already lost", () => {
  assert.equal(blockedBefore(good, "sonar"), undefined);
  assert.match(blockedBefore({ tirion: { outcome: "quota" } }, "tests")!, /provider/);
  assert.match(blockedBefore({ ...good, tests: { ...good.tests!, newlyFailing: ["t::x"] } }, "sonar")!, /tests did not pass/);
  assert.equal(blockedBefore({ ...good, tests: { ...good.tests!, newlyFailing: ["t::x"] } }, "tests"), undefined);
});

// ----------------------------------------------------------------------------------- Config

test("config defaults are safe and validation explains every problem", () => {
  const cfg = config();
  assert.equal(cfg.tirion.access, "workspace");
  assert.equal(cfg.tirion.shellSandbox, "required");
  assert.equal(cfg.github.draftPrs, false, "PRs open only after verification, so they are ready for review");
  assert.equal(cfg.sonar.verifyProjectKey, `${PROJECT}_oracle_verify`);
  assert.equal(cfg.tests.baselineRuns, 2);
  assert.equal(cfg.run.resyncMinutes, 20);
  assert.ok(cfg.tirion.hiddenEnv.includes("SONAR_TOKEN"));
  assert.throws(
    () => resolveConfig({ target: { repo: "not a repo" }, sonar: { organization: "o", projectKey: "k" }, tirion: { access: "full" }, run: { maxRepairs: 0 } }, ".", {}),
    (error: unknown) => error instanceof ConfigError && /target.repo/.test(error.message) && /"full" is not allowed/.test(error.message) && /run.maxRepairs/.test(error.message)
  );
  assert.throws(() => resolveConfig({ target: { repo: "a/b" }, sonar: { projectKey: "k" } }, ".", {}), /sonar.organization/);
  assert.equal(resolveConfig({ target: { repo: "a/b" }, sonar: { projectKey: "k" } }, ".", { SONAR_ORGANIZATION: "from-env" }).sonar.organization, "from-env");
});
