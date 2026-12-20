import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkDiff } from "../src/verify/scope.ts";
import { newlyFailing, parseCobertura, parseJUnit } from "../src/verify/tests.ts";
import { matchesAny } from "../src/util/glob.ts";
import { readReportTask, scannerArgs } from "../src/sonar/scanner.ts";
import { componentPath, ruleGuidance, unhtml } from "../src/sonar/client.ts";

const JUNIT = `<?xml version="1.0" encoding="utf-8"?>
<testsuites><testsuite name="pytest" errors="1" failures="1" skipped="1" tests="5">
<testcase classname="tests.test_calc" name="test_add" time="0.001" />
<testcase classname="tests.test_calc" name="test_div"><failure message="ZeroDivisionError">trace</failure></testcase>
<testcase classname="tests.test_io" name="test_read"><error message="boom">trace</error></testcase>
<testcase classname="tests.test_io" name="test_skip"><skipped message="windows" /></testcase>
<testcase classname="tests.test_io" name="test_&lt;edge&gt;"></testcase>
</testsuite></testsuites>`;

test("JUnit XML: totals, failures and errors, skips, escaped names", () => {
  const r = parseJUnit(JUNIT);
  assert.equal(r.total, 5);
  assert.equal(r.skipped, 1);
  assert.equal(r.passed, 2);
  assert.deepEqual(r.failing, ["tests.test_calc::test_div", "tests.test_io::test_read"]);
  assert.ok(r.ids.includes("tests.test_io::test_<edge>"));
});

test("newly failing = failing now but not before, plus tests that silently disappeared", () => {
  const baseline = { failing: ["a::old"], ids: ["a::old", "a::one", "a::two"] };
  assert.deepEqual(newlyFailing({ failing: ["a::old"], ids: ["a::old", "a::one", "a::two"] }, baseline), []);
  assert.deepEqual(newlyFailing({ failing: ["a::old", "a::one"], ids: ["a::old", "a::one", "a::two"] }, baseline), ["a::one"]);
  assert.deepEqual(newlyFailing({ failing: [], ids: ["a::old", "a::one"] }, baseline), ["a::two (no longer runs)"]);
});

test("Cobertura coverage maps to repo-relative paths", () => {
  const repo = join("/work", "repo");
  const xml = `<coverage><sources><source>${join(repo, "app")}</source></sources><packages><package><classes>
<class name="service.py" filename="service.py" line-rate="0.75"></class>
<class name="util.py" filename="sub/util.py" line-rate="1"></class>
</classes></package></packages></coverage>`;
  const cov = parseCobertura(xml, repo);
  assert.equal(cov.get("app/service.py")?.lineRate, 0.75);
  assert.equal(cov.get("app/sub/util.py")?.lineRate, 1);
});

test("the diff check enforces planned files, the line budget, and untouched tests", () => {
  const task = { allowedFiles: ["app/service.py"], maxChangedLines: 10 };
  const protectedPaths = ["**/tests/**", "**/test_*.py"];
  const ok = checkDiff({ files: [{ path: "app/service.py", added: 2, removed: 1, status: "modified", binary: false }], added: 2, removed: 1, patch: "" }, task, protectedPaths);
  assert.deepEqual(ok.violations, []);
  const bad = checkDiff(
    {
      files: [
        { path: "app/service.py", added: 9, removed: 3, status: "modified", binary: false },
        { path: "tests/test_service.py", added: 0, removed: 4, status: "modified", binary: false },
        { path: "app/other.py", added: 1, removed: 0, status: "added", binary: false }
      ],
      added: 10,
      removed: 7,
      patch: ""
    },
    task,
    protectedPaths
  );
  assert.deepEqual(bad.violations.map((v) => v.criterion), ["tests_untouched", "diff_in_scope", "diff_in_budget"]);
});

test("path globs: * stays in a segment, ** crosses segments", () => {
  assert.ok(matchesAny("tests/unit/test_a.py", ["**/tests/**"]));
  assert.ok(matchesAny("test_a.py", ["**/test_*.py"]));
  assert.ok(matchesAny("pkg\\tests\\x.py", ["**/tests/**"]));
  assert.ok(!matchesAny("app/contest.py", ["**/test_*.py", "**/tests/**"]));
  assert.ok(!matchesAny("app/x/y.py", ["app/*.py"]));
});

test("scanner arguments set the scope and never carry a token", () => {
  const args = scannerArgs(
    {
      baseDir: "/w",
      projectKey: "k",
      organization: "o",
      hostUrl: "https://sonarcloud.io",
      revision: "abc",
      scope: { kind: "pullRequest", key: "7", branch: "oracle/x", base: "main" },
      properties: { "sonar.sources": "src", "sonar.token": "leak" },
      evidenceDir: "/e",
      token: "secret-token-value",
      timeoutSec: 10
    },
    "/e/report-task.txt"
  );
  assert.ok(args.includes("-Dsonar.pullrequest.key=7"));
  assert.ok(args.includes("-Dsonar.pullrequest.base=main"));
  assert.ok(args.includes("-Dsonar.scm.revision=abc"));
  assert.ok(args.includes("-Dsonar.scanner.metadataFilePath=/e/report-task.txt"));
  assert.ok(!args.some((a) => /token|secret|leak/.test(a)));
  const branch = scannerArgs({ baseDir: "/w", projectKey: "k", organization: "o", hostUrl: "h", revision: "r", scope: { kind: "branch", branch: "oracle/b", target: "main" }, properties: {}, evidenceDir: "/e", token: "", timeoutSec: 1 }, "/m");
  assert.ok(branch.includes("-Dsonar.branch.name=oracle/b") && branch.includes("-Dsonar.branch.target=main"));
});

test("report-task.txt, component keys and rule text are read correctly", () => {
  const dir = mkdtempSync(join(tmpdir(), "oracle-rt-"));
  writeFileSync(join(dir, "report-task.txt"), "organization=o\nprojectKey=k\nceTaskId=AYx-123\ndashboardUrl=https://sonarcloud.io/dashboard?id=k\n");
  assert.deepEqual(readReportTask(join(dir, "report-task.txt")), { ceTaskId: "AYx-123", dashboardUrl: "https://sonarcloud.io/dashboard?id=k" });
  assert.equal(componentPath("proj:src/a.py", "proj"), "src/a.py");
  assert.equal(unhtml('<span class="k">if</span> a &lt; b &amp;&amp; c'), "if a < b && c");
  const guidance = ruleGuidance({ key: "r", name: "n", descriptionSections: [{ key: "root_cause", content: "<p>Why</p>" }, { key: "how_to_fix", content: "<p>Fix it</p>" }, { key: "resources", content: "links" }] });
  assert.equal(guidance, "Why\n\nHow to fix:\nFix it");
});
