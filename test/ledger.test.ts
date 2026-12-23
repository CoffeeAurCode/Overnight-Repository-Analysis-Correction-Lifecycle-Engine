import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { GENESIS, Ledger, Redactor, verifyLedger } from "../src/evidence/ledger.ts";

/** A run id in the form O.R.A.C.L.E makes: verification refuses any other. */
const RUN = "20261220-220000Z-ab12";
const tempFile = () => join(mkdtempSync(join(tmpdir(), "oracle-ledger-")), "events.jsonl");

function clock(start = Date.parse("2026-12-20T22:00:00.000Z"), stepMs = 60_000) {
  let t = start;
  return () => new Date((t += stepMs));
}

test("a fresh log chains every event to the previous one and verifies", () => {
  const file = tempFile();
  const ledger = Ledger.open(file, { runId: RUN, now: clock() });
  ledger.append("run.started", { a: 1 });
  ledger.append("heartbeat", { activity: "waiting" });
  const last = ledger.append("run.finished", null);
  ledger.close();

  const lines = readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.equal(lines.length, 3);
  assert.equal(lines[0].prev, GENESIS);
  assert.equal(lines[1].prev, lines[0].hash);
  assert.equal(lines[2].prev, lines[1].hash);
  assert.deepEqual(lines.map((l) => l.seq), [1, 2, 3]);

  const v = verifyLedger(file);
  assert.equal(v.ok, true, v.errors.join("; "));
  assert.equal(v.entries, 3);
  assert.equal(v.headHash, last.hash);
  assert.equal(v.spanSeconds, 120);
  assert.equal(v.longestGap?.seconds, 60);
});

test("editing any field of any line is detected at that line", () => {
  const file = tempFile();
  const ledger = Ledger.open(file, { runId: RUN, now: clock() });
  for (let i = 0; i < 5; i++) ledger.append("step", { i });
  ledger.close();
  const lines = readFileSync(file, "utf8").split("\n");
  lines[2] = lines[2]!.replace('"i":2', '"i":7');
  writeFileSync(file, lines.join("\n"));
  const v = verifyLedger(file);
  assert.equal(v.ok, false);
  assert.ok(v.errors.some((e) => e.startsWith("line 3: content does not match its hash")), v.errors.join("; "));
});

test("deleting or reordering lines breaks the chain", () => {
  const file = tempFile();
  const ledger = Ledger.open(file, { runId: RUN, now: clock() });
  for (let i = 0; i < 4; i++) ledger.append("step", { i });
  ledger.close();
  const lines = readFileSync(file, "utf8").trim().split("\n");

  writeFileSync(file, [lines[0], lines[2], lines[3]].join("\n") + "\n");
  assert.equal(verifyLedger(file).ok, false);

  writeFileSync(file, [lines[0], lines[2], lines[1], lines[3]].join("\n") + "\n");
  const v = verifyLedger(file);
  assert.equal(v.ok, false);
  assert.ok(v.errors.some((e) => e.includes("previous-hash link broken")));
});

test("reopening continues the same chain; a tampered log refuses to open", () => {
  const file = tempFile();
  const first = Ledger.open(file, { runId: RUN, now: clock() });
  first.append("a");
  first.close();
  const second = Ledger.open(file, { runId: RUN, now: clock(Date.parse("2026-12-21T01:00:00Z")) });
  second.append("b");
  second.close();
  const v = verifyLedger(file);
  assert.equal(v.ok, true);
  assert.equal(v.entries, 2);

  assert.throws(() => Ledger.open(file, { runId: "other-run" }), /belongs to run 20261220-220000Z-ab12/);
  writeFileSync(file, readFileSync(file, "utf8").replace('"type":"a"', '"type":"x"'));
  assert.throws(() => Ledger.open(file, { runId: RUN }), /fails verification/);
});

test("a torn last line from a crash is quarantined, recorded, and the chain stays intact", () => {
  const file = tempFile();
  const ledger = Ledger.open(file, { runId: RUN, now: clock() });
  ledger.append("a");
  ledger.close();
  appendFileSync(file, '{"format":"oracle-evidence-log/v1","seq":2,"at":"2026-12-');
  const reopened = Ledger.open(file, { runId: RUN, now: clock(Date.parse("2026-12-21T00:00:00Z")) });
  reopened.append("b");
  reopened.close();
  const v = verifyLedger(file);
  assert.equal(v.ok, true, v.errors.join("; "));
  const types = readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l).type);
  assert.deepEqual(types, ["a", "log.torn_tail_quarantined", "b"]);
  const dir = join(file, "..");
  assert.ok(readdirSync(dir).some((f) => f.startsWith("events.jsonl.torn-")), "the torn bytes are kept in a side file");
});

test("secret values never reach the log, wherever they appear", () => {
  const file = tempFile();
  const secret = "sqp_0123456789abcdef0123456789abcdef";
  const ledger = Ledger.open(file, { runId: RUN, redactor: new Redactor([secret, "short"]) });
  ledger.append("scan", { args: [`-Dsonar.token=${secret}`], nested: { msg: `token ${secret} rejected` }, short: "short stays" });
  ledger.close();
  const text = readFileSync(file, "utf8");
  assert.ok(!text.includes(secret));
  assert.ok(text.includes("[redacted]"));
  assert.ok(text.includes("short stays"), "values under 8 characters are not treated as secrets");
  assert.equal(verifyLedger(file).ok, true);
});

test("Redactor.fromEnv picks up *_TOKEN and *_API_KEY variables", () => {
  const r = Redactor.fromEnv([], { SONAR_TOKEN: "aaaaaaaaaaaa", CEREBRAS_API_KEY: "bbbbbbbbbbbbbb", PATH: "/usr/bin:/bin:/x" });
  assert.equal(r.text("x aaaaaaaaaaaa y bbbbbbbbbbbbbb /usr/bin:/bin:/x"), "x [redacted] y [redacted] /usr/bin:/bin:/x");
  assert.ok(existsSync(tmpdir()));
});
