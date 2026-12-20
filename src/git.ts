// Git plumbing: one clone of the target per work folder, and one isolated worktree per repair
// attempt, created at the run's pinned baseline commit. A bad repair is a worktree that gets thrown
// away; the developer's own checkouts are never touched.

import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { run, runChecked } from "./util/proc.ts";

const git = (cwd: string, args: string[], timeoutMs = 300_000) => runChecked("git", args, { cwd, timeoutMs });

/** Files tools leave behind in a checkout that must never count as part of a repair. */
const IGNORED_ARTIFACTS = [".scannerwork/", "__pycache__/", ".pytest_cache/", "*.pyc", ".coverage", ".coverage.*", ".mypy_cache/", ".ruff_cache/", "node_modules/"];

export async function ensureClone(repo: string, workDir: string, localClone?: string): Promise<string> {
  if (localClone) {
    if (!existsSync(join(localClone, ".git"))) throw new Error(`target.localClone ${localClone} is not a git checkout`);
    return localClone;
  }
  const dir = join(workDir, "repos", repo.replace("/", "__"));
  if (!existsSync(join(dir, ".git"))) {
    mkdirSync(join(workDir, "repos"), { recursive: true });
    await runChecked("git", ["clone", "--no-tags", `https://github.com/${repo}.git`, dir], { timeoutMs: 900_000 });
  }
  excludeArtifacts(dir);
  return dir;
}

/** Adds tool artifacts to the clone's info/exclude, which every worktree of it shares. */
export function excludeArtifacts(cloneDir: string): void {
  const file = join(cloneDir, ".git", "info", "exclude");
  mkdirSync(join(cloneDir, ".git", "info"), { recursive: true });
  const current = existsSync(file) ? readFileSync(file, "utf8") : "";
  const missing = IGNORED_ARTIFACTS.filter((pattern) => !current.split(/\r?\n/).includes(pattern));
  if (missing.length > 0) appendFileSync(file, `${current.endsWith("\n") || current === "" ? "" : "\n"}# added by O.R.A.C.L.E\n${missing.join("\n")}\n`);
}

/** Fetches the base branch and returns the commit at its tip: the run's pinned baseline. */
export async function fetchBaseline(cloneDir: string, baseBranch: string): Promise<{ sha: string; subject: string; committedAt: string }> {
  await git(cloneDir, ["fetch", "--no-tags", "origin", `+refs/heads/${baseBranch}:refs/remotes/origin/${baseBranch}`], 900_000);
  const show = await git(cloneDir, ["log", "-1", "--format=%H%x00%s%x00%cI", `refs/remotes/origin/${baseBranch}`]);
  const [sha, subject, committedAt] = show.stdout.trim().split("\0");
  if (!sha || !/^[0-9a-f]{40}$/.test(sha)) throw new Error(`could not resolve origin/${baseBranch}`);
  return { sha, subject: subject ?? "", committedAt: committedAt ?? "" };
}

/** A fresh worktree at `sha` on a new local branch. An existing one at the same path is replaced. */
export async function addWorktree(cloneDir: string, path: string, branch: string, sha: string): Promise<void> {
  await removeWorktree(cloneDir, path, branch);
  await git(cloneDir, ["worktree", "add", "--force", "-B", branch, path, sha]);
}

export async function removeWorktree(cloneDir: string, path: string, branch?: string): Promise<void> {
  if (existsSync(path)) {
    await run("git", ["worktree", "remove", "--force", path], { cwd: cloneDir, timeoutMs: 120_000 });
    rmSync(path, { recursive: true, force: true });
  }
  await run("git", ["worktree", "prune"], { cwd: cloneDir, timeoutMs: 60_000 });
  if (branch) await run("git", ["branch", "-D", branch], { cwd: cloneDir, timeoutMs: 60_000 });
}

export interface WorktreeDiff {
  files: { path: string; added: number; removed: number; status: "added" | "modified" | "deleted" | "renamed"; binary: boolean }[];
  added: number;
  removed: number;
  patch: string;
}

/** Everything that changed in the worktree relative to `base`, including new untracked files. */
export async function captureDiff(worktree: string, base: string): Promise<WorktreeDiff> {
  // Stage everything (respecting .gitignore and info/exclude) so new files show up in the diff.
  await git(worktree, ["add", "--all"]);
  const numstat = await git(worktree, ["diff", "--cached", "--numstat", "-z", "--no-renames", base]);
  const status = await git(worktree, ["diff", "--cached", "--name-status", "-z", "--no-renames", base]);
  const patch = await git(worktree, ["diff", "--cached", "--no-renames", "--no-color", base]);
  const kinds = new Map<string, WorktreeDiff["files"][number]["status"]>();
  const statusParts = status.stdout.split("\0").filter(Boolean);
  for (let i = 0; i + 1 < statusParts.length; i += 2) {
    const code = statusParts[i]!;
    kinds.set(statusParts[i + 1]!, code === "A" ? "added" : code === "D" ? "deleted" : "modified");
  }
  const files: WorktreeDiff["files"] = [];
  for (const entry of numstat.stdout.split("\0").filter(Boolean)) {
    const [added, removed, path] = entry.split("\t");
    if (path === undefined) continue;
    const binary = added === "-";
    files.push({ path, added: binary ? 0 : Number(added), removed: binary ? 0 : Number(removed), status: kinds.get(path) ?? "modified", binary });
  }
  return { files, added: files.reduce((n, f) => n + f.added, 0), removed: files.reduce((n, f) => n + f.removed, 0), patch: patch.stdout };
}

export async function commitAll(worktree: string, message: string): Promise<string> {
  await git(worktree, ["add", "--all"]);
  await git(worktree, ["commit", "--no-verify", "-m", message]);
  return (await git(worktree, ["rev-parse", "HEAD"])).stdout.trim();
}

/**
 * Pushes the worktree's HEAD as a new branch. Every attempt has its own branch name, so a plain
 * (non-force) push is enough, and it can never overwrite someone else's branch. Authentication
 * comes from git's credential helper (`gh auth setup-git` configures it).
 */
export async function pushBranch(worktree: string, repo: string, branch: string): Promise<void> {
  await git(worktree, ["push", `https://github.com/${repo}.git`, `HEAD:refs/heads/${branch}`], 600_000);
}

/** Whether the branch already exists on the remote (makes a re-driven push step idempotent). */
export async function remoteBranchSha(cwd: string, repo: string, branch: string): Promise<string | undefined> {
  const result = await run("git", ["ls-remote", `https://github.com/${repo}.git`, `refs/heads/${branch}`], { cwd, timeoutMs: 120_000 });
  const sha = result.stdout.trim().split(/\s+/)[0];
  return result.exitCode === 0 && sha && /^[0-9a-f]{40}$/.test(sha) ? sha : undefined;
}

export async function gitVersion(): Promise<string | undefined> {
  const result = await run("git", ["--version"], { timeoutMs: 30_000 });
  return result.exitCode === 0 ? result.stdout.trim() : undefined;
}
