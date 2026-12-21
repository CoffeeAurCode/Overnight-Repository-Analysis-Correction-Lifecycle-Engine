import assert from "node:assert/strict";
import { test } from "node:test";
import type { SonarIssue } from "../src/sonar/client.ts";
import { compareIssueSets } from "../src/verify/sonar-diff.ts";

const P = "proj_verify";
const i = (rule: string, file: string, line: number, hash = `${rule}${file}${line}`): SonarIssue => ({ key: `${rule}-${file}-${line}`, rule, component: `${P}:${file}`, project: P, line, hash, message: `${rule} at ${line}` });

test("the target is fixed when its rule's count in its file drops, even if lines shift", () => {
  const before = [i("python:S4830", "a.py", 15), i("python:S5527", "a.py", 12), i("python:S1", "b.py", 3)];
  const after = [i("python:S1", "b.py", 1)]; // lines moved, S4830 and S5527 gone
  const d = compareIssueSets(before, after, P, { rule: "python:S4830", file: "a.py" });
  assert.equal(d.targetFixed, true);
  assert.deepEqual(d.target, { rule: "python:S4830", file: "a.py", before: 1, after: 0 });
  assert.deepEqual(d.newIssues, []);
  assert.deepEqual(d.alsoFixed, [{ rule: "python:S5527", file: "a.py", fixed: 1 }]);
});

test("new issues are the (rule, file) counts that went up; same rule elsewhere in the file keeps the target unfixed", () => {
  const before = [i("python:S1", "a.py", 5)];
  const after = [i("python:S1", "a.py", 9, "different-line"), i("python:S2", "a.py", 2)];
  const d = compareIssueSets(before, after, P, { rule: "python:S1", file: "a.py" });
  assert.equal(d.targetFixed, false, "moved, not fixed: conservative");
  assert.deepEqual(d.newIssues.map((n) => n.rule), ["python:S2"]);
});

test("a target the baseline analysis does not show cannot be judged", () => {
  const d = compareIssueSets([i("python:S1", "a.py", 1)], [], P, { rule: "python:S9", file: "a.py" });
  assert.equal(d.targetFixed, "unknown");
});
