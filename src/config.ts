// O.R.A.C.L.E's run configuration: one JSON file (default `oracle.config.json`) plus secrets from
// the environment or a git-ignored `.env`. Every limit that bounds a run lives here, with safe
// defaults, so a run's behaviour can be read before it starts and is recorded in the evidence log.

import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { CLAUDE_VENDOR, DEFAULT_CLAUDE_COMMAND, DEFAULT_CLAUDE_TIMEOUT_MS } from "./agents/claude-code.ts";
import { DEFAULT_MODELS, vendorOf, type AgentRole } from "./agents/models.ts";
import { isObject } from "./util/json.ts";

export type SoftwareQuality = "SECURITY" | "RELIABILITY" | "MAINTAINABILITY";
export type ImpactSeverity = "BLOCKER" | "HIGH" | "MEDIUM" | "LOW" | "INFO";

export interface ProviderTier {
  /** Name used in logs and the report, e.g. "claude-pro-sonnet". */
  name: string;
  /** Tirion provider profile (e.g. "claude-plan", "cerebras", "google", "openrouter"). */
  providerProfile: string;
  /** Base model for Tirion's Build role on this tier. */
  model: string;
  /** Tirion reasoning effort (off, minimal, low, medium, high, ...). */
  reasoningEffort?: string;
  /** Per-repair cap on model requests for this tier (overrides `tirion.maxModelRequests`). */
  maxModelRequests?: number;
  /** Stop using the tier after this many model requests in one run (a free tier's daily allowance). */
  runRequestBudget?: number;
  /** Pass Tirion --output-schema (only for providers that support it; claude_code does not). */
  structuredOutput?: boolean;
  /** How long to rest the tier after it reports a usage or rate limit, in minutes. Doubles each time, up to 4x. */
  cooldownMinutes: number;
}

export interface OracleConfig {
  /** Absolute path of the config file's folder; relative paths in the config resolve against it. */
  baseDir: string;
  target: {
    /** GitHub repo to analyse and repair, as "owner/name". Must be public. */
    repo: string;
    /** Branch the night starts from. */
    baseBranch: string;
    /**
     * Repo the repair branches are pushed to and the PRs are opened in: one the developer owns,
     * maintains or has forked. Defaults to `repo`. PRs are never opened anywhere else.
     */
    prRepo?: string;
    /** Use this existing local clone instead of cloning into the work folder (it is never modified; worktrees are). */
    localClone?: string;
  };
  sonar: {
    hostUrl: string;
    organization: string;
    projectKey: string;
    /** Extra analysis parameters, e.g. { "sonar.sources": "src", "sonar.python.version": "3.12" }. */
    properties: Record<string, string>;
    /** Seconds to wait for the server to process an analysis. */
    analysisTimeoutSec: number;
    /**
     * Public project the baseline and every repair are analysed into, as its main branch, so they can
     * be compared on any plan (the Free plan has no branch data). Created if missing. Default
     * "<projectKey>_oracle_verify".
     */
    verifyProjectKey: string;
  };
  tests: {
    /**
     * The target's test command, run in the worktree. `{junit}` is replaced by the path of a JUnit XML
     * report and `{coverage}` by a coverage XML path, e.g.
     * ["python", "-m", "pytest", "-q", "--junitxml={junit}", "--cov=.", "--cov-report=xml:{coverage}"].
     */
    command: string[];
    timeoutSec: number;
    /** Analysis parameter that imports the coverage report, e.g. "sonar.python.coverage.reportPaths". */
    coverageProperty?: string;
    /** Path globs (simple * and **) of test files a repair may not modify or delete. */
    protectedPaths: string[];
    /**
     * Run the suite this many times on the baseline: a test that fails in ANY of them counts as a
     * known (possibly flaky) failure and is never blamed on a repair.
     */
    baselineRuns: number;
  };
  run: {
    /** The run ends when this much time has passed (it never pads: it can end earlier when the work runs out). */
    durationHours: number;
    /** At most this many issues get a repair attempt. */
    maxRepairs: number;
    /** Attempts per issue that count (provider outages don't count). */
    maxAttemptsPerIssue: number;
    /** Spread repairs over the run: at least this many seconds between repair starts. 0 = derive from duration / maxRepairs. */
    minSecondsBetweenRepairs: number;
    /** Write a heartbeat event at least this often while waiting, in seconds. */
    heartbeatSeconds: number;
    /**
     * Re-fetch the base branch this often (minutes) and, when it has new commits, analyse the new
     * commit and add its issues to the queue. 0 = one baseline for the whole run.
     */
    resyncMinutes: number;
    /** Where runs/<runId>/ folders, clones and worktrees go. */
    workDir: string;
  };
  selection: {
    qualities: SoftwareQuality[];
    /** Lowest impact severity that is considered. */
    minSeverity: ImpactSeverity;
    /** Skip issues Sonar estimates take longer than this to fix, in minutes. */
    maxEffortMinutes: number;
    /** Files one repair may touch (the issue's file plus any files on its data path). */
    maxFilesPerRepair: number;
    /** Changed lines (added + removed) one repair may produce. */
    maxChangedLines: number;
    includeRules: string[];
    excludeRules: string[];
    /** Issues SonarQube dates within this many days before the analysis count as new code. */
    newCodeDays: number;
    /** Multiplier on the impact of new-code issues, so fresh regressions are repaired first. */
    newCodeBoost: number;
  };
  tirion: {
    /** Path of the tirion executable; default "tirion" from PATH. */
    binary: string;
    access: string;
    /**
     * Tirion's shell sandbox: "required" refuses commands it cannot confine (the safe default);
     * "best-effort" is for hosts without a sandbox backend (e.g. Linux without user namespaces).
     */
    shellSandbox: "required" | "best-effort" | "off";
    timeoutSec: number;
    maxModelRequests: number;
    /** Tirion provider tiers, tried in order; a tier that hits a usage limit rests and the next is used. */
    providers: ProviderTier[];
    /** Environment variables Tirion must not see (O.R.A.C.L.E's own secrets). */
    hiddenEnv: string[];
  };
  github: {
    /** Open PRs as drafts and mark them ready only after independent verification. */
    draftPrs: boolean;
    labels: string[];
  };
  /**
   * The Omega agent team (Scout -> Planner -> Engineer before a repair, Verifier after it). It prepares
   * the work order for Tirion and can only make the verdict stricter; without it a run works as before.
   * It needs GROQ_API_KEY in the environment: without the key the team is unavailable, never an error.
   */
  agents: {
    enabled: boolean;
    /** Model chain per role as `vendor:model`, tried in order; a role left out keeps its default chain. */
    models: Record<AgentRole, string[]>;
    /** The most one call of the team (the planning team or the verifier) may take, in milliseconds. */
    timeoutMs: number;
    /**
     * The limit of one request to a `claude-code:` model, in milliseconds. A call whose chains name one gets it
     * on top of `timeoutMs`, so a Claude timeout still leaves the time for the Groq models behind it.
     */
    claudeTimeoutMs: number;
    /** The claude program, for `claude-code:` models. Default "claude" from PATH. */
    claudeBinary: string;
  };
}

const AGENT_ROLES = Object.keys(DEFAULT_MODELS) as AgentRole[];
/** The vendors a model chain may name: Groq's API, and the locally installed, signed-in `claude` program. */
const AGENT_VENDORS = ["groq", CLAUDE_VENDOR];

const SEVERITIES: ImpactSeverity[] = ["INFO", "LOW", "MEDIUM", "HIGH", "BLOCKER"];
export const severityRank = (severity: string): number => SEVERITIES.indexOf(severity as ImpactSeverity);

export const DEFAULT_PROVIDERS: ProviderTier[] = [
  { name: "claude-pro-sonnet", providerProfile: "claude-plan", model: "claude-sonnet-5-5", reasoningEffort: "medium", cooldownMinutes: 30 },
  { name: "claude-pro-haiku", providerProfile: "claude-plan", model: "claude-haiku-5-5", reasoningEffort: "medium", cooldownMinutes: 30 }
];

type DeepPartial<T> = { [K in keyof T]?: T[K] extends (infer U)[] ? U[] : T[K] extends object ? DeepPartial<T[K]> : T[K] };
export type OracleConfigInput = DeepPartial<Omit<OracleConfig, "baseDir">>;

export function defaultConfig(baseDir: string): Omit<OracleConfig, "target" | "sonar"> & {
  sonar: Omit<OracleConfig["sonar"], "projectKey" | "organization" | "verifyProjectKey"> & { organization?: string };
} {
  return {
    baseDir,
    sonar: { hostUrl: "https://sonarcloud.io", properties: {}, analysisTimeoutSec: 600 },
    tests: { command: [], timeoutSec: 900, protectedPaths: ["**/test_*.py", "**/*_test.py", "**/tests/**", "**/test/**", "**/conftest.py"], baselineRuns: 2 },
    run: { durationHours: 6, maxRepairs: 30, maxAttemptsPerIssue: 2, minSecondsBetweenRepairs: 0, heartbeatSeconds: 300, resyncMinutes: 20, workDir: "runs" },
    selection: {
      qualities: ["SECURITY", "RELIABILITY", "MAINTAINABILITY"],
      minSeverity: "LOW",
      maxEffortMinutes: 60,
      maxFilesPerRepair: 3,
      maxChangedLines: 80,
      includeRules: [],
      excludeRules: [],
      newCodeDays: 3,
      newCodeBoost: 2
    },
    tirion: {
      binary: "tirion",
      access: "workspace",
      shellSandbox: "required",
      timeoutSec: 1800,
      maxModelRequests: 40,
      providers: DEFAULT_PROVIDERS,
      hiddenEnv: ["SONAR_TOKEN", "GITHUB_TOKEN", "GH_TOKEN", "GROQ_API_KEY"]
    },
    github: { draftPrs: false, labels: ["oracle"] },
    agents: { enabled: true, models: Object.fromEntries(AGENT_ROLES.map((role) => [role, [...DEFAULT_MODELS[role]]])) as Record<AgentRole, string[]>, timeoutMs: 60_000, claudeTimeoutMs: DEFAULT_CLAUDE_TIMEOUT_MS, claudeBinary: DEFAULT_CLAUDE_COMMAND }
  };
}

export class ConfigError extends Error {}

/** Merges a parsed config file over the defaults and validates the result. */
export function resolveConfig(input: unknown, baseDir: string, env: NodeJS.ProcessEnv = process.env): OracleConfig {
  if (!isObject(input)) throw new ConfigError("The config must be a JSON object.");
  const d = defaultConfig(baseDir);
  const i = input as OracleConfigInput;
  const target = i.target ?? {};
  if (i.agents !== undefined && !isObject(i.agents)) throw new ConfigError('Invalid config:\n- "agents" must be an object like {"enabled": true, "models": {...}, "timeoutMs": 60000}');
  const config: OracleConfig = {
    baseDir,
    target: {
      repo: str(target.repo, "target.repo"),
      baseBranch: target.baseBranch ?? "main",
      ...(target.prRepo ? { prRepo: target.prRepo } : {}),
      ...(target.localClone ? { localClone: resolve(baseDir, target.localClone) } : {})
    },
    sonar: {
      hostUrl: i.sonar?.hostUrl ?? env.SONAR_HOST_URL ?? d.sonar.hostUrl,
      organization: str(i.sonar?.organization ?? env.SONAR_ORGANIZATION, "sonar.organization"),
      projectKey: str(i.sonar?.projectKey, "sonar.projectKey"),
      properties: { ...(i.sonar?.properties as Record<string, string> | undefined) },
      analysisTimeoutSec: i.sonar?.analysisTimeoutSec ?? d.sonar.analysisTimeoutSec,
      verifyProjectKey: i.sonar?.verifyProjectKey ?? `${String(i.sonar?.projectKey ?? "")}_oracle_verify`
    },
    tests: {
      command: i.tests?.command ?? d.tests.command,
      timeoutSec: i.tests?.timeoutSec ?? d.tests.timeoutSec,
      ...(i.tests?.coverageProperty ? { coverageProperty: i.tests.coverageProperty } : {}),
      protectedPaths: i.tests?.protectedPaths ?? d.tests.protectedPaths,
      baselineRuns: i.tests?.baselineRuns ?? d.tests.baselineRuns
    },
    run: { ...d.run, ...i.run, workDir: resolve(baseDir, i.run?.workDir ?? d.run.workDir) },
    selection: { ...d.selection, ...i.selection } as OracleConfig["selection"],
    tirion: {
      ...d.tirion,
      ...i.tirion,
      providers: (i.tirion?.providers as ProviderTier[] | undefined) ?? d.tirion.providers,
      hiddenEnv: [...new Set([...d.tirion.hiddenEnv, ...(i.tirion?.hiddenEnv ?? [])])]
    },
    github: { ...d.github, ...i.github } as OracleConfig["github"],
    agents: { ...d.agents, ...i.agents, models: { ...d.agents.models, ...(i.agents?.models as Partial<Record<AgentRole, string[]>> | undefined) } } as OracleConfig["agents"]
  };
  validate(config);
  return config;
}

function str(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim() === "") throw new ConfigError(`Missing required setting ${field}.`);
  return value.trim();
}

function validate(c: OracleConfig): void {
  const problems: string[] = [];
  const repoPattern = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
  if (!repoPattern.test(c.target.repo)) problems.push(`target.repo must be "owner/name", got "${c.target.repo}"`);
  if (c.target.prRepo && !repoPattern.test(c.target.prRepo)) problems.push(`target.prRepo must be "owner/name"`);
  if (!/^https?:\/\//.test(c.sonar.hostUrl)) problems.push("sonar.hostUrl must be an http(s) URL");
  if (!/^[A-Za-z0-9_.:-]{1,400}$/.test(c.sonar.projectKey)) problems.push("sonar.projectKey has characters SonarQube does not allow");
  if (!/^[A-Za-z0-9_.:-]{1,400}$/.test(c.sonar.verifyProjectKey)) problems.push("sonar.verifyProjectKey has characters SonarQube does not allow");
  if (c.sonar.verifyProjectKey === c.sonar.projectKey) problems.push("sonar.verifyProjectKey must differ from sonar.projectKey (repairs must never be analysed as the real main branch)");
  if (!(Number.isInteger(c.tests.baselineRuns) && c.tests.baselineRuns >= 1)) problems.push("tests.baselineRuns must be a whole number >= 1");
  if (!(c.run.resyncMinutes >= 0)) problems.push("run.resyncMinutes must be 0 (off) or positive");
  if (!(c.selection.newCodeDays >= 0) || !(c.selection.newCodeBoost >= 1)) problems.push("selection.newCodeDays must be >= 0 and selection.newCodeBoost >= 1");
  if (!Array.isArray(c.tests.command) || c.tests.command.some((part) => typeof part !== "string")) problems.push("tests.command must be an array of strings");
  const positive: [string, number][] = [
    ["run.durationHours", c.run.durationHours],
    ["run.maxRepairs", c.run.maxRepairs],
    ["run.maxAttemptsPerIssue", c.run.maxAttemptsPerIssue],
    ["run.heartbeatSeconds", c.run.heartbeatSeconds],
    ["selection.maxFilesPerRepair", c.selection.maxFilesPerRepair],
    ["selection.maxChangedLines", c.selection.maxChangedLines],
    ["selection.maxEffortMinutes", c.selection.maxEffortMinutes],
    ["tirion.timeoutSec", c.tirion.timeoutSec],
    ["tirion.maxModelRequests", c.tirion.maxModelRequests],
    ["tests.timeoutSec", c.tests.timeoutSec],
    ["sonar.analysisTimeoutSec", c.sonar.analysisTimeoutSec]
  ];
  for (const [name, value] of positive) if (!(typeof value === "number" && value > 0)) problems.push(`${name} must be a positive number`);
  if (severityRank(c.selection.minSeverity) < 0) problems.push(`selection.minSeverity must be one of ${SEVERITIES.join(", ")}`);
  for (const q of c.selection.qualities) if (!["SECURITY", "RELIABILITY", "MAINTAINABILITY"].includes(q)) problems.push(`unknown quality ${q}`);
  if (c.tirion.access === "full") problems.push('tirion.access "full" is not allowed: repairs must stay bounded');
  if (!["required", "best-effort", "off"].includes(c.tirion.shellSandbox)) problems.push('tirion.shellSandbox must be "required", "best-effort" or "off"');
  if (c.tirion.providers.length === 0) problems.push("tirion.providers needs at least one tier");
  const names = new Set<string>();
  for (const p of c.tirion.providers) {
    if (!p.name || !p.providerProfile || !p.model) problems.push("each tirion.providers entry needs name, providerProfile and model");
    if (names.has(p.name)) problems.push(`duplicate provider tier name ${p.name}`);
    names.add(p.name);
    if (!(p.cooldownMinutes > 0)) problems.push(`provider ${p.name}: cooldownMinutes must be positive`);
  }
  if (typeof c.agents.enabled !== "boolean") problems.push("agents.enabled must be true or false");
  if (!(typeof c.agents.timeoutMs === "number" && c.agents.timeoutMs >= 1000)) problems.push("agents.timeoutMs must be a number of at least 1000 (milliseconds)");
  if (!(typeof c.agents.claudeTimeoutMs === "number" && c.agents.claudeTimeoutMs >= 1000)) problems.push("agents.claudeTimeoutMs must be a number of at least 1000 (milliseconds)");
  if (typeof c.agents.claudeBinary !== "string" || c.agents.claudeBinary.trim() === "") problems.push("agents.claudeBinary must be the name or path of the claude program");
  if (!isObject(c.agents.models)) problems.push("agents.models must be an object with one list of models per role");
  else {
    for (const role of Object.keys(c.agents.models)) if (!AGENT_ROLES.includes(role as AgentRole)) problems.push(`agents.models.${role}: unknown role (use ${AGENT_ROLES.join(", ")})`);
    for (const role of AGENT_ROLES) {
      const chain: unknown = c.agents.models[role];
      if (!Array.isArray(chain) || chain.length === 0 || chain.some((m) => typeof m !== "string" || !/^[A-Za-z0-9_-]+:\S+$/.test(m))) problems.push(`agents.models.${role} must be a non-empty list of "vendor:model" strings`);
      else {
        for (const model of chain as string[]) if (!AGENT_VENDORS.includes(vendorOf(model))) problems.push(`agents.models.${role}: unknown vendor "${vendorOf(model)}" in "${model}" (use ${AGENT_VENDORS.join(" or ")})`);
      }
    }
  }
  if (problems.length > 0) throw new ConfigError(`Invalid config:\n- ${problems.join("\n- ")}`);
}

/** Loads `.env` next to the config (if any) into process.env without overriding set variables. */
export function loadDotEnv(dir: string): boolean {
  const file = resolve(dir, ".env");
  if (!existsSync(file)) return false;
  const before = { ...process.env };
  process.loadEnvFile(file);
  // process.loadEnvFile overrides nothing that is already set; re-assert that for older Node versions.
  for (const [key, value] of Object.entries(before)) if (value !== undefined) process.env[key] = value;
  return true;
}

export function loadConfig(path: string): OracleConfig {
  const file = resolve(path);
  if (!existsSync(file)) throw new ConfigError(`Config file not found: ${file}. Copy oracle.config.example.json to start.`);
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new ConfigError(`Config file ${file} is not valid JSON: ${(error as Error).message}`);
  }
  const baseDir = dirname(file);
  loadDotEnv(baseDir);
  return resolveConfig(parsed, baseDir);
}

/** The repo PRs go to: the configured owned/forked repo, else the target itself. */
export const prRepoOf = (config: OracleConfig): string => config.target.prRepo ?? config.target.repo;
