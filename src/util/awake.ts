// Best-effort "keep the computer awake" while a run is in progress, on each OS, using only tools
// the OS ships with. It only stops idle sleep; closing a laptop lid or pulling power can still stop
// the run (a resumed run then continues from its journal). The evidence log records which method
// was used, or that none was available.

import { spawn, type ChildProcess } from "node:child_process";
import { CAFFEINATE, POWERSHELL, SYSTEMD_INHIBIT } from "./system.ts";

export interface AwakeHandle {
  method: string;
  release(): void;
}

export function keepAwake(): AwakeHandle {
  let child: ChildProcess | undefined;
  let method = "none";
  try {
    if (process.platform === "darwin") {
      child = spawn(CAFFEINATE, ["-i", "-w", String(process.pid)], { stdio: "ignore" });
      method = "caffeinate -i";
    } else if (process.platform === "linux") {
      child = spawn(SYSTEMD_INHIBIT, ["--what=idle:sleep", "--who=O.R.A.C.L.E", "--why=maintenance run", "--mode=block", "sleep", "infinity"], { stdio: "ignore" });
      method = "systemd-inhibit";
    } else if (process.platform === "win32") {
      // ES_CONTINUOUS | ES_SYSTEM_REQUIRED, held by a helper PowerShell process for as long as it lives.
      const script =
        "$s='[DllImport(\"kernel32.dll\")] public static extern uint SetThreadExecutionState(uint f);';" +
        "$t=Add-Type -MemberDefinition $s -Name Awake -Namespace Oracle -PassThru;" +
        `$null=$t::SetThreadExecutionState([uint32]2147483649); while($true){ if(-not (Get-Process -Id ${process.pid} -ErrorAction SilentlyContinue)){break}; Start-Sleep -Seconds 30 }`;
      child = spawn(POWERSHELL, ["-NoProfile", "-NonInteractive", "-Command", script], { stdio: "ignore", windowsHide: true });
      method = "SetThreadExecutionState";
    }
    child?.on("error", () => {
      method = `${method} (failed to start)`;
    });
  } catch {
    method = "none";
  }
  return {
    get method() {
      return method;
    },
    release() {
      if (child && child.exitCode === null) child.kill();
    }
  };
}
