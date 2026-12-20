import assert from "node:assert/strict";
import { test } from "node:test";
import { ConfigError, resolveConfig } from "../src/config.ts";
import { decideFinal, decideLocal, type RepairEvidence } from "../src/pipeline/decide.ts";
import { planRepair, renderRepairPrompt } from "../src/pipeline/plan.ts";
import { effortMinutes, prioritise } from "../src/pipeline/prioritise.ts";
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
  assert.deepEqual(task.criteria.map((c) => c.id), ["target_fixed", "no_new_issues", "gate_ok", "no_new_test_failures", "diff_in_scope", "diff_in_budget", "tests_untouched"]);
  const prompt = renderRepairPrompt(task, { code: [{ line: 10, text: "open(path)" }], testCommand: ["python", "-m", "pytest", "--junitxml={junit}"], previous: [{ attempt: 1, outcome: "retry", reasons: ["1 test(s) newly failing"] }] });
  assert.match(prompt, /Change only: `app\/files.py`, `app\/routes.py`/);
  assert.match(prompt, />    10 \| open\(path\)/);
  assert.match(prompt, /`python -m pytest`/, "placeholders are not shown to the repairer");
  assert.match(prompt, /Attempt 1 \(retry\): 1 test\(s\) newly failing/);
  assert.match(prompt, /```json/);
});

// ----------------------------------------------------------------------------------- Decide

const good: RepairEvidence = {
  tirion: { outcome: "success", claimFixed: true },
  diff: { files: ["app/service.py"], added: 1, removed: 1, violations: [] },
  tests: { configured: true, ran: true, total: 10, failing: ["t::old"], baselineFailing: ["t::old"], newlyFailing: [] },
  branchScan: { ok: true, gate: "OK", newIssues: [] },
  pr: { ok: true, gate: "OK", newIssues: [], targetFixed: true }
};

test("all checks passing: local pass, then accept after PR analysis", () => {
  assert.equal(decideLocal(good, 1, 2).verdict, "pass_local");
  const final = decideFinal(good, 1, 2);
  assert.equal(final.verdict, "accept");
  assert.deepEqual(final.failed, []);
});

test("the repairer's claim never makes a failing repair pass", () => {
  const e = { ...good, tests: { ...good.tests!, failing: ["t::old", "t::new"], newlyFailing: ["t::new"] } };
  const d = decideLocal(e, 1, 2);
  assert.equal(d.verdict, "retry");
  assert.deepEqual(d.failed, ["no_new_test_failures"]);
  assert.equal(decideLocal(e, 2, 2).verdict, "reject", "the last attempt rejects instead of retrying");
});

test("each failed criterion is named; several can fail together", () => {
  const e: RepairEvidence = {
    ...good,
    diff: { files: ["x.py"], added: 200, removed: 0, violations: [{ criterion: "diff_in_scope", detail: "changes x.py" }, { criterion: "diff_in_budget", detail: "200 lines" }] },
    branchScan: { ok: true, gate: "ERROR", newIssues: [{ key: "n1", rule: "python:S1", message: "m", file: "x.py", line: 1 }] }
  };
  const d = decideLocal(e, 1, 3);
  assert.deepEqual(d.failed, ["diff_in_scope", "diff_in_budget", "no_new_issues", "gate_ok"]);
});

test("provider trouble does not count as an attempt; permission stops escalate", () => {
  assert.equal(decideLocal({ tirion: { outcome: "quota" } }, 1, 2).verdict, "provider_retry");
  assert.equal(decideLocal({ tirion: { outcome: "provider_unavailable" } }, 1, 2).verdict, "provider_retry");
  assert.equal(decideLocal({ tirion: { outcome: "permission_denied" } }, 1, 2).verdict, "escalate");
  assert.equal(decideLocal({ tirion: { outcome: "timeout" } }, 1, 2).verdict, "retry");
});

test("no change: retry, or escalate when the repairer says it cannot be done in bounds", () => {
  assert.equal(decideLocal({ tirion: { outcome: "success" }, diff: { files: [], added: 0, removed: 0, violations: [] } }, 1, 2).verdict, "retry");
  const d = decideLocal({ tirion: { outcome: "success", claimFixed: false, claimSummary: "needs an API change" }, diff: { files: [], added: 0, removed: 0, violations: [] } }, 1, 2);
  assert.equal(d.verdict, "escalate");
  assert.match(d.reasons[0]!, /needs an API change/);
});

test("anything that could not be checked keeps a repair out of 'verified'", () => {
  const noTests = { ...good, tests: { configured: false, ran: false, total: 0, failing: [], baselineFailing: [], newlyFailing: [] } };
  const d = decideFinal(noTests, 1, 2);
  assert.equal(d.verdict, "escalate");
  assert.deepEqual(d.unchecked, ["no_new_test_failures"]);

  const unknownTarget = { ...good, pr: { ...good.pr!, targetFixed: "unknown" as const } };
  assert.equal(decideFinal(unknownTarget, 1, 2).verdict, "escalate");

  const notFixed = { ...good, pr: { ...good.pr!, targetFixed: false } };
  assert.deepEqual(decideFinal(notFixed, 1, 2).failed, ["target_fixed"]);

  const scanBroke = { ...good, pr: { ok: false, error: "timeout", newIssues: [], targetFixed: "unknown" as const } };
  assert.equal(decideFinal(scanBroke, 1, 2).verdict, "escalate");
});

test("tests that cannot run escalate instead of passing", () => {
  const e = { ...good, tests: { ...good.tests!, ran: false, error: "timed out" } };
  assert.equal(decideLocal(e, 1, 2).verdict, "escalate");
});

// ----------------------------------------------------------------------------------- Config

test("config defaults are safe and validation explains every problem", () => {
  const cfg = config();
  assert.equal(cfg.tirion.access, "workspace");
  assert.equal(cfg.tirion.shellSandbox, "required");
  assert.equal(cfg.github.draftPrs, true);
  assert.ok(cfg.tirion.hiddenEnv.includes("SONAR_TOKEN"));
  assert.throws(
    () => resolveConfig({ target: { repo: "not a repo" }, sonar: { organization: "o", projectKey: "k" }, tirion: { access: "full" }, run: { maxRepairs: 0 } }, ".", {}),
    (error: unknown) => error instanceof ConfigError && /target.repo/.test(error.message) && /"full" is not allowed/.test(error.message) && /run.maxRepairs/.test(error.message)
  );
  assert.throws(() => resolveConfig({ target: { repo: "a/b" }, sonar: { projectKey: "k" } }, ".", {}), /sonar.organization/);
  assert.equal(resolveConfig({ target: { repo: "a/b" }, sonar: { projectKey: "k" } }, ".", { SONAR_ORGANIZATION: "from-env" }).sonar.organization, "from-env");
});
