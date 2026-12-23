// Stage 05 · Verify (tests). Runs the target's own test command in a worktree and reads the
// results from a JUnit XML report (any runner that writes one works: pytest --junitxml, jest-junit,
// go-junit-report, Maven surefire, ...). Coverage, when configured, is read from Cobertura XML.
//
// "No new test failures" compares against the baseline run on the untouched baseline commit, so a
// test that already failed before the repair does not count against it.

import { existsSync, readFileSync, rmSync } from "node:fs";
import { isAbsolute, join, relative } from "node:path";
import type { FileCoverage } from "../pipeline/prioritise.ts";
import { run } from "../util/proc.ts";
import { byCodeUnit } from "../util/text.ts";

export interface TestRun {
  configured: boolean;
  ran: boolean;
  error?: string;
  exitCode: number | null;
  durationMs: number;
  total: number;
  passed: number;
  skipped: number;
  /** Failing or erroring test ids ("classname::name"). */
  failing: string[];
  /** Every test id the report lists (to spot tests that silently disappear). */
  ids: string[];
  junitFile?: string;
  coverage?: Map<string, FileCoverage>;
}

export interface TestCommandOptions {
  command: string[];
  cwd: string;
  evidenceDir: string;
  label: string;
  timeoutSec: number;
  env?: NodeJS.ProcessEnv;
}

export async function runTests(options: TestCommandOptions): Promise<TestRun> {
  if (options.command.length === 0) {
    return { configured: false, ran: false, exitCode: null, durationMs: 0, total: 0, passed: 0, skipped: 0, failing: [], ids: [] };
  }
  const junitFile = join(options.evidenceDir, `${options.label}-junit.xml`);
  const coverageFile = join(options.evidenceDir, `${options.label}-coverage.xml`);
  rmSync(junitFile, { force: true });
  rmSync(coverageFile, { force: true });
  const [command, ...args] = options.command.map((part) => part.replaceAll("{junit}", junitFile).replaceAll("{coverage}", coverageFile));
  const result = await run(command!, args, {
    cwd: options.cwd,
    env: options.env ?? process.env,
    timeoutMs: options.timeoutSec * 1000,
    stdoutFile: join(options.evidenceDir, `${options.label}-tests.log`),
    stderrFile: join(options.evidenceDir, `${options.label}-tests.err.log`)
  });
  const base = { configured: true, exitCode: result.exitCode, durationMs: result.durationMs };
  if (result.spawnError) return { ...base, ran: false, error: `could not start ${command}: ${result.spawnError}`, total: 0, passed: 0, skipped: 0, failing: [], ids: [] };
  if (result.timedOut) return { ...base, ran: false, error: `timed out after ${options.timeoutSec}s`, total: 0, passed: 0, skipped: 0, failing: [], ids: [] };
  const coverage = existsSync(coverageFile) ? parseCobertura(readFileSync(coverageFile, "utf8"), options.cwd) : undefined;
  if (existsSync(junitFile)) {
    const parsed = parseJUnit(readFileSync(junitFile, "utf8"));
    return { ...base, ran: true, ...parsed, junitFile, ...(coverage ? { coverage } : {}) };
  }
  // No JUnit report: only the exit code is known.
  if (result.exitCode === 0) return { ...base, ran: true, total: 0, passed: 0, skipped: 0, failing: [], ids: [], ...(coverage ? { coverage } : {}) };
  return { ...base, ran: false, error: `exit ${result.exitCode} and no JUnit report was written`, total: 0, passed: 0, skipped: 0, failing: [], ids: [] };
}

export function parseJUnit(xml: string): { total: number; passed: number; skipped: number; failing: string[]; ids: string[] } {
  const failing: string[] = [];
  const ids: string[] = [];
  let total = 0;
  let skipped = 0;
  const testcase = /<testcase\b([^>]*?)(\/>|>([\s\S]*?)<\/testcase>)/g;
  for (const match of xml.matchAll(testcase)) {
    total += 1;
    const attrs = match[1] ?? "";
    const body = match[3] ?? "";
    const attr = (name: string) => new RegExp(`\\b${name}="([^"]*)"`).exec(attrs)?.[1];
    const id = `${decodeXml(attr("classname") ?? attr("file") ?? "")}::${decodeXml(attr("name") ?? "?")}`;
    ids.push(id);
    if (/<(failure|error)\b/.test(body)) failing.push(id);
    else if (/<skipped\b/.test(body)) skipped += 1;
  }
  return { total, passed: total - failing.length - skipped, skipped, failing: [...new Set(failing)].sort(byCodeUnit), ids: [...new Set(ids)].sort(byCodeUnit) };
}

/** Line coverage per repo-relative file from a Cobertura XML report (pytest-cov, coverage.py, istanbul ...). */
export function parseCobertura(xml: string, repoDir: string): Map<string, FileCoverage> {
  const sources = [...xml.matchAll(/<source>([^<]*)<\/source>/g)].map((m) => decodeXml(m[1]!.trim()));
  const out = new Map<string, FileCoverage>();
  for (const match of xml.matchAll(/<class\b[^>]*?\bfilename="([^"]*)"[^>]*?\bline-rate="([^"]*)"/g)) {
    const filename = decodeXml(match[1]!).replace(/\\/g, "/");
    const rate = Number(match[2]);
    if (Number.isNaN(rate)) continue;
    let path = filename;
    for (const source of sources) {
      const absolute = isAbsolute(filename) ? filename : join(source, filename);
      const rel = relative(repoDir, absolute).replace(/\\/g, "/");
      if (!rel.startsWith("..") && !isAbsolute(rel)) {
        path = rel;
        break;
      }
    }
    const previous = out.get(path);
    out.set(path, { lineRate: previous ? Math.min(previous.lineRate, rate) : rate });
  }
  return out;
}

const decodeXml = (text: string) => text.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

/**
 * Tests that passed on the baseline but fail after the repair, plus tests that passed on the
 * baseline and are missing afterwards (a test that stops being collected is not a pass).
 */
export function newlyFailing(after: Pick<TestRun, "failing" | "ids">, baseline: Pick<TestRun, "failing" | "ids">): string[] {
  const failedBefore = new Set(baseline.failing);
  const presentAfter = new Set(after.ids);
  const failing = after.failing.filter((id) => !failedBefore.has(id));
  const missing = baseline.ids.filter((id) => !failedBefore.has(id) && !presentAfter.has(id)).map((id) => `${id} (no longer runs)`);
  return [...failing, ...missing];
}
