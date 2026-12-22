// Everything the orchestrator does to the outside world goes through these ports. The real ones
// call git, the SonarQube scanner and Web API, Tirion, the target's tests and GitHub; tests swap in
// stand-ins so a whole run (including a crash and resume) can be checked without network or quota.

import { prepareRepair, reviewRepair, teamUnavailable, vendorOf, type AgentRole, type Cooldowns, type PrepareResult, type RepairFinding, type ReviewInput, type ReviewResult, type TeamEventSink, type TeamOptions } from "../agents/index.ts";
import type { OracleConfig } from "../config.ts";
import * as git from "../git.ts";
import * as github from "../github.ts";
import { runTirion, type TirionRunRequest, type TirionRunSummary } from "../repair/tirion.ts";
import type { SonarClient, SonarIssue, SonarRule } from "../sonar/client.ts";
import { runScan, type ScanRequest, type ScanResult } from "../sonar/scanner.ts";
import { runTests, type TestCommandOptions, type TestRun } from "../verify/tests.ts";

export interface Ports {
  now(): Date;
  sleep(ms: number): Promise<void>;
  git: {
    ensureClone(repo: string, workDir: string, localClone?: string): Promise<string>;
    fetchBaseline(cloneDir: string, baseBranch: string): Promise<{ sha: string; subject: string; committedAt: string }>;
    addWorktree(cloneDir: string, path: string, branch: string, sha: string): Promise<void>;
    removeWorktree(cloneDir: string, path: string, branch?: string): Promise<void>;
    captureDiff(worktree: string, base: string): Promise<git.WorktreeDiff>;
    commitAll(worktree: string, message: string): Promise<string>;
    pushBranch(worktree: string, repo: string, branch: string): Promise<void>;
    remoteBranchSha(cwd: string, repo: string, branch: string): Promise<string | undefined>;
  };
  sonar: {
    /** The name SonarQube gives the project's main branch (may differ from git's). */
    mainBranchName(projectKey: string): Promise<string | undefined>;
    searchIssues: SonarClient["searchIssues"];
    rule(key: string): Promise<SonarRule | undefined>;
    issueUrl(projectKey: string, issueKey: string, scope?: { branch?: string; pullRequest?: string }): string;
    analysisUrl(projectKey: string, scope?: { branch?: string; pullRequest?: string }): string;
    /** Creates the public verification project if it does not exist. */
    ensureProject(key: string, name: string): Promise<{ created: boolean }>;
  };
  /** Analyses a checkout; `projectKey` defaults to the target's project. */
  scan(request: Omit<ScanRequest, "token" | "hostUrl" | "organization" | "projectKey" | "timeoutSec"> & { projectKey?: string }): Promise<ScanResult>;
  tests(options: TestCommandOptions): Promise<TestRun>;
  tirion(request: TirionRunRequest): Promise<TirionRunSummary>;
  /**
   * The Omega agent team. Neither call throws: when the team cannot be asked (switched off, no key, a
   * free tier that is down) it answers `unavailable` and the run goes on without it. `onEvent` hears of each
   * agent's turn, model failure, handoff and answer while the call is going on; a call that never reports
   * (a stand-in, a team that cannot be asked) leaves it silent, and the caller then has only the result.
   */
  team: {
    prepare(finding: RepairFinding, onEvent?: TeamEventSink): Promise<PrepareResult>;
    review(input: ReviewInput, onEvent?: TeamEventSink): Promise<ReviewResult>;
  };
  github: {
    /** The open pull requests of the PR repo. Throws when GitHub cannot be asked; the run then goes on without the answer. */
    listOpenPullRequests: typeof github.listOpenPullRequests;
    openPullRequest: typeof github.openPullRequest;
    markReady: typeof github.markReady;
    closePullRequest: typeof github.closePullRequest;
    commentPullRequest: typeof github.commentPullRequest;
    ensureLabels: typeof github.ensureLabels;
  };
}

/**
 * What the team is asked with. A missing GROQ_API_KEY rules out the Groq models only: a Claude model needs no
 * key of ours. The chains keep the models that can answer; a role with none left cannot be asked, and the
 * verifier may hand off to the planner only when the planner and the engineer behind it can answer.
 */
export function teamSetup(config: OracleConfig, env: NodeJS.ProcessEnv, cooldowns: Cooldowns, overrides: Partial<TeamOptions> = {}): { options: TeamOptions; answers: (role: AgentRole) => boolean } {
  const usable = (model: string) => vendorOf(model) !== "groq" || Boolean(env.GROQ_API_KEY);
  const models = Object.fromEntries(Object.entries(config.agents.models).map(([role, chain]) => [role, chain.filter(usable)])) as Record<AgentRole, string[]>;
  const answers = (role: AgentRole) => models[role].length > 0;
  const options: TeamOptions = {
    models,
    timeoutMs: config.agents.timeoutMs,
    cooldowns,
    claude: { command: config.agents.claudeBinary, timeoutMs: config.agents.claudeTimeoutMs, env },
    allowHandoff: answers("planner") && answers("engineer"),
    ...overrides
  };
  return { options, answers };
}

/** `teamOverrides` replaces options of the team (tests: where the claude program is). */
export function realPorts(config: OracleConfig, client: SonarClient, token: string, env: NodeJS.ProcessEnv = process.env, teamOverrides: Partial<TeamOptions> = {}): Ports {
  // One map for the whole run, so a model that answered 429 is left alone by the calls that follow.
  const cooldowns: Cooldowns = new Map();
  const setup = () => teamSetup(config, env, cooldowns, teamOverrides);
  const noKey = (...roles: AgentRole[]) => (roles.every(setup().answers) ? undefined : "GROQ_API_KEY is not set, so the agent team is not asked");
  const teamOptions = (onEvent?: TeamEventSink): TeamOptions => ({ ...setup().options, ...(onEvent ? { onEvent } : {}) });
  return {
    now: () => new Date(),
    sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
    git: {
      ensureClone: git.ensureClone,
      fetchBaseline: git.fetchBaseline,
      addWorktree: git.addWorktree,
      removeWorktree: git.removeWorktree,
      captureDiff: git.captureDiff,
      commitAll: git.commitAll,
      pushBranch: git.pushBranch,
      remoteBranchSha: git.remoteBranchSha
    },
    sonar: {
      async mainBranchName(projectKey) {
        try {
          const data = await client.get<{ branches?: { name: string; isMain: boolean }[] }>("project_branches/list", { project: projectKey });
          return data.branches?.find((b) => b.isMain)?.name;
        } catch {
          return undefined;
        }
      },
      searchIssues: (filter) => client.searchIssues(filter),
      async rule(key) {
        try {
          return await client.rule(key);
        } catch {
          return undefined;
        }
      },
      issueUrl: (projectKey, issueKey, scope) => client.issueUrl(projectKey, issueKey, scope),
      analysisUrl: (projectKey, scope) => client.analysisUrl(projectKey, scope),
      ensureProject: (key, name) => client.ensureProject(key, name)
    },
    scan: (request) =>
      runScan(
        {
          ...request,
          token,
          hostUrl: config.sonar.hostUrl,
          organization: config.sonar.organization,
          projectKey: request.projectKey ?? config.sonar.projectKey,
          timeoutSec: config.sonar.analysisTimeoutSec
        },
        client
      ),
    tests: runTests,
    tirion: (request) => runTirion(request, config.tirion),
    team: {
      prepare: async (finding, onEvent) => {
        const missing = noKey("scout", "planner", "engineer");
        return missing ? teamUnavailable(missing) : prepareRepair(finding, teamOptions(onEvent));
      },
      review: async (input, onEvent) => {
        const missing = noKey("verifier");
        return missing ? teamUnavailable(missing) : reviewRepair(input, teamOptions(onEvent));
      }
    },
    github: {
      listOpenPullRequests: github.listOpenPullRequests,
      openPullRequest: github.openPullRequest,
      markReady: github.markReady,
      closePullRequest: github.closePullRequest,
      commentPullRequest: github.commentPullRequest,
      ensureLabels: github.ensureLabels
    }
  };
}

export type { SonarIssue };
