// After a hard kill (a crash, a closed terminal, the plug pulled on O.R.A.C.L.E alone) the programs a
// run started can outlive it. A resumed run looks for them first: an old test suite would fight the
// new one over the same worktree, and an old repair would go on spending model quota.

import { spawnSync } from "node:child_process";

export interface ProcessInfo {
  pid: number;
  command: string;
}

export function listProcesses(): ProcessInfo[] {
  if (process.platform === "win32") {
    const script = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-CimInstance Win32_Process | Where-Object CommandLine | ForEach-Object { \"$($_.ProcessId) $($_.CommandLine)\" }";
    return parse(spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { encoding: "utf8", windowsHide: true, timeout: 30_000, maxBuffer: 32e6 }).stdout);
  }
  return parse(spawnSync("ps", ["-eo", "pid=,args="], { encoding: "utf8", timeout: 30_000, maxBuffer: 32e6 }).stdout);
}

function parse(text: string | null): ProcessInfo[] {
  return (text ?? "").split(/\r?\n/).flatMap((line) => {
    const m = /^\s*(\d+)\s+(.+)$/.exec(line);
    return m ? [{ pid: Number(m[1]), command: m[2]! }] : [];
  });
}

/** Whether process `pid` is still an O.R.A.C.L.E run (after a reboot the number may belong to anything). */
export const isLiveRun = (pid: number, processes: readonly ProcessInfo[]) => pid !== process.pid && processes.some((p) => p.pid === pid && /oracle\.mjs|cli\.ts/.test(p.command) && /\b(run|resume)\b/.test(p.command));

/**
 * Processes working inside this run's own folders. The run id is unique, and the folder after it
 * keeps `oracle resume <run>` itself, or an editor open on the run, from matching.
 */
export function orphansOf(runId: string, processes: readonly ProcessInfo[]): ProcessInfo[] {
  const inside = new RegExp(`${runId.replace(/[^\w-]/g, "\\$&")}[\\\\/]+(?:attempts|baselines|worktrees)[\\\\/]`);
  return processes.filter((p) => p.pid !== process.pid && inside.test(p.command) && !/^\S*(?:powershell|pwsh|bash|cmd|code|less|tail|grep)(?:\.exe)?["\s]/i.test(p.command.replace(/^"[^"]*[\\/]/, "")));
}

export function endProcessTree(pid: number): void {
  if (process.platform === "win32") spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
  else
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      // it is gone already
    }
}
