// The fixes for what SonarQube found in this repository: same behaviour, in linear time.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, symlinkSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { extractJson, normalisePath } from "../src/agents/answers.ts";
import { waitHint } from "../src/agents/models.ts";
import { hashEntry, Ledger, verifyLedger, verifyLedgerText } from "../src/evidence/ledger.ts";
import { clean, scannerSaid } from "../src/observe/feed.ts";
import { effortMinutes } from "../src/pipeline/prioritise.ts";
import { reportedResetMs } from "../src/repair/providers.ts";
import { unhtml } from "../src/sonar/client.ts";
import { parseProcesses } from "../src/util/orphans.ts";
import { byCodeUnit, trimTrailingSlashes } from "../src/util/text.ts";

const LONG = 100_000;
const many = (piece: string) => piece.repeat(Math.ceil(LONG / piece.length));

/** Each hostile input is 100,000 characters or more, and quadratic code takes seconds on it. */
function quick(fn: (input: string) => unknown, ...inputs: string[]): void {
  for (const input of inputs) {
    const started = performance.now();
    fn(input);
    const ms = performance.now() - started;
    assert.ok(ms < 500, `took ${Math.round(ms)} ms on ${JSON.stringify(input.slice(0, 30))}`);
  }
}

test("linear: reportedResetMs", () => {
  assert.equal(reportedResetMs("usage limit, resets in 2h 51m (01:40)"), 10_260_000);
  assert.equal(reportedResetMs("Reset IN 1D 2H 3M 4S"), 93_784_000);
  assert.equal(reportedResetMs("resets in 5m 2h"), undefined);
  quick(reportedResetMs, `resets in ${many("1")}`, `resets in ${many("1d")}`, `resets in ${many("1d ")}`, `reset${many(" ")}`);
});

test("linear: waitHint", () => {
  const hint = (message: string) => waitHint(new Error(message));
  assert.equal(hint("try again in 6.5s"), 6500);
  assert.equal(hint("Retry after 1H 2M 3S 4MS"), 3_723_004);
  assert.equal(hint("try again in 1m2.5s please"), 62_500);
  quick(hint, `try again in ${many("1")}`, `try again in ${many("1.")}`, `try again in 1s${many(" ")}`, `retry${many(" ")}`);
});

test("linear: extractJson", () => {
  assert.deepEqual(extractJson('Here:\n```JSON\n{"a":1}\n```\nand {braces}'), { a: 1 });
  assert.deepEqual(extractJson('```\nno\n``` then ```json {"b":2}``` {'), { b: 2 });
  quick(extractJson, `\`\`\`${many(" ")}`, `\`\`\`json${many("\n")}x`, many("`"), many("{"));
});

test("linear: normalisePath", () => {
  assert.equal(normalisePath(" `./src\\a.ts` "), "src/a.ts");
  assert.equal(normalisePath("\"'././it's.py'\""), "it's.py");
  assert.equal(normalisePath("```"), "");
  quick(normalisePath, `a${many("'")}a`, many("`"), many("./"));
});

test("linear: parseProcesses", () => {
  assert.deepEqual(parseProcesses("  12 node a.js  \r\nPID ARGS\n7\n8    \n9 \n10x y\n"), [{ pid: 12, command: "node a.js  " }, { pid: 8, command: " " }]);
  assert.deepEqual(parseProcesses(null), []);
  quick(parseProcesses, `1${many(" ")}\u2028`, many("1"), `${many(" ")}x`);
});

test("linear: scannerSaid", () => {
  assert.equal(scannerSaid("10:00 INFO ScannerEngine: Sensor JS [javascript] (done) | time=12ms"), "Sensor JS [javascript] (done)");
  assert.equal(scannerSaid("Bootstrapper:  Downloading a | b  "), "Downloading a | b");
  assert.equal(scannerSaid("ScannerEngine: | time=5ms"), "| time=5ms");
  assert.equal(scannerSaid("ScannerEngine:"), undefined);
  assert.equal(scannerSaid("nothing here"), undefined);
  quick(scannerSaid, `ScannerEngine: a${many(" ")}b`, `ScannerEngine: a${many("|")}`, `ScannerEngine: a${many("| ")}`, many("ScannerEngine:"));
});

test("linear: trimTrailingSlashes", () => {
  assert.equal(trimTrailingSlashes("https://sonarcloud.io///"), "https://sonarcloud.io");
  assert.equal(trimTrailingSlashes("a/b"), "a/b");
  assert.equal(trimTrailingSlashes("//"), "");
  quick(trimTrailingSlashes, `${many("/")}a`, many("/"));
});

test("linear: effortMinutes", () => {
  assert.equal(effortMinutes("1d 2 h30min"), 630);
  assert.equal(effortMinutes("5 3h"), 180);
  assert.equal(effortMinutes("5mi 4x h"), 0);
  quick(effortMinutes, many("1"), `1${many(" ")}`);
});

test("linear: unhtml", () => {
  assert.equal(unhtml('<a href="x">A</a> <> <<b>c &lt;d&gt;'), "A <> c <d>");
  assert.equal(unhtml("x < y"), "x < y");
  quick(unhtml, many("<"), many("<>"), `${many("<")}>`);
});

test("linear: clean removes colours, titles, cut-off sequences and bidirectional marks", () => {
  assert.equal(clean("\x1b[1;31mred\x1b[0m\tend\x1b[?25l"), "red  end");
  assert.equal(clean("a\x1b]0;title\x07b\x1b]8;;http://x\x1b\\c"), "abc");
  assert.equal(clean("cut \x1b[31"), "cut [31");
  assert.equal(clean("cut \x1b]0;title"), "cut ");
  assert.equal(clean("\x1b]0;t\x1b[2Jz\x1b"), "z");
  assert.equal(clean("a\u202eb\u2066c\u2069d\u200be\u200f\x00\x7f\x9f\r\n"), "abcde");
  assert.equal(clean("é 🎉 \u2010\u2070"), "é 🎉 \u2010\u2070");
  quick(clean, `\x1b[${many("1")}`, `\x1b[${many(" ")}`, `\x1b]${many("a")}`, many("\x1b"), many("\x1b["));
});

const CHILD = fileURLToPath(new URL("./helpers/crash-child.ts", import.meta.url));

/** A temporary folder of the child's own, inside a folder that shows anything written beside it. */
function guardWorld() {
  const base = mkdtempSync(join(tmpdir(), "oracle-guard-"));
  const temp = join(base, "tmp");
  const inside = join(temp, "oracle-crash-inside");
  mkdirSync(inside, { recursive: true });
  const refused = (why: RegExp, ...args: string[]) => {
    const result = spawnSync(process.execPath, [CHILD, ...args], { encoding: "utf8", timeout: 30_000, env: { ...process.env, TMPDIR: temp, TEMP: temp, TMP: temp } });
    assert.equal(result.status, 2, `${JSON.stringify(args)}: ${result.stderr}`);
    assert.match(result.stderr, why);
  };
  return { base, temp, inside, refused };
}

test("crash child: only the name of a folder in the temporary folder is accepted", { timeout: 120_000 }, () => {
  const { base, temp, inside, refused } = guardWorld();
  const name = /must be the name/;
  refused(name);
  refused(name, "");
  refused(name, "..");
  refused(name, inside);
  refused(name, "oracle-crash-inside/..");
  refused(name, "oracle-crash-inside\\..");
  refused(name, "oracle-crash-inside\n");
  refused(name, "other-folder");
  refused(/cannot be resolved/, "oracle-crash-missing");
  // The right name passes: the refusal is about the next argument.
  refused(/unknown mode/, "oracle-crash-inside", "nonsense");
  assert.deepEqual([readdirSync(base), readdirSync(temp), readdirSync(inside)], [["tmp"], ["oracle-crash-inside"], []], "nothing was written");
});

test("crash child: a link in the temporary folder is refused", { timeout: 60_000 }, (t) => {
  const { base, temp, refused } = guardWorld();
  const outside = join(base, "outside");
  mkdirSync(outside);
  const link = join(temp, "oracle-crash-link");
  try {
    symlinkSync(outside, link, "junction");
  } catch {
    return t.skip("this system does not allow creating a link");
  }
  try {
    refused(/is a link/, "oracle-crash-link");
    assert.deepEqual(readdirSync(outside), [], "nothing was written");
  } finally {
    unlinkSync(link); // only the link: a cleaner of the temporary folder must not follow it
  }
});

const RUN = "20261220-220000Z-ab12";
const logFile = () => join(mkdtempSync(join(tmpdir(), "oracle-ledger-")), "events.jsonl");

test("verify-log: an escape code in the run id breaks the log and is not repeated", () => {
  const file = logFile();
  const ledger = Ledger.open(file, { runId: `${RUN}\x1b[2JFORGED` });
  ledger.append("run.started");
  ledger.close();
  const v = verifyLedger(file);
  assert.equal(v.ok, false);
  assert.deepEqual(v.errors, ["event 1: the run id is not valid"]);
  assert.equal(v.runId, undefined);
  assert.doesNotMatch(JSON.stringify(v), /FORGED|u001b/);
});

test("verify-log: no other text from the file is passed on either", () => {
  const bad = "\x1b]0;FORGED\x07";
  const good = { format: "oracle-evidence-log/v1" as const, seq: 1, at: "2026-12-20T22:00:00.000Z", runId: RUN, pid: 1, type: "a", data: null, prev: "0".repeat(64) };
  const line = (over: object) => JSON.stringify({ ...good, hash: hashEntry(good), ...over });
  // Date.parse accepts any text in brackets after a date, so parsing alone would not be enough.
  const lines = [line({ format: bad, seq: bad, at: `Sun Dec 20 2026 (${bad})`, hash: bad, prev: bad }), line({ runId: "20261220-220000Z-zz99", at: bad, hash: { toString: bad } }), "null", `"${bad}"`, bad];
  const v = verifyLedgerText(lines.join("\n"));
  assert.equal(v.ok, false);
  assert.equal(v.headHash, "0".repeat(64));
  assert.equal(v.firstAt, undefined);
  for (const error of ["event 1: the time is not valid", "event 1: the hash is not valid", "line 2: run id changed", "event 3: not a log entry"]) assert.ok(v.errors.includes(error), v.errors.join("; "));
  assert.doesNotMatch(JSON.stringify(v), /FORGED|u001b/);
});

test("byCodeUnit orders like .sort()", () => {
  const words = ["b", "B", "a", "A", "é", "e", "É", "z", "Z", "ä", "10", "9", "1", "_", "", "a1", "a", "😀", "\uffff", "e\u0301"];
  assert.deepEqual([...words].sort(byCodeUnit), [...words].sort());
  assert.deepEqual([...words].reverse().sort(byCodeUnit), [...words].sort());
});
