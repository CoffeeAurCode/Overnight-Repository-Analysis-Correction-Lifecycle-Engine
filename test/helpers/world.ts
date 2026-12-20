// A small, fully local world for end-to-end runs: a real git repository with real worktrees,
// diffs and commits, and stand-ins for SonarQube, Tirion, the test suite and GitHub that react to
// what the "repair" actually changed in the worktree. Time is virtual: sleeping advances the clock.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { resolveConfig, type OracleConfig } from "../../src/config.ts";
import * as git from "../../src/git.ts";
import type { PullRequestRef } from "../../src/github.ts";
import type { TirionRunSummary } from "../../src/repair/tirion.ts";
import type { Ports } from "../../src/run/ports.ts";
import type { SonarIssue } from "../../src/sonar/client.ts";
import type { TestRun } from "../../src/verify/tests.ts";

export const PROJECT = "world_demo";
export type Behaviour = "fix" | "break" | "quota" | "hang" | "nochange";

const SOURCE = `def area(w, h):
    unused = 1  # BAD_A
    return w * h


def label(x):
    return str(x)  # BAD_B


def ratio(a, b):
    return a / b  # BAD_C
`;

export function createRepo(dir: string): string {
  const repo = join(dir, "origin");
  if (existsSync(join(repo, ".git"))) return repo;
  mkdirSync(join(repo, "app"), { recursive: true });
  mkdirSync(join(repo, "tests"), { recursive: true });
  writeFileSync(join(repo, "app", "service.py"), SOURCE);
  writeFileSync(join(repo, "tests", "test_service.py"), "def test_area():\n    assert True  # BAD_D\n");
  const g = (...args: string[]) => execFileSync("git", args, { cwd: repo, stdio: "pipe" });
  g("init", "-q", "-b", "main");
  g("config", "user.name", "World Test");
  g("config", "user.email", "world@example.invalid");
  g("config", "core.autocrlf", "false");
  g("add", ".");
  g("commit", "-q", "-m", "initial");
  return repo;
}

const lineOf = (marker: string) => SOURCE.split("\n").findIndex((l) => l.includes(marker)) + 1;

export const ISSUES: SonarIssue[] = [
  { key: "ISSUE-A", rule: "python:S1481", component: `${PROJECT}:app/service.py`, project: PROJECT, line: lineOf("BAD_A"), textRange: { startLine: lineOf("BAD_A"), endLine: lineOf("BAD_A") }, message: "Remove the unused local variable \"unused\".", effort: "5min", impacts: [{ softwareQuality: "RELIABILITY", severity: "HIGH" }] },
  { key: "ISSUE-B", rule: "python:S5655", component: `${PROJECT}:app/service.py`, project: PROJECT, line: lineOf("BAD_B"), textRange: { startLine: lineOf("BAD_B"), endLine: lineOf("BAD_B") }, message: "Change this argument.", effort: "5min", impacts: [{ softwareQuality: "MAINTAINABILITY", severity: "MEDIUM" }] },
  { key: "ISSUE-C", rule: "python:S3981", component: `${PROJECT}:app/service.py`, project: PROJECT, line: lineOf("BAD_C"), textRange: { startLine: lineOf("BAD_C"), endLine: lineOf("BAD_C") }, message: "Guard this division.", effort: "10min", impacts: [{ softwareQuality: "MAINTAINABILITY", severity: "LOW" }] },
  { key: "ISSUE-D", rule: "python:S1481", component: `${PROJECT}:tests/test_service.py`, project: PROJECT, line: 2, textRange: { startLine: 2, endLine: 2 }, message: "Unused in test.", effort: "5min", impacts: [{ softwareQuality: "MAINTAINABILITY", severity: "LOW" }] }
];
const MARKER: Record<string, string> = { "ISSUE-A": "BAD_A", "ISSUE-B": "BAD_B", "ISSUE-C": "BAD_C" };

export function worldConfig(dir: string, repo: string): OracleConfig {
  return resolveConfig(
    {
      target: { repo: "owner/world", baseBranch: "main", localClone: repo },
      sonar: { organization: "org", projectKey: PROJECT },
      tests: { command: ["stand-in-tests"] },
      run: { durationHours: 6, maxRepairs: 5, maxAttemptsPerIssue: 2, minSecondsBetweenRepairs: 600, heartbeatSeconds: 3600, workDir: join(dir, "runs") },
      tirion: {
        providers: [
          { name: "pro", providerProfile: "claude-plan", model: "claude-sonnet-5-5", cooldownMinutes: 30 },
          { name: "free", providerProfile: "cerebras", model: "gpt-oss-120b", cooldownMinutes: 60 }
        ]
      }
    },
    dir,
    {}
  );
}

export interface World {
  ports: Ports;
  calls: { tirion: { issue: string; tier: string; behaviour: Behaviour }[]; scans: string[]; prs: PullRequestRef[]; comments: { number: number; body: string }[]; pushes: string[] };
  clock: { now: Date };
}

/** `script` maps issue key -> behaviours, used one per Tirion call (the last one repeats). */
export function makeWorld(script: Record<string, Behaviour[]>, startAt = "2026-12-20T22:00:00.000Z"): World {
  const clock = { now: new Date(startAt) };
  const calls: World["calls"] = { tirion: [], scans: [], prs: [], comments: [], pushes: [] };
  const scanned = new Map<string, string>(); // scope -> worktree dir
  const used: Record<string, number> = {};
  const readService = (dir: string) => readFileSync(join(dir, "app", "service.py"), "utf8");
  const tick = (ms = 1000) => (clock.now = new Date(clock.now.getTime() + ms));

  const ports: Ports = {
    now: () => new Date(clock.now),
    sleep: async (ms) => {
      tick(ms);
    },
    git: {
      ensureClone: git.ensureClone,
      fetchBaseline: async (cloneDir) => {
        const sha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: cloneDir }).toString().trim();
        return { sha, subject: "initial", committedAt: "2026-12-20T20:00:00Z" };
      },
      addWorktree: git.addWorktree,
      removeWorktree: git.removeWorktree,
      captureDiff: git.captureDiff,
      commitAll: git.commitAll,
      pushBranch: async (_w, repo, branch) => {
        calls.pushes.push(`${repo}:${branch}`);
      },
      remoteBranchSha: async () => undefined
    },
    sonar: {
      mainBranchName: async () => "main",
      async searchIssues(filter) {
        tick();
        if (filter.fixedInPullRequest) {
          const dir = scanned.get(`pr:${filter.fixedInPullRequest}`)!;
          const fixed = (filter.issues ?? []).filter((key) => !readService(dir).includes(MARKER[key] ?? "\u0000"));
          return { issues: ISSUES.filter((i) => fixed.includes(i.key)), rules: [], total: fixed.length };
        }
        const scope = filter.pullRequest ? `pr:${filter.pullRequest}` : filter.branch ? `branch:${filter.branch}` : undefined;
        if (!scope) return { issues: ISSUES, rules: ISSUES.map((i) => ({ key: i.rule, name: `Rule ${i.rule}` })), total: ISSUES.length };
        const dir = scanned.get(scope)!;
        const introduced = readService(dir).includes("NEW_SMELL") ? [{ ...ISSUES[0]!, key: "NEW-1", message: "new smell" }] : [];
        return { issues: introduced, rules: [], total: introduced.length };
      },
      rule: async (key) => ({ key, name: `Rule ${key}`, descriptionSections: [{ key: "how_to_fix", content: "<p>Do the right thing.</p>" }] }),
      issueUrl: (project, key) => `https://sonar.example/project/issues?id=${project}&open=${key}`,
      analysisUrl: (project) => `https://sonar.example/summary?id=${project}`
    },
    async scan(request) {
      tick(30_000);
      const scope = request.scope.kind === "main" ? "main" : request.scope.kind === "branch" ? `branch:${request.scope.branch}` : `pr:${request.scope.key}`;
      scanned.set(scope, request.baseDir);
      calls.scans.push(scope);
      const dirty = request.scope.kind !== "main" && readService(request.baseDir).includes("NEW_SMELL");
      return { ok: true, analysisId: `AN-${calls.scans.length}`, ceTaskId: `CE-${calls.scans.length}`, ceStatus: "SUCCESS", submittedAt: clock.now.toISOString(), executedAt: clock.now.toISOString(), gate: { status: dirty ? "ERROR" : "OK" }, scannerExitCode: 0, durationMs: 30_000 };
    },
    async tests(options): Promise<TestRun> {
      tick(20_000);
      const broken = readService(options.cwd).includes("BREAKS_TEST");
      const ids = ["tests.test_service::test_area", "tests.test_service::test_label"];
      return { configured: true, ran: true, exitCode: broken ? 1 : 0, durationMs: 20_000, total: 2, passed: broken ? 1 : 2, skipped: 0, failing: broken ? ["tests.test_service::test_label"] : [], ids };
    },
    async tirion(request): Promise<TirionRunSummary> {
      const issue = Object.keys(MARKER).find((key) => request.prompt.includes(`issue ${key} `)) ?? "?";
      const plan = script[issue] ?? ["fix"];
      const behaviour = plan[Math.min(used[issue] ?? 0, plan.length - 1)]!;
      used[issue] = (used[issue] ?? 0) + 1;
      calls.tirion.push({ issue, tier: request.tier.name, behaviour });
      writeFileSync(join(request.attemptDir, "task.md"), request.prompt);
      if (behaviour === "hang") await new Promise(() => setInterval(() => undefined, 1000));
      tick(5 * 60_000);
      const file = join(request.worktree, "app", "service.py");
      const marker = MARKER[issue]!;
      if (behaviour === "quota") return { outcome: "quota", detail: "usage limit reached", exitCode: 1, durationMs: 2000, providerRequests: 1 };
      if (behaviour === "fix") writeFileSync(file, readFileSync(file, "utf8").replace(`# ${marker}`, "# fixed"));
      if (behaviour === "break") writeFileSync(file, readFileSync(file, "utf8").replace(`# ${marker}`, "# BREAKS_TEST"));
      return {
        outcome: "success",
        exitCode: 0,
        durationMs: 300_000,
        sessionId: `sess_${issue}_${used[issue]}`,
        provider: request.tier.providerProfile,
        model: request.tier.model,
        modelSteps: 6,
        providerRequests: 6,
        tokens: { input: 90_000, output: 1_200, cachedInput: 60_000 },
        claim: { summary: `I fixed ${issue}.`, fixed: behaviour !== "nochange" }
      };
    },
    github: {
      async openPullRequest(options) {
        const existing = calls.prs.find((p) => (p as PullRequestRef & { head: string }).head === options.head);
        if (existing) return existing;
        const pr = { number: calls.prs.length + 1, url: `https://github.com/${options.repo}/pull/${calls.prs.length + 1}`, createdAt: clock.now.toISOString(), state: "OPEN", isDraft: options.draft, head: options.head };
        calls.prs.push(pr);
        return pr;
      },
      async markReady(_repo, number) {
        calls.prs.find((p) => p.number === number)!.isDraft = false;
      },
      async closePullRequest(_repo, number) {
        calls.prs.find((p) => p.number === number)!.state = "CLOSED";
      },
      async commentPullRequest(_repo, number, bodyFile) {
        calls.comments.push({ number, body: readFileSync(bodyFile, "utf8") });
      },
      async ensureLabels() {}
    }
  };
  return { ports, calls, clock };
}
