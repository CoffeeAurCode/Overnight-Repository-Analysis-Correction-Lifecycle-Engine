// Read-only SonarQube Web API client (v1). O.R.A.C.L.E reads issues, rules and analysis results;
// it never transitions issues or changes gates. Those are human decisions.

import { trimTrailingSlashes } from "../util/text.ts";

export interface TextRange {
  startLine: number;
  endLine: number;
  startOffset?: number;
  endOffset?: number;
}

export interface FlowLocation {
  component: string;
  textRange?: TextRange;
  msg?: string;
}

export interface Impact {
  softwareQuality: "SECURITY" | "RELIABILITY" | "MAINTAINABILITY";
  severity: "BLOCKER" | "HIGH" | "MEDIUM" | "LOW" | "INFO";
}

export interface SonarIssue {
  key: string;
  rule: string;
  component: string;
  project: string;
  line?: number;
  hash?: string;
  textRange?: TextRange;
  flows?: { locations: FlowLocation[] }[];
  message: string;
  effort?: string;
  tags?: string[];
  impacts?: Impact[];
  issueStatus?: string;
  status?: string;
  type?: string;
  severity?: string;
  cleanCodeAttribute?: string;
  creationDate?: string;
}

export interface SonarRule {
  key: string;
  name: string;
  lang?: string;
  htmlDesc?: string;
  mdDesc?: string;
  descriptionSections?: { key: string; content: string; context?: { displayName: string; key: string } }[];
}

export interface CeTask {
  id: string;
  type?: string;
  componentKey?: string;
  status: "PENDING" | "IN_PROGRESS" | "SUCCESS" | "FAILED" | "CANCELED";
  analysisId?: string;
  submittedAt?: string;
  executedAt?: string;
  errorMessage?: string;
  branch?: string;
  pullRequest?: string;
}

export interface GateStatus {
  status: "OK" | "WARN" | "ERROR" | "NONE";
  conditions?: { metricKey: string; status: string; actualValue?: string; errorThreshold?: string; comparator?: string }[];
}

export type FetchLike = (url: string, init?: { headers?: Record<string, string> }) => Promise<{
  ok: boolean;
  status: number;
  statusText: string;
  json(): Promise<unknown>;
  text(): Promise<string>;
}>;

export interface SonarClientOptions {
  hostUrl: string;
  organization: string;
  token?: string;
  fetch?: FetchLike;
  /** Wait between retries of 429/503 answers, for tests. */
  sleep?: (ms: number) => Promise<void>;
}

export class SonarApiError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

const sleepReal = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

export class SonarClient {
  private readonly options: SonarClientOptions;
  constructor(options: SonarClientOptions) {
    this.options = options;
  }

  get hostUrl(): string {
    return trimTrailingSlashes(this.options.hostUrl);
  }

  async get<T>(path: string, params: Record<string, string | number | boolean | undefined>): Promise<T> {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) if (value !== undefined) query.set(key, String(value));
    const url = `${this.hostUrl}/api/${path}?${query}`;
    const headers: Record<string, string> = this.options.token ? { Authorization: `Bearer ${this.options.token}` } : {};
    const doFetch = this.options.fetch ?? (fetch as unknown as FetchLike);
    const sleep = this.options.sleep ?? sleepReal;
    for (let attempt = 1; ; attempt++) {
      let response;
      try {
        response = await doFetch(url, { headers });
      } catch (error) {
        if (attempt < 5) {
          await sleep(2000 * attempt);
          continue;
        }
        throw new SonarApiError(`Cannot reach SonarQube at ${this.hostUrl}: ${(error as Error).message}`, 0);
      }
      if (response.ok) return (await response.json()) as T;
      if ((response.status === 503 || response.status === 429 || response.status >= 500) && attempt < 5) {
        await sleep(2000 * attempt);
        continue;
      }
      const body = (await response.text()).slice(0, 400);
      throw new SonarApiError(`SonarQube ${path} answered ${response.status} ${response.statusText}: ${body}`, response.status);
    }
  }

  /** A form-encoded POST (the Web API's write convention). Used only to create the scratch project. */
  async post<T>(path: string, form: Record<string, string>): Promise<T | undefined> {
    const url = `${this.hostUrl}/api/${path}`;
    const response = await fetch(url, {
      method: "POST",
      headers: { ...(this.options.token ? { Authorization: `Bearer ${this.options.token}` } : {}), "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(form).toString()
    });
    const text = await response.text();
    if (!response.ok) throw new SonarApiError(`SonarQube ${path} answered ${response.status} ${response.statusText}: ${text.slice(0, 400)}`, response.status);
    return text ? (JSON.parse(text) as T) : undefined;
  }

  /**
   * Makes sure the verification ("scratch") project exists, as a PUBLIC project: on the Free plan
   * public projects are unlimited, while private ones count against a 50k-line limit.
   */
  async ensureProject(key: string, name: string): Promise<{ created: boolean; visibility?: string }> {
    const found = await this.get<{ components?: { key: string; visibility?: string }[] }>("projects/search", { organization: this.options.organization, projects: key });
    const existing = found.components?.find((c) => c.key === key);
    if (existing) {
      if (existing.visibility && existing.visibility !== "public") throw new SonarApiError(`the verification project ${key} exists but is ${existing.visibility}; make it public or choose another sonar.verifyProjectKey`, 0);
      return { created: false, visibility: existing.visibility ?? "public" };
    }
    await this.post("projects/create", { organization: this.options.organization, project: key, name, visibility: "public" });
    return { created: true, visibility: "public" };
  }

  /** Every issue matching the filter, across pages (500 per page). */
  async searchIssues(filter: {
    projectKey: string;
    branch?: string;
    pullRequest?: string;
    fixedInPullRequest?: string;
    issues?: string[];
    issueStatuses?: string[];
    impactSoftwareQualities?: string[];
    rules?: string[];
  }): Promise<{ issues: SonarIssue[]; rules: SonarRule[]; total: number }> {
    const issues: SonarIssue[] = [];
    const rules = new Map<string, SonarRule>();
    let total = 0;
    for (let page = 1; page <= 20; page++) {
      const data = await this.get<{ issues: SonarIssue[]; rules?: SonarRule[]; paging?: { total: number }; total?: number }>("issues/search", {
        componentKeys: filter.projectKey,
        organization: this.options.organization,
        branch: filter.branch,
        pullRequest: filter.pullRequest,
        // Note: SonarQube Cloud silently ignores fixedInPullRequest (checked 2026-12-21: a non-existent
        // PR id returned every issue), so O.R.A.C.L.E never relies on it.
        fixedInPullRequest: filter.fixedInPullRequest,
        issues: filter.issues?.join(","),
        issueStatuses: filter.issueStatuses?.join(","),
        impactSoftwareQualities: filter.impactSoftwareQualities?.join(","),
        rules: filter.rules?.join(","),
        additionalFields: "rules",
        ps: 500,
        p: page
      });
      issues.push(...data.issues);
      for (const rule of data.rules ?? []) rules.set(rule.key, rule);
      total = data.paging?.total ?? data.total ?? issues.length;
      if (data.issues.length === 0 || page * 500 >= total) break;
    }
    return { issues, rules: [...rules.values()], total };
  }

  async rule(key: string): Promise<SonarRule> {
    const data = await this.get<{ rule: SonarRule }>("rules/show", { key, organization: this.options.organization });
    return data.rule;
  }

  async ceTask(id: string): Promise<CeTask> {
    const data = await this.get<{ task: CeTask }>("ce/task", { id });
    return data.task;
  }

  async gateForAnalysis(analysisId: string): Promise<GateStatus> {
    const data = await this.get<{ projectStatus: GateStatus }>("qualitygates/project_status", { analysisId });
    return data.projectStatus;
  }

  /** Lines of a file as stored by the last analysis (Cloud has no sources/raw), HTML stripped. */
  async sourceLines(componentKey: string, from: number, to: number, branch?: string): Promise<{ line: number; text: string }[]> {
    const data = await this.get<{ sources?: { line: number; code?: string }[] }>("sources/lines", { key: componentKey, from, to, branch });
    return (data.sources ?? []).map((row) => ({ line: row.line, text: unhtml(row.code ?? "") }));
  }

  issueUrl(projectKey: string, issueKey: string, scope?: { branch?: string; pullRequest?: string }): string {
    const extra = scope?.pullRequest ? `&pullRequest=${encodeURIComponent(scope.pullRequest)}` : scope?.branch ? `&branch=${encodeURIComponent(scope.branch)}` : "";
    return `${this.hostUrl}/project/issues?id=${encodeURIComponent(projectKey)}&open=${encodeURIComponent(issueKey)}${extra}`;
  }

  analysisUrl(projectKey: string, scope?: { branch?: string; pullRequest?: string }): string {
    if (scope?.pullRequest) return `${this.hostUrl}/summary/new_code?id=${encodeURIComponent(projectKey)}&pullRequest=${encodeURIComponent(scope.pullRequest)}`;
    if (scope?.branch) return `${this.hostUrl}/summary/new_code?id=${encodeURIComponent(projectKey)}&branch=${encodeURIComponent(scope.branch)}`;
    return `${this.hostUrl}/summary/overall?id=${encodeURIComponent(projectKey)}`;
  }
}

/** Removes `<...>` tags (never the empty `<>`). Plain searches, because the pattern takes quadratic time. */
function stripTags(text: string): string {
  let out = "";
  let copied = 0;
  for (let open = text.indexOf("<"); open >= 0; ) {
    const close = text.indexOf(">", open + 1);
    if (close < 0) break;
    if (close > open + 1) {
      out += text.slice(copied, open);
      copied = close + 1;
    }
    open = text.indexOf("<", close + 1);
  }
  return out + text.slice(copied);
}

export function unhtml(text: string): string {
  return stripTags(text)
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

/** The repo-relative path of a component key ("project:path/to/file.py" -> "path/to/file.py"). */
export function componentPath(component: string, projectKey: string): string {
  return component.startsWith(`${projectKey}:`) ? component.slice(projectKey.length + 1) : component.replace(/^[^:]*:/, "");
}

/** Plain-text rule guidance for the repair prompt: the "how to fix" section when there is one. */
export function ruleGuidance(rule: SonarRule | undefined, maxChars = 4000): string {
  if (!rule) return "";
  const sections = rule.descriptionSections ?? [];
  const pick = (key: string) => sections.filter((s) => s.key === key).map((s) => unhtml(s.content)).join("\n\n");
  const text =
    [pick("root_cause"), pick("how_to_fix")].filter(Boolean).join("\n\nHow to fix:\n") ||
    unhtml(rule.htmlDesc ?? rule.mdDesc ?? "");
  const compact = text.replace(/\n{3,}/g, "\n\n").trim();
  return compact.length > maxChars ? `${compact.slice(0, maxChars)}\n[...]` : compact;
}
