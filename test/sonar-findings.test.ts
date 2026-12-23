// The fixes for what SonarQube found in this repository: same behaviour, in linear time.

import { test } from "node:test";
import assert from "node:assert/strict";
import { extractJson, normalisePath } from "../src/agents/answers.ts";
import { waitHint } from "../src/agents/models.ts";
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

test("byCodeUnit orders like .sort()", () => {
  const words = ["b", "B", "a", "A", "é", "e", "É", "z", "Z", "ä", "10", "9", "1", "_", "", "a1", "a", "😀", "\uffff", "e\u0301"];
  assert.deepEqual([...words].sort(byCodeUnit), [...words].sort());
  assert.deepEqual([...words].reverse().sort(byCodeUnit), [...words].sort());
});
