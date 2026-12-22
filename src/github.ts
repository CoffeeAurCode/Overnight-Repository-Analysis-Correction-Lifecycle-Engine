// Pull requests through the GitHub CLI (`gh`), which handles authentication on every OS.
// PRs are only ever opened in the configured PR repo: one the developer owns, maintains or forked.

import { run, runChecked } from "./util/proc.ts";

export interface PullRequestRef {
  number: number;
  url: string;
  createdAt: string;
  state: string;
  isDraft?: boolean;
}

const gh = (args: string[], timeoutMs = 120_000) => runChecked("gh", args, { timeoutMs });

/** The PR for this head branch in the repo, if one exists (any state). Makes "open a PR" idempotent. */
export async function findPullRequest(repo: string, headBranch: string): Promise<PullRequestRef | undefined> {
  const result = await gh(["pr", "list", "--repo", repo, "--head", headBranch, "--state", "all", "--json", "number,url,createdAt,state,isDraft", "--limit", "1"]);
  const list = JSON.parse(result.stdout || "[]") as PullRequestRef[];
  return list[0];
}

/** An open pull request, as far as the repair queue needs to know it. */
export interface OpenPullRequest {
  number: number;
  url: string;
  headRefName: string;
  body: string;
}

/** How many open pull requests are read. A repository with more than this has more than one night's work waiting. */
const OPEN_PR_LIMIT = 500;

/** The open pull requests of the repo (closed and merged ones are not listed). Throws when GitHub cannot be asked. */
export async function listOpenPullRequests(repo: string): Promise<OpenPullRequest[]> {
  // Bodies are long; the default capture would cut the JSON off and make it unreadable.
  const result = await runChecked("gh", ["pr", "list", "--repo", repo, "--state", "open", "--json", "number,url,headRefName,body", "--limit", String(OPEN_PR_LIMIT)], { timeoutMs: 120_000, maxCapture: 100_000_000 });
  const list = JSON.parse(result.stdout || "[]") as Partial<OpenPullRequest>[];
  if (!Array.isArray(list)) throw new Error("gh pr list did not answer with a list");
  return list.map((pr) => ({ number: Number(pr.number), url: String(pr.url ?? ""), headRefName: String(pr.headRefName ?? ""), body: String(pr.body ?? "") }));
}

export async function openPullRequest(options: {
  repo: string;
  head: string;
  base: string;
  title: string;
  bodyFile: string;
  draft: boolean;
  labels: string[];
}): Promise<PullRequestRef> {
  const existing = await findPullRequest(options.repo, options.head);
  if (existing) return existing;
  const args = ["pr", "create", "--repo", options.repo, "--head", options.head, "--base", options.base, "--title", options.title, "--body-file", options.bodyFile];
  if (options.draft) args.push("--draft");
  for (const label of options.labels) args.push("--label", label);
  let created = await run("gh", args, { timeoutMs: 120_000 });
  if (created.exitCode !== 0 && options.labels.length > 0 && /label/i.test(created.stderr)) {
    // A missing label must not cost the repair its PR: retry without labels.
    created = await run("gh", args.filter((_, i) => !(args[i] === "--label" || args[i - 1] === "--label")), { timeoutMs: 120_000 });
  }
  if (created.exitCode !== 0) throw new Error(`gh pr create failed: ${created.stderr.trim().slice(-800)}`);
  const found = await findPullRequest(options.repo, options.head);
  if (!found) throw new Error(`gh pr create reported success but no PR was found for ${options.head}`);
  return found;
}

/** Creates the labels O.R.A.C.L.E puts on its PRs, if they are missing. Failure is not fatal. */
export async function ensureLabels(repo: string, labels: string[]): Promise<void> {
  for (const label of labels) {
    await run("gh", ["label", "create", label, "--repo", repo, "--color", "5319e7", "--description", "Opened by O.R.A.C.L.E", "--force"], { timeoutMs: 60_000 });
  }
}

export async function markReady(repo: string, number: number): Promise<void> {
  await gh(["pr", "ready", String(number), "--repo", repo]);
}

export async function closePullRequest(repo: string, number: number, comment: string): Promise<void> {
  await gh(["pr", "close", String(number), "--repo", repo, "--comment", comment]);
}

export async function commentPullRequest(repo: string, number: number, bodyFile: string): Promise<void> {
  await gh(["pr", "comment", String(number), "--repo", repo, "--body-file", bodyFile]);
}

export async function ghStatus(): Promise<{ installed: boolean; authenticated: boolean; version?: string }> {
  const version = await run("gh", ["--version"], { timeoutMs: 30_000 });
  if (version.exitCode !== 0) return { installed: false, authenticated: false };
  const auth = await run("gh", ["auth", "status"], { timeoutMs: 30_000 });
  return { installed: true, authenticated: auth.exitCode === 0, version: version.stdout.split(/\r?\n/)[0]?.trim() ?? "" };
}

export async function repoVisibility(repo: string): Promise<{ exists: boolean; isPrivate?: boolean; defaultBranch?: string; canPush?: boolean }> {
  const result = await run("gh", ["repo", "view", repo, "--json", "isPrivate,defaultBranchRef,viewerPermission"], { timeoutMs: 60_000 });
  if (result.exitCode !== 0) return { exists: false };
  const data = JSON.parse(result.stdout) as { isPrivate: boolean; defaultBranchRef?: { name: string }; viewerPermission?: string };
  return {
    exists: true,
    isPrivate: data.isPrivate,
    ...(data.defaultBranchRef?.name ? { defaultBranch: data.defaultBranchRef.name } : {}),
    canPush: ["ADMIN", "MAINTAIN", "WRITE"].includes(data.viewerPermission ?? "")
  };
}
