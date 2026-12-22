// Runs external programs (git, gh, tirion, the scanner, the target's tests) without a shell,
// so arguments never need quoting and behave the same on Windows, macOS and Linux.

import { spawn, type ChildProcess } from "node:child_process";
import { createWriteStream, type WriteStream } from "node:fs";
import { endProcessTree } from "./orphans.ts";

export interface RunOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  /** Text written to the child's stdin, which is then closed. Without it stdin is ignored. */
  input?: string;
  /** Kill the child after this many milliseconds. */
  timeoutMs?: number;
  /** Also stream stdout / stderr to these files (the evidence copies). */
  stdoutFile?: string;
  stderrFile?: string;
  /** Keep at most this many characters of stdout / stderr in memory (the tail). Default 200 000. */
  maxCapture?: number;
  /** Ends the child when it fires (see `killTree`). An already fired signal starts nothing. */
  signal?: AbortSignal;
  /**
   * End the child's whole process tree, at once, on a timeout, an abort or when O.R.A.C.L.E exits early,
   * instead of only the child itself (a SIGTERM first). Off by default: the other callers keep what they had.
   */
  killTree?: boolean;
}

export interface RunResult {
  command: string;
  args: string[];
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  timedOut: boolean;
  /** Set (to true) only when `signal` ended the child, or kept it from starting. */
  aborted?: boolean;
  stdout: string;
  stderr: string;
  durationMs: number;
  /** Set when the program could not be started at all (e.g. not installed). */
  spawnError?: string;
}

const running = new Set<ChildProcess>();
/** The children started with `killTree`: on POSIX each leads its own process group, so the group can be ended. */
const trees = new Set<ChildProcess>();
let guarded = false;

/** Ends the child and everything it started. */
function endTree(child: ChildProcess): void {
  if (!child.pid) return;
  if (process.platform === "win32") endProcessTree(child.pid);
  else
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {
      child.kill("SIGKILL");
    }
}

/**
 * Ends every program that is still running, with whatever it started. Runs when O.R.A.C.L.E exits
 * early: an orphaned test suite would hold the worktree, and an orphaned repair would go on
 * spending model quota.
 */
function endChildren(): void {
  for (const child of running) {
    if (trees.has(child)) endTree(child);
    else if (process.platform === "win32" && child.pid) endProcessTree(child.pid);
    else child.kill("SIGTERM");
  }
  running.clear();
}

export function run(command: string, args: readonly string[], options: RunOptions = {}): Promise<RunResult> {
  const maxCapture = options.maxCapture ?? 200_000;
  const started = Date.now();
  return new Promise((resolve) => {
    if (options.signal?.aborted) {
      resolve({ command, args: [...args], exitCode: null, signal: null, timedOut: false, aborted: true, stdout: "", stderr: "", durationMs: 0, spawnError: "aborted before it started" });
      return;
    }
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let aborted = false;
    let settled = false;
    const outFile: WriteStream | undefined = options.stdoutFile ? createWriteStream(options.stdoutFile) : undefined;
    const errFile: WriteStream | undefined = options.stderrFile ? createWriteStream(options.stderrFile) : undefined;

    const child = spawn(command, [...args], {
      cwd: options.cwd,
      env: options.env ?? process.env,
      stdio: [options.input === undefined ? "ignore" : "pipe", "pipe", "pipe"],
      windowsHide: true,
      shell: false,
      // Its own group on POSIX, so the whole tree can be ended; Windows ends a tree by pid.
      ...(options.killTree && process.platform !== "win32" ? { detached: true } : {})
    });
    running.add(child);
    if (options.killTree) trees.add(child);
    if (!guarded) {
      guarded = true;
      process.once("exit", endChildren);
    }

    const finish = (result: Omit<RunResult, "command" | "args" | "stdout" | "stderr" | "durationMs" | "timedOut">) => {
      if (settled) return;
      settled = true;
      running.delete(child);
      trees.delete(child);
      if (timer) clearTimeout(timer);
      options.signal?.removeEventListener("abort", onAbort);
      const close = (stream?: WriteStream) => new Promise<void>((done) => (stream ? stream.end(done) : done()));
      void Promise.all([close(outFile), close(errFile)]).then(() =>
        resolve({ command, args: [...args], stdout, stderr, timedOut, ...(aborted ? { aborted } : {}), durationMs: Date.now() - started, ...result })
      );
    };

    const timer = options.timeoutMs
      ? setTimeout(() => {
          timedOut = true;
          if (options.killTree) {
            endTree(child);
            return;
          }
          child.kill("SIGTERM");
          setTimeout(() => child.kill("SIGKILL"), 10_000).unref();
        }, options.timeoutMs)
      : undefined;

    function onAbort(): void {
      if (settled) return;
      aborted = true;
      if (options.killTree) endTree(child);
      else {
        child.kill("SIGTERM");
        setTimeout(() => child.kill("SIGKILL"), 10_000).unref();
      }
    }
    options.signal?.addEventListener("abort", onAbort, { once: true });

    child.stdout?.on("data", (chunk: Buffer) => {
      outFile?.write(chunk);
      stdout = (stdout + chunk.toString("utf8")).slice(-maxCapture);
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      errFile?.write(chunk);
      stderr = (stderr + chunk.toString("utf8")).slice(-maxCapture);
    });
    child.on("error", (error) => finish({ exitCode: null, signal: null, spawnError: error.message }));
    child.on("close", (code, signal) => finish({ exitCode: code, signal }));
    if (options.input !== undefined && child.stdin) {
      child.stdin.on("error", () => undefined);
      child.stdin.end(options.input);
    }
  });
}

/** Runs a command and throws with its stderr when it does not exit 0. For plumbing such as git. */
export async function runChecked(command: string, args: readonly string[], options: RunOptions = {}): Promise<RunResult> {
  const result = await run(command, args, options);
  if (result.exitCode !== 0) {
    const why = result.spawnError ?? (result.timedOut ? "timed out" : `exit ${result.exitCode ?? result.signal}`);
    throw new Error(`${command} ${args.join(" ")} failed (${why}): ${result.stderr.trim().slice(-2000)}`);
  }
  return result;
}

/** A copy of the environment without the named variables (secrets a child does not need). */
export function envWithout(names: readonly string[], base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env = { ...base };
  for (const name of names) delete env[name];
  return env;
}
