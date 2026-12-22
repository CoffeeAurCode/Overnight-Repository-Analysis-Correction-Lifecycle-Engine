// Runs external programs (git, gh, tirion, the scanner, the target's tests) without a shell,
// so arguments never need quoting and behave the same on Windows, macOS and Linux.

import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { createWriteStream, type WriteStream } from "node:fs";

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
}

export interface RunResult {
  command: string;
  args: string[];
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  timedOut: boolean;
  stdout: string;
  stderr: string;
  durationMs: number;
  /** Set when the program could not be started at all (e.g. not installed). */
  spawnError?: string;
}

const running = new Set<ChildProcess>();
let guarded = false;

/**
 * Ends every program that is still running, with whatever it started. Runs when O.R.A.C.L.E exits
 * early: an orphaned test suite would hold the worktree, and an orphaned repair would go on
 * spending model quota.
 */
function endChildren(): void {
  for (const child of running) {
    if (process.platform === "win32" && child.pid) spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
    else child.kill("SIGTERM");
  }
  running.clear();
}

export function run(command: string, args: readonly string[], options: RunOptions = {}): Promise<RunResult> {
  const maxCapture = options.maxCapture ?? 200_000;
  const started = Date.now();
  return new Promise((resolve) => {
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let settled = false;
    const outFile: WriteStream | undefined = options.stdoutFile ? createWriteStream(options.stdoutFile) : undefined;
    const errFile: WriteStream | undefined = options.stderrFile ? createWriteStream(options.stderrFile) : undefined;

    const child = spawn(command, [...args], {
      cwd: options.cwd,
      env: options.env ?? process.env,
      stdio: [options.input === undefined ? "ignore" : "pipe", "pipe", "pipe"],
      windowsHide: true,
      shell: false
    });
    running.add(child);
    if (!guarded) {
      guarded = true;
      process.once("exit", endChildren);
    }

    const finish = (result: Omit<RunResult, "command" | "args" | "stdout" | "stderr" | "durationMs" | "timedOut">) => {
      if (settled) return;
      settled = true;
      running.delete(child);
      if (timer) clearTimeout(timer);
      const close = (stream?: WriteStream) => new Promise<void>((done) => (stream ? stream.end(done) : done()));
      void Promise.all([close(outFile), close(errFile)]).then(() =>
        resolve({ command, args: [...args], stdout, stderr, timedOut, durationMs: Date.now() - started, ...result })
      );
    };

    const timer = options.timeoutMs
      ? setTimeout(() => {
          timedOut = true;
          child.kill("SIGTERM");
          setTimeout(() => child.kill("SIGKILL"), 10_000).unref();
        }, options.timeoutMs)
      : undefined;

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
