// A small, fully local world for end-to-end runs: a real git repository with real worktrees,
// diffs and commits, and stand-ins for SonarQube, Tirion, the test suite and GitHub that react to
// what is actually in the analysed code. Time is virtual: sleeping advances the clock, and
// scheduled events (e.g. a developer pushing a new bug mid-run) fire as the clock passes them.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { teamUnavailable } from "../../src/agents/index.ts";
import { resolveConfig, type OracleConfig } from "../../src/config.ts";
import * as git from "../../src/git.ts";
import type { OpenPullRequest, PullRequestRef } from "../../src/github.ts";
import type { TirionRunSummary } from "../../src/repair/tirion.ts";
import type { Ports } from "../../src/run/ports.ts";
import type { SonarIssue } from "../../src/sonar/client.ts";
import type { TestRun } from "../../src/verify/tests.ts";

export const PROJECT = "world_demo";
export const VERIFY = `${PROJECT}_oracle_verify`;
export type Behaviour = "fix" | "break" | "quota" | "hang" | "nochange" | "smell" | "stream";

const SOURCE = `def area(w, h):
    unused = 1  # BAD_A
    return w * h


def label(x):
    return str(x)  # BAD_B


def ratio(a, b):
    return a / b  # BAD_C
`;

/** The issues the stand-in SonarQube reports for each marker found in the analysed code. */
const MARKERS: Record<string, { key: string; rule: string; impact: SonarIssue["impacts"]; effort: string; createdAt: string }> = {
  BAD_A: { key: "ISSUE-A", rule: "python:S1481", impact: [{ softwareQuality: "RELIABILITY", severity: "HIGH" }], effort: "5min", createdAt: "2026-01-01T00:00:00+0000" },
  BAD_B: { key: "ISSUE-B", rule: "python:S5655", impact: [{ softwareQuality: "MAINTAINABILITY", severity: "MEDIUM" }], effort: "5min", createdAt: "2026-01-01T00:00:00+0000" },
  BAD_C: { key: "ISSUE-C", rule: "python:S3981", impact: [{ softwareQuality: "MAINTAINABILITY", severity: "LOW" }], effort: "10min", createdAt: "2026-01-01T00:00:00+0000" },
  BAD_D: { key: "ISSUE-D", rule: "python:S1481", impact: [{ softwareQuality: "MAINTAINABILITY", severity: "LOW" }], effort: "5min", createdAt: "2026-01-01T00:00:00+0000" },
  BAD_E: { key: "ISSUE-E", rule: "python:S1143", impact: [{ softwareQuality: "MAINTAINABILITY", severity: "LOW" }], effort: "5min", createdAt: "NOW" },
  NEW_SMELL: { key: "SMELL", rule: "python:S9999", impact: [{ softwareQuality: "MAINTAINABILITY", severity: "LOW" }], effort: "5min", createdAt: "NOW" }
};
export const ISSUE_KEYS = ["ISSUE-A", "ISSUE-B", "ISSUE-C", "ISSUE-D", "ISSUE-E"];

export function createRepo(dir: string): string {
  const repo = join(dir, "origin");
  if (existsSync(join(repo, ".git"))) return repo;
  mkdirSync(join(repo, "app"), { recursive: true });
  mkdirSync(join(repo, "tests"), { recursive: true });
  writeFileSync(join(repo, "app", "service.py"), SOURCE);
  writeFileSync(join(repo, "app", "extra.py"), "def extra():\n    return 1\n");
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

/** A developer pushes a new bug (BAD_E in app/extra.py) to the base branch. */
export function pushNewBug(repo: string): void {
  writeFileSync(join(repo, "app", "extra.py"), "def extra():\n    try:\n        return 1\n    finally:\n        return 2  # BAD_E\n");
  execFileSync("git", ["commit", "-q", "-am", "add a new bug"], { cwd: repo, stdio: "pipe" });
}

export function worldConfig(dir: string, repo: string, over: { resyncMinutes?: number; durationHours?: number; maxRepairs?: number } = {}): OracleConfig {
  return resolveConfig(
    {
      target: { repo: "owner/world", baseBranch: "main", localClone: repo },
      sonar: { organization: "org", projectKey: PROJECT },
      tests: { command: ["stand-in-tests"], baselineRuns: 2 },
      run: { durationHours: over.durationHours ?? 6, maxRepairs: over.maxRepairs ?? 5, maxAttemptsPerIssue: 2, minSecondsBetweenRepairs: 600, heartbeatSeconds: 3600, resyncMinutes: over.resyncMinutes ?? 0, workDir: join(dir, "runs") },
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
  calls: { tirion: { issue: string; tier: string; behaviour: Behaviour; resume: boolean }[]; scans: string[]; prs: (PullRequestRef & { head: string; draft: boolean })[]; pushes: string[]; projects: string[]; team: { prepare: string[]; review: string[] }; openPrs: OpenPullRequest[]; openPrListings: number; openPrError?: string };
  clock: { now: Date };
  /** Runs `fn` once the virtual clock passes `at`. */
  at(at: string, fn: () => void): void;
  /** How often the baseline test runs are asked for (to check repeated baseline runs). */
  testRuns: { cwd: string; label: string }[];
}

/** `script` maps issue key -> behaviours, used one per Tirion call (the last one repeats). */
export function makeWorld(script: Record<string, Behaviour[]>, startAt = "2026-12-20T22:00:00.000Z", flakyBaselineTest = false): World {
  const clock = { now: new Date(startAt) };
  const calls: World["calls"] = { tirion: [], scans: [], prs: [], pushes: [], projects: [], team: { prepare: [], review: [] }, openPrs: [], openPrListings: 0 };
  const testRuns: World["testRuns"] = [];
  const scheduled: { at: number; fn: () => void; done: boolean }[] = [];
  const lastScan = new Map<string, string>(); // project key -> analysed directory
  const used: Record<string, number> = {};
  const tick = (ms = 1000) => {
    clock.now = new Date(clock.now.getTime() + ms);
    for (const s of scheduled) if (!s.done && clock.now.getTime() >= s.at) {
      s.done = true;
      s.fn();
    }
  };

  /** What the stand-in SonarQube reports for a checkout: one issue per marker, at its real line. */
  function issuesFor(dir: string, project: string): SonarIssue[] {
    const out: SonarIssue[] = [];
    for (const file of ["app/service.py", "app/extra.py", "tests/test_service.py"]) {
      const path = join(dir, file);
      if (!existsSync(path)) continue;
      readFileSync(path, "utf8").split("\n").forEach((text, index) => {
        for (const [marker, m] of Object.entries(MARKERS)) {
          if (!text.includes(`# ${marker}`)) continue;
          const line = index + 1;
          out.push({
            key: project === PROJECT ? m.key : `${m.key}-v`,
            rule: m.rule,
            component: `${project}:${file}`,
            project,
            line,
            hash: Buffer.from(text.trim()).toString("base64").slice(0, 16),
            textRange: { startLine: line, endLine: line },
            message: `${m.rule} issue (${marker})`,
            effort: m.effort,
            impacts: m.impact,
            creationDate: m.createdAt === "NOW" ? clock.now.toISOString() : m.createdAt
          });
        }
      });
    }
    return out;
  }

  const readService = (dir: string) => readFileSync(join(dir, "app", "service.py"), "utf8");

  const ports: Ports = {
    now: () => new Date(clock.now),
    sleep: async (ms) => {
      tick(ms);
    },
    git: {
      ensureClone: git.ensureClone,
      fetchBaseline: async (cloneDir) => {
        const [sha, subject] = execFileSync("git", ["log", "-1", "--format=%H%x00%s"], { cwd: cloneDir }).toString().trim().split("\0");
        return { sha: sha!, subject: subject ?? "", committedAt: clock.now.toISOString() };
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
        const dir = lastScan.get(filter.projectKey);
        if (!dir) return { issues: [], rules: [], total: 0 };
        const issues = issuesFor(dir, filter.projectKey);
        return { issues, rules: [...new Set(issues.map((i) => i.rule))].map((key) => ({ key, name: `Rule ${key}` })), total: issues.length };
      },
      rule: async (key) => ({ key, name: `Rule ${key}`, descriptionSections: [{ key: "how_to_fix", content: "<p>Do the right thing.</p>" }] }),
      issueUrl: (project, key) => `https://sonar.example/project/issues?id=${project}&open=${key}`,
      analysisUrl: (project) => `https://sonar.example/summary?id=${project}`,
      ensureProject: async (key) => {
        const created = !calls.projects.includes(key);
        if (created) calls.projects.push(key);
        return { created };
      }
    },
    async scan(request) {
      tick(30_000);
      const project = request.projectKey ?? PROJECT;
      lastScan.set(project, request.baseDir);
      calls.scans.push(`${project}@${request.scope.kind}`);
      return { ok: true, analysisId: `AN-${calls.scans.length}`, ceTaskId: `CE-${calls.scans.length}`, ceStatus: "SUCCESS", submittedAt: clock.now.toISOString(), executedAt: clock.now.toISOString(), gate: { status: "OK" }, scannerExitCode: 0, durationMs: 30_000 };
    },
    async tests(options): Promise<TestRun> {
      tick(20_000);
      testRuns.push({ cwd: options.cwd, label: options.label });
      const broken = readService(options.cwd).includes("BREAKS_TEST");
      const ids = ["tests.test_service::test_area", "tests.test_service::test_label", "tests.test_service::test_latency"];
      // A flaky test: fails in the 2nd baseline run and in every repair run.
      const flakyFails = flakyBaselineTest && options.label !== "baseline";
      const failing = [...(broken ? ["tests.test_service::test_label"] : []), ...(flakyFails ? ["tests.test_service::test_latency"] : [])];
      return { configured: true, ran: true, exitCode: failing.length ? 1 : 0, durationMs: 20_000, total: ids.length, passed: ids.length - failing.length, skipped: 0, failing, ids };
    },
    async tirion(request): Promise<TirionRunSummary> {
      const issue = ISSUE_KEYS.find((key) => request.prompt.includes(`issue ${key} `)) ?? "?";
      const plan = script[issue] ?? ["fix"];
      const behaviour = plan[Math.min(used[issue] ?? 0, plan.length - 1)]!;
      used[issue] = (used[issue] ?? 0) + 1;
      calls.tirion.push({ issue, tier: request.tier.name, behaviour, resume: request.resume ?? false });
      writeFileSync(join(request.attemptDir, "task.md"), request.prompt);
      if (behaviour === "hang") await new Promise(() => setInterval(() => undefined, 1000));
      tick(5 * 60_000);
      if (behaviour === "quota") return { outcome: "quota", detail: "usage limit reached", exitCode: 1, durationMs: 2000, providerRequests: 1 };
      if (behaviour === "stream") return { outcome: "provider_unavailable", detail: "provider stream failed", exitCode: 1, durationMs: 200_000, providerRequests: 8 };
      const marker = Object.entries(MARKERS).find(([, m]) => m.key === issue)?.[0] ?? "";
      for (const file of ["app/service.py", "app/extra.py"]) {
        const path = join(request.worktree, file);
        const text = readFileSync(path, "utf8");
        if (!text.includes(`# ${marker}`)) continue;
        const replacement = behaviour === "fix" ? "# fixed" : behaviour === "break" ? "# BREAKS_TEST" : behaviour === "smell" ? "# NEW_SMELL" : `# ${marker}`;
        if (behaviour === "nochange") break;
        writeFileSync(path, text.replace(`# ${marker}`, replacement));
      }
      return {
        outcome: "success",
        exitCode: 0,
        durationMs: 300_000,
        ...(request.resume ? { continued: 1 } : {}),
        sessionId: `sess_${issue}_${used[issue]}`,
        provider: request.tier.providerProfile,
        model: request.tier.model,
        modelSteps: 6,
        providerRequests: 6,
        tokens: { input: 90_000, output: 1_200, cachedInput: 60_000 },
        claim: { summary: `I fixed ${issue}.`, fixed: behaviour !== "nochange" }
      };
    },
    // By default there is no planning (unavailable) and the verifier has no objection, so a run is decided by the fixed policy alone
    // (an unavailable verifier would send every passing fix to a person); tests that want a team replace this.
    team: {
      prepare: async (finding) => {
        calls.team.prepare.push(finding.task.issueKey);
        return teamUnavailable("no agent team in this world");
      },
      review: async (input) => {
        calls.team.review.push(input.task.issueKey);
        return { kind: "confirm", reasons: [], trace: teamUnavailable("").trace };
      }
    },
    github: {
      // By default nothing is open yet, so existing tests keep their meaning; a test that wants open pull requests sets `calls.openPrs`.
      async listOpenPullRequests() {
        calls.openPrListings += 1;
        if (calls.openPrError) throw new Error(calls.openPrError);
        return [...calls.openPrs];
      },
      async openPullRequest(options) {
        const existing = calls.prs.find((p) => p.head === options.head);
        if (existing) return existing;
        const pr = { number: calls.prs.length + 1, url: `https://github.com/${options.repo}/pull/${calls.prs.length + 1}`, createdAt: clock.now.toISOString(), state: "OPEN", isDraft: options.draft, head: options.head, draft: options.draft };
        calls.prs.push(pr);
        return pr;
      },
      async markReady() {},
      async closePullRequest() {},
      async commentPullRequest() {},
      async ensureLabels() {}
    }
  };
  return {
    ports,
    calls,
    clock,
    testRuns,
    at(at, fn) {
      scheduled.push({ at: Date.parse(at), fn, done: false });
    }
  };
}
