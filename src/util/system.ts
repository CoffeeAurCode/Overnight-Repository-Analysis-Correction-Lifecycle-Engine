// System tools are started from their fixed places, not looked up through PATH.

import { win32 } from "node:path";

const system32 = (...parts: string[]) => win32.join(process.env.SystemRoot || "C:\\Windows", "System32", ...parts);

export const POWERSHELL = system32("WindowsPowerShell", "v1.0", "powershell.exe");
export const TASKKILL = system32("taskkill.exe");
export const PS = "/bin/ps";
export const CAFFEINATE = "/usr/bin/caffeinate";
export const SYSTEMD_INHIBIT = "/usr/bin/systemd-inhibit";
