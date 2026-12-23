// Turns the evidence log into the story the terminal dashboard tells: a list of plain-language
// items ("Fix 3 of 20", "Learning your code"), each with its nested results, plus the scene (which
// stage, the mascot's mood, one headline, one sentence). It also follows the files the tests, the
// scanner and Tirion write while they run, so long steps show real progress.
//
// Read-only: nothing here can influence a run. A step that finished is not called a success until
// the event that says so arrives ("Tests finished" first, "nothing new broke" once that is known).

import { closeSync, existsSync, fstatSync, openSync, readSync } from "node:fs";
import { join } from "node:path";
import { agentName } from "../agents/names.ts";
import type { LedgerEntry } from "../evidence/ledger.ts";
import { duringText, type AgentProgress, type During } from "../run/progress.ts";
import { TeamBoard, type TeamPanel } from "./team-panel.ts";

export type { TeamPanel, TeamRow } from "./team-panel.ts";

export type Mood = "scan" | "think" | "code" | "test" | "happy" | "oops" | "sleep" | "scout" | "plan" | "write" | "review";
export type Tone = "ok" | "bad" | "warn" | "text" | "dim" | "add" | "del" | "run";

export interface FeedLine {
  tone: Tone;
  text: string;
  /** Dimmer text after the main text. */
  note?: string;
  /** 0..1: draws a progress bar. */
  progress?: number;
  /** Shown while the item runs, and afterwards only when details are switched on. */
  detail?: boolean;
  step?: string;
  /** Lines that belong to a tool call sit one level deeper. */
  nested?: boolean;
}

export interface FeedItem {
  key: string;
  at: string;
  title: string;
  state: "run" | "ok" | "bad" | "warn" | "wait" | "info";
  lines: FeedLine[];
}

export interface Scene {
  /** Index into STAGES; everything before it is done. */
  stage: number;
  mood: Mood;
  head: string;
  say: string;
  /** What the spinner line says, and since when. Absent when nothing is running. */
  busy?: { text: string; since: string };
}

export interface Tally {
  verified: number;
  rejected: number;
  escalated: number;
  left: number;
  total: number;
}

export interface CheckResult {
  name: string;
  ok: boolean;
  detail: string;
  fatal: boolean;
}

export interface IssueInfo {
  file: string;
  line?: number;
  message: string;
}

export const STAGES = ["Find", "Pick", "Plan", "Fix", "Check", "Decide", "Report"] as const;

type Data = Record<string, unknown>;
const str = (v: unknown) => (v === undefined || v === null ? "" : String(v));
const num = (v: unknown) => Number(v) || 0;

const BEL = 0x07;
const TAB = 0x09;
const ESC = 0x1b;
/** Control characters, zero-width characters and bidirectional marks. */
const UNSAFE: readonly (readonly [number, number])[] = [[0x00, 0x1f], [0x7f, 0x9f], [0x200b, 0x200f], [0x202a, 0x202e], [0x2066, 0x2069]];
const within = (code: number, from: number, to: number) => code >= from && code <= to;

/**
 * Where the escape sequence that starts at `at` ends, or `at` when none does. Two kinds are known:
 * CSI (`ESC [`: colours, cursor moves), only when complete, and OSC (`ESC ]`: window title), which
 * runs to BEL, to `ESC \`, or else to the next ESC or the end of the text.
 */
function escapeEnd(text: string, at: number): number {
  if (text.charCodeAt(at) !== ESC) return at;
  let end = at + 2;
  if (text[at + 1] === "[") {
    while (end < text.length && "0123456789;?".includes(text[end]!)) end++;
    while (within(text.charCodeAt(end), 0x20, 0x2f)) end++;
    return within(text.charCodeAt(end), 0x40, 0x7e) ? end + 1 : at;
  }
  if (text[at + 1] !== "]") return at;
  while (end < text.length && text.charCodeAt(end) !== BEL && text.charCodeAt(end) !== ESC) end++;
  if (text.charCodeAt(end) === BEL) return end + 1;
  return text.charCodeAt(end) === ESC && text[end + 1] === "\\" ? end + 2 : end;
}

/** Text from tools, tests and repos goes to a terminal: drop escape sequences and control characters. */
export function clean(text: string): string {
  let out = "";
  for (let at = 0; at < text.length; ) {
    const end = escapeEnd(text, at);
    if (end > at) {
      at = end;
      continue;
    }
    const code = text.charCodeAt(at);
    if (code === TAB) out += "  ";
    else if (!UNSAFE.some(([from, to]) => within(code, from, to))) out += text[at];
    at++;
  }
  return out;
}

/** What a SonarQube scanner log line says after its tag, without the trailing `| time=...`. */
export function scannerSaid(line: string): string | undefined {
  const tag = /(?:ScannerEngine|Bootstrapper):/.exec(line);
  if (!tag) return undefined;
  const rest = line.slice(tag.index + tag[0].length);
  const said = rest.trim();
  if (/[\r\n\u2028\u2029]/.test(said)) return undefined;
  if (!said) return rest.slice(-1) || undefined;
  const trailer = /\|\s*time=/g;
  trailer.lastIndex = 1; // a message that itself starts with the bar is kept
  const cut = trailer.exec(said)?.index;
  return cut === undefined ? said : said.slice(0, cut).trimEnd();
}

export function took(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (ms < 950) return "under 1s";
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
}

const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
const exact = (iso: string) => new Date(iso).toLocaleTimeString("en-GB");
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en")} ${n === 1 ? one : many}`;
const base = (path: string) => path.split(/[\\/]/).pop() ?? path;

const CHECK_LABEL: Record<string, string> = {
  "Node.js >= 22.18": "Node.js",
  git: "Git",
  "GitHub CLI": "GitHub CLI, signed in",
  "target repo is public": "The repo is public",
  "can push to the PR repo": "I can open pull requests",
  "fork is in sync": "Pull requests go to your fork",
  Tirion: "Tirion, the repair agent",
  SONAR_TOKEN: "SonarQube token found",
  "SonarQube token is valid": "SonarQube accepts it",
  "SonarQube project": "SonarQube project",
  "verification project": "Second project for checking fixes",
  "SonarQube reachable": "SonarQube reachable",
  "tests configured": "Your tests",
  "agent team": "The agent team (Scout, Planner, Engineer, Verifier)"
};

/** step -> [while running, when finished]. Steps not listed only show up in details, or if they fail. */
const STEP_TEXT: Record<string, [string, string]> = {
  clone: ["Getting the latest code", "Got the latest code"],
  "baseline-tests": ["Running your tests before I touch anything", "Ran your tests"],
  "baseline-scan": ["SonarQube is scanning the code", "SonarQube scanned the code"],
  "verify-baseline": ["Taking a “before” scan to compare fixes with", "Took a “before” scan to compare fixes with"],
  issues: ["Reading what SonarQube found", "Read what SonarQube found"],
  repair: ["Tirion is writing the fix", "Tirion finished"],
  tests: ["Running your tests on the fix", "Tests finished"],
  verify: ["SonarQube is checking the fix", "SonarQube scan finished"],
  pr: ["Opening the pull request", "Pull request opened"]
};
const QUIET_STEP: Record<string, string> = {
  baseline: "Locked the starting commit",
  "baseline-worktree": "Made a separate workspace",
  "sonar-main-branch": "Checked the SonarQube branch",
  "verify-project": "Checked the second SonarQube project",
  prioritise: "Ranked the problems",
  worktree: "Made a separate workspace",
  plan: "Wrote the plan: which files, how big, what counts as fixed",
  diff: "Read what changed",
  scope: "Checked the change stays inside the plan",
  triage: "Asked the agent team for a work order",
  review: "Asked the agent team for a second opinion on the fix",
  decision: "Decided from the evidence",
  commit: "Committed the fix",
  push: "Pushed the branch"
};

const KEPT = "already done, not repeating it";

/** What the screen says while one agent of the team has its turn: the mug's pose, the headline, the comment, the spinner line. */
const TEAM_SCENE: Record<string, { mood: Mood; head: (file: string) => string; say: string; busy: string }> = {
  scout: { mood: "scout", head: (file) => `The Scout is looking at ${file}`, say: "Can this be fixed safely on its own? If not, a person gets it.", busy: "The Scout is looking at the code" },
  planner: { mood: "plan", head: () => "The Planner has it now", say: "What to change, where, and what must stay the same.", busy: "The Planner is working out what to change" },
  engineer: { mood: "write", head: () => "The Engineer is writing it down", say: "The plan becomes a work order Tirion can follow.", busy: "The Engineer is writing the work order" },
  verifier: { mood: "review", head: (file) => `The Verifier is checking ${file}`, say: "A second look at the evidence. It can only be stricter, never approve.", busy: "The Verifier is checking the fix" }
};

const TAGGED = (item: FeedItem, step: string) => item.lines.find((l) => l.step === step && !l.nested);

export class NightFeed {
  readonly items: FeedItem[] = [];
  readonly statuses = new Map<string, "queued" | "verified" | "rejected" | "escalated">();
  deadline?: string;
  startedAt?: string;
  finished?: { reason: string };
  stopping = false;
  killed = false;
  /** Set while the run is paused: when, and what it was in the middle of. */
  paused?: { at: string; during: During | undefined };
  pausing = false;

  private readonly runDir: string;
  private readonly issue: (key: string) => IssueInfo | undefined;
  private readonly now: () => number;
  private current: FeedItem | undefined;
  private active: { step: string; since: string; tail?: Tail } | undefined;
  private attempt: { key: string; n: number; file: string } | undefined;
  private waiting: { until: string; reason: string } | undefined;
  private flash: { mood: Mood; head: string; say: string; until: number } | undefined;
  /** The agent of the team that has begun its turn and not ended it, as the log says. Nothing else is ever shown as working. */
  private teamNow: { agent: string; since: string } | undefined;
  /** The team's rows for the fix that is going on. It exists only once the log has shown an agent start: an old log, or a team that is switched off, has none. */
  private board: TeamBoard | undefined;
  private teamSeen = false;
  /** The team steps (`issue#attempt:step`) in which the log shows an agent started or the team could not answer. Only those may say the team was asked. */
  private readonly teamAsked = new Set<string>();
  private baselineRuns = 1;
  private repo = "your repo";
  private checking = false;
  private pinnedOnce = false;

  constructor(options: { runDir: string; issue?: (key: string) => IssueInfo | undefined; now?: () => number }) {
    this.runDir = options.runDir;
    this.issue = options.issue ?? (() => undefined);
    this.now = options.now ?? Date.now;
  }

  get tally(): Tally {
    const t: Tally = { verified: 0, rejected: 0, escalated: 0, left: 0, total: this.statuses.size };
    for (const s of this.statuses.values()) t[s === "queued" ? "left" : s] += 1;
    return t;
  }

  private open(key: string, at: string, title: string, state: FeedItem["state"] = "run"): FeedItem {
    const item: FeedItem = { key, at, title: clean(title), state, lines: [] };
    this.items.push(item);
    return item;
  }

  /** Whether a finished step may be called done: a team step only when an agent really started, or the team said it could not answer, for this fix. */
  private happened(step: string): boolean {
    if (step !== "triage" && step !== "review") return true;
    return Boolean(this.attempt && this.teamAsked.has(`${this.attempt.key}#${this.attempt.n}:${step}`));
  }

  /** Finished steps a resumed run will not repeat. */
  private kept(item: FeedItem, steps: unknown): void {
    for (const step of Array.isArray(steps) ? steps.map(String) : []) {
      if (!this.happened(step)) continue;
      const text = STEP_TEXT[step]?.[1] ?? QUIET_STEP[step];
      if (text) item.lines.push({ tone: "ok", text, note: KEPT, step, ...(STEP_TEXT[step] ? {} : { detail: true }) });
    }
  }

  /** Marks what was running when the run died, so an old line does not keep spinning. */
  private cutOff(paused = false): void {
    this.teamNow = undefined;
    this.board?.cutOff(paused);
    for (const item of this.items) {
      if (item.state === "run") item.state = "warn";
      for (const line of item.lines) {
        if (line.tone !== "run") continue;
        delete line.progress;
        Object.assign(line, { tone: "warn", text: `${paused ? "Paused" : "Cut off"} here: ${line.text}`, note: "" });
      }
    }
  }

  /** One preflight check, as soon as its answer is known. */
  onCheck(check: CheckResult, at: string): void {
    let item = this.items.find((i) => i.key === "checks");
    if (!item) item = this.open("checks", at, "Checking everything is ready");
    this.checking = true;
    const label = CHECK_LABEL[check.name] ?? check.name.replace(/^Tirion provider /, "Tirion can use ");
    // The full path of the test runner says nothing at a glance; its name is enough unless it failed.
    const args = check.detail.indexOf(" -");
    const detail = !check.ok ? check.detail : check.name === "tests configured" && args > 0 ? base(check.detail.slice(0, args)) + check.detail.slice(args) : check.name === "SonarQube project" ? check.detail.split(";")[0]! : check.name.startsWith("Tirion provider ") ? "signed in" : check.detail;
    item.lines.push({ tone: check.ok ? "ok" : check.fatal ? "bad" : "warn", text: clean(label), note: clean(detail) });
  }

  apply(entry: Pick<LedgerEntry, "type" | "data" | "at">): void {
    const d = (entry.data ?? {}) as Data;
    const at = entry.at;
    switch (entry.type) {
      case "run.started":
      case "run.resumed": {
        this.startedAt ??= at;
        this.deadline = str(d.deadline);
        this.stopping = this.killed = this.pausing = false;
        const wasPaused = this.paused;
        this.paused = undefined;
        this.active = this.waiting = undefined;
        this.repo = clean(str((d.target as Data | undefined)?.repo).split("/").pop() || this.repo);
        this.baselineRuns = num(((d.config as Data | undefined)?.tests as Data | undefined)?.baselineRuns) || 1;
        if (entry.type === "run.resumed") {
          this.cutOff(Boolean(wasPaused));
          this.current = this.attempt = this.flash = undefined;
          const item = this.open(`resumed-${at}`, at, d.how === "crash" ? "I’m back after being cut off. Picking up where I left off" : "I’m back. Picking up where I left off", "info");
          if (d.pausedAt) {
            item.lines.push({ tone: "dim", text: `${d.how === "crash" ? "Gone" : "Paused"} from ${exact(str(d.pausedAt))} to ${exact(at)}`, note: took(num(d.pausedForSeconds) * 1000) });
            item.lines.push({ tone: "text", text: `I was here: ${clean(duringText(d.during as During | undefined))}` });
            if (d.previousDeadline && clock(this.deadline) !== clock(str(d.previousDeadline))) item.lines.push({ tone: "dim", text: `That time doesn’t count, so I now work until ${clock(this.deadline)}`, note: `was ${clock(str(d.previousDeadline))}` });
          }
        }
        break;
      }
      case "run.pause_requested":
        this.pausing = true;
        this.open(`pausing-${at}`, at, "Pausing in a moment", "warn").lines.push({ tone: "dim", text: "Finishing one small step that shouldn’t be cut in half" });
        break;
      case "run.paused": {
        const during = d.during as During | undefined;
        this.paused = { at, during };
        this.cutOff(true);
        const item = this.open(`paused-${at}`, at, `Paused at ${exact(at)}`, "wait");
        item.lines.push({ tone: "text", text: `I was here: ${clean(duringText(during))}`, ...(during ? { note: `${took(during.runningForSeconds * 1000)} into it` } : {}) });
        this.active = this.waiting = this.flash = undefined;
        break;
      }
      case "tests.round_kept":
        if (this.current) this.current.lines.push({ tone: "ok", text: `Test round ${num(d.round)}: ${plural(num(d.total), "test")}`, note: KEPT });
        break;
      case "tirion.started":
        this.board?.tirionModel(clean(str(d.model)));
        break;
      case "tirion.resumed": {
        this.board?.tirionModel(clean(str(d.model)));
        const line = this.current && TAGGED(this.current, "repair");
        const b = (d.before ?? {}) as Partial<AgentProgress>;
        if (!line || !this.current) break;
        line.text = "Tirion is carrying on with the same fix";
        const files = b.files?.length ? `, changed ${b.files.map((f) => clean(base(f))).join(", ")}` : "";
        this.current.lines.splice(this.current.lines.indexOf(line), 0, { tone: "ok", text: `Before the break: read ${plural(b.reads ?? 0, "file")}, made ${plural(b.edits ?? 0, "edit")}${files}${b.midEdit ? ", was in the middle of another edit" : ""}`, note: "kept" });
        break;
      }
      case "run.orphans_ended":
        this.items.at(-1)?.lines.push({ tone: "ok", text: `Cleaned up ${plural(num(d.count), "leftover process", "leftover processes")} from before` });
        break;
      case "run.recovery": {
        const again = Array.isArray(d.startingAgain) ? d.startingAgain : [];
        const unfinished = !this.statuses.size || again.length > 0;
        this.current = this.open(`setup:${str(d.epoch)}`, at, unfinished ? `Getting to know ${this.repo}, continued` : `I already know ${this.repo}`, unfinished ? "run" : "ok");
        this.kept(this.current, d.alreadyDone);
        const t = this.tally;
        if (t.total - t.left > 0) this.current.lines.push({ tone: "ok", text: `${plural(t.total - t.left, "problem")} already handled`, note: KEPT });
        break;
      }
      case "preflight": {
        const checks = Array.isArray(entry.data) ? (entry.data as unknown as CheckResult[]) : [];
        if (!this.items.some((i) => i.key === "checks")) for (const c of checks) this.onCheck(c, at);
        const item = this.items.find((i) => i.key === "checks");
        const bad = checks.filter((c) => !c.ok && c.fatal).length;
        if (item) {
          item.state = bad ? "bad" : "ok";
          item.title = bad ? `Can’t start: ${plural(bad, "check")} failed` : `Everything is ready (${checks.filter((c) => c.ok).length} of ${checks.length} checks passed)`;
        }
        this.checking = false;
        break;
      }
      case "step.started":
        this.stepStarted(d, at);
        break;
      case "step.finished":
        this.stepFinished(d);
        break;
      case "setup.step":
      case "attempt.step":
        this.stepResult(entry.type, d);
        break;
      case "baseline.pinned": {
        const item = this.current;
        if (!item) break;
        const t = d.tests as Data | undefined;
        const line = TAGGED(item, "baseline-tests");
        if (t?.configured === false && line) Object.assign(line, { tone: "warn", text: "No tests set up, so every fix will need you to check it" });
        else if (t?.ran && line) Object.assign(line, { tone: "ok", text: `${plural(num(t.total), "test")} ran${num(t.runs) > 1 ? ` ${num(t.runs) === 2 ? "twice" : `${num(t.runs)} times`}` : ""}, ${num(t.failing) ? `${num(t.failing)} already failing before me` : "all passing"}` });
        else if (line) Object.assign(line, { tone: "bad", text: "Your tests could not run", note: clean(str(t?.error)) });
        const scan = TAGGED(item, "issues") ?? TAGGED(item, "baseline-scan");
        if (scan) Object.assign(scan, { tone: "ok", text: `SonarQube found ${plural(num(d.openIssues), "problem")}` });
        item.lines.unshift({ tone: "dim", text: `Starting from “${clean(str(d.subject))}”`, note: str(d.sha).slice(0, 7) });
        this.pinnedOnce = true;
        break;
      }
      case "queue.ranked": {
        const queued = Array.isArray(d.queued) ? (d.queued as { key: string }[]) : [];
        const keys = new Set(queued.map((q) => q.key));
        for (const [key, status] of this.statuses) if (status === "queued" && !keys.has(key)) this.statuses.delete(key);
        for (const key of keys) this.statuses.set(key, "queued");
        if (this.current) {
          this.current.lines.push({ tone: "ok", text: queued.length ? `Picked ${queued.length} to fix, left ${num(d.deferred)} for later` : `No new picks, ${num(d.deferred)} left for later` });
          this.current.state = "ok";
          this.current.title = this.current.key.endsWith(":baseline-1") ? `Learned ${this.repo}` : "Caught up with the new commit";
        }
        this.active = undefined;
        break;
      }
      case "sync.new_commits":
        this.open(`sync-${at}`, at, "New commit landed while I was working", "info").lines.push({ tone: "dim", text: `“${clean(str(d.subject))}”`, note: str(d.to).slice(0, 7) });
        break;
      case "attempt.started":
      case "attempt.resumed": {
        const key = str(d.issue);
        const n = num(d.attempt);
        const info = this.issue(key);
        const file = clean(info?.file ?? str(d.file));
        const t = this.tally;
        this.attempt = { key, n, file };
        this.waiting = this.flash = undefined;
        // A resumed fix keeps its rows (who was cut off stays visible until asked again); any other fix starts clean.
        if (!(entry.type === "attempt.resumed" && this.board?.key === `${key}#${n}`)) this.board = this.teamSeen ? new TeamBoard(`${key}#${n}`) : undefined;
        const item = this.open(`attempt:${key}#${n}`, at, `Fix ${Math.min(t.total, t.total - t.left + 1)} of ${t.total}${entry.type === "attempt.resumed" ? ", continued" : ""}: ${file}${info?.line ? `:${info.line}` : ""}${n > 1 ? ` (try ${n})` : ""}`);
        if (info?.message) item.lines.push({ tone: "text", text: clean(info.message) });
        if (entry.type === "attempt.resumed") this.kept(item, d.alreadyDone);
        this.current = item;
        break;
      }
      case "agent.started":
      case "agent.fallback":
      case "agent.turn":
      case "agent.handoff":
      case "agent.answer":
      case "agent.unavailable":
        this.teamEvent(entry.type, d, at);
        break;
      case "attempt.finished":
        this.attemptFinished(d);
        break;
      case "attempt.error":
      case "attempt.interrupted":
        if (this.current) {
          this.current.state = "bad";
          this.current.lines.push({ tone: "bad", text: entry.type === "attempt.error" ? "Something broke on my side, this try doesn’t count" : "This try was cut off, so I’ll start a new one", note: clean(str(d.reason)) });
        }
        this.active = this.attempt = this.teamNow = undefined;
        break;
      case "provider.status":
        this.open(`provider-${at}`, at, "Switching models", "warn").lines.push({ tone: "warn", text: clean(str(d.note)) });
        break;
      case "wait.started": {
        this.waiting = { until: str(d.until), reason: str(d.reason) };
        const last = this.items.at(-1);
        if (last?.key === "break") Object.assign(last, { state: "wait", title: `${waitText(str(d.reason))[0]} until ${clock(str(d.until))}` });
        else this.open("break", at, `${waitText(str(d.reason))[0]} until ${clock(str(d.until))}`, "wait").lines.push({ tone: "dim", text: waitText(str(d.reason))[1] });
        break;
      }
      case "wait.ended": {
        this.waiting = undefined;
        const last = this.items.at(-1);
        if (last?.key === "break") Object.assign(last, { state: "info", title: `${waitText(str(d.reason))[0]}, over now` });
        break;
      }
      case "run.stop_requested":
        this.stopping = true;
        this.open(`stop-${at}`, at, "Quitting: I’ll finish this fix, then write the report", "warn");
        break;
      case "run.killed":
        this.killed = true;
        this.active = undefined;
        break;
      case "run.error":
        this.open(`error-${at}`, at, "The run hit an error", "bad").lines.push({ tone: "bad", text: clean(str(d.message)) });
        break;
      case "run.finished":
        this.finished = { reason: clean(str(d.stopReason)) };
        if (this.current?.state === "run") this.current.state = "warn";
        this.active = this.waiting = this.flash = this.attempt = undefined;
        this.open("finished", at, "Night shift over", "info").lines.push({ tone: "dim", text: `Stopped because ${this.finished.reason}` });
        break;
    }
  }

  private stepStarted(d: Data, at: string): void {
    const step = str(d.step);
    if (step === "repair") this.board?.tirionStarted(at);
    if (d.scope === "setup") {
      const key = `setup:${str(d.epoch)}`;
      if (this.current?.key !== key) this.current = this.open(key, at, this.pinnedOnce ? "Taking another look at the code" : `Getting to know ${this.repo}`);
      this.waiting = undefined;
    }
    const text = STEP_TEXT[step];
    if (this.current && text) this.current.lines.push({ tone: "run", text: text[0], step });
    this.active = { step, since: at, ...this.tailFor(step, d) };
  }

  /**
   * One event of the agent team. A line spins from the moment an agent's turn starts until its turn
   * ends; nothing is shown for an agent the log has not said is at work.
   */
  private teamEvent(type: string, d: Data, at: string): void {
    const item = this.current;
    const agent = str(d.agent);
    const name = agentName(agent);
    const running = (who: string) => {
      for (let i = (item?.lines.length ?? 0) - 1; i >= 0; i -= 1) {
        const line = item!.lines[i]!;
        if (line.tone === "run" && line.step === `agent:${who}`) return line;
      }
      return undefined;
    };
    if (type === "agent.started" || type === "agent.unavailable") this.teamAsked.add(`${str(d.issue)}#${num(d.attempt)}:${str(d.step)}`);
    switch (type) {
      case "agent.started":
        this.teamSeen = true;
        if (!this.board && this.attempt) this.board = new TeamBoard(`${this.attempt.key}#${this.attempt.n}`);
        this.board?.started(agent, clean(str(d.model)), at);
        this.teamNow = { agent, since: at };
        item?.lines.push({ tone: "run", text: `${name} is working`, note: clean(str(d.model)), step: `agent:${agent}` });
        break;
      case "agent.fallback": {
        this.board?.fallback(agent, clean(str(d.model)), d.next ? clean(str(d.next)) : undefined);
        const line = running(agent);
        if (line && d.next) line.note = clean(str(d.next));
        item?.lines.push({ tone: "warn", text: `${name}: ${clean(str(d.model))} didn’t answer, ${d.next ? `trying ${clean(str(d.next))}` : "no other model left"}`, note: clean(str(d.reason)).slice(0, 120) });
        break;
      }
      case "agent.turn": {
        if (this.teamNow?.agent === agent) this.teamNow = undefined;
        const answered = num(d.failedRequests) < num(d.requests);
        this.board?.turn(agent, clean(str(d.model)), num(d.requests), num(d.failedRequests), num(d.durationMs));
        const done: FeedLine = { tone: answered ? "dim" : "warn", text: `${name} ${answered ? "answered" : "got no answer"}`, note: `${clean(str(d.model))}, ${took(num(d.durationMs))}`, detail: true, step: `agent:${agent}` };
        const line = running(agent);
        if (line) Object.assign(line, done);
        else item?.lines.push(done);
        break;
      }
      case "agent.handoff": {
        const reason = clean(str(d.reason)).slice(0, 160);
        this.board?.handoff(str(d.from), str(d.to), reason, at);
        item?.lines.push({ tone: "text", text: `${agentName(str(d.from))} handed over to ${agentName(str(d.to))}`, ...(reason ? { note: `“${reason}”` } : {}) });
        break;
      }
      case "agent.answer": {
        this.teamNow = undefined;
        this.board?.answer(agent, str(d.kind));
        const said = clean(Array.isArray(d.reasons) ? d.reasons.map(String).filter(Boolean).join("; ") : "");
        const reasons = said ? `“${said}”` : "";
        if (d.kind === "work_order") item?.lines.push({ tone: "ok", text: `Work order: ${clean(str(d.approach))}` });
        else if (d.kind === "rework") item?.lines.push({ tone: "warn", text: `The Verifier asked for a new work order: ${clean(str(d.approach))}` });
        else if (d.kind === "needs_person") item?.lines.push({ tone: "warn", text: `The ${name} says a person should look at this`, note: `“${clean(str(d.reason))}”` });
        else if (d.kind === "confirm") item?.lines.push({ tone: "text", text: "The Verifier has nothing to object to", ...(reasons ? { note: reasons } : {}) });
        else if (d.kind === "doubt") item?.lines.push({ tone: "warn", text: "The Verifier doubts the fix", ...(reasons ? { note: reasons } : {}) });
        break;
      }
      case "agent.unavailable":
        this.teamNow = undefined;
        this.board?.unavailable(str(d.step));
        item?.lines.push({ tone: "warn", text: "The agent team couldn’t help this time", note: clean(str(d.reason)).slice(0, 160) });
        break;
    }
  }

  /** A team step is over: an agent line that never got its end must not keep spinning. */
  private settleTeam(item: FeedItem): void {
    this.teamNow = undefined;
    for (const line of item.lines) {
      if (line.tone !== "run" || !line.step?.startsWith("agent:")) continue;
      Object.assign(line, { tone: "warn", text: `${agentName(line.step.slice(6))} didn’t report back`, note: "" });
      delete line.step;
    }
  }

  private stepFinished(d: Data): void {
    const step = str(d.step);
    this.poll();
    if (this.active?.step === step) this.active = undefined;
    this.board?.stepOver(step, { ...(d.skipped ? { skipped: true } : {}), ...(d.ok === false ? { ok: false } : {}), durationMs: num(d.durationMs) });
    const item = this.current;
    if (!item) return;
    if (step === "triage" || step === "review") this.settleTeam(item);
    const line = TAGGED(item, step);
    const time = took(num(d.durationMs));
    if (d.skipped) {
      if (line) item.lines.splice(item.lines.indexOf(line), 1);
      return;
    }
    if (d.ok === false) {
      const text = STEP_TEXT[step]?.[0] ?? QUIET_STEP[step] ?? step;
      const failed: FeedLine = { tone: "bad", text: `Failed: ${text}`, note: clean(str(d.error)), step };
      if (line) {
        delete line.progress;
        Object.assign(line, failed);
      } else item.lines.push(failed);
      return;
    }
    if (line) {
      delete line.progress;
      Object.assign(line, { tone: "dim", text: STEP_TEXT[step]![1], note: time });
    } else if (this.happened(step)) item.lines.push({ tone: "dim", text: QUIET_STEP[step] ?? step, note: time, detail: true, step });
  }

  /** The recorded result of a step, known once its epoch ends: now a verdict can be stated. */
  private stepResult(type: string, d: Data): void {
    if (type === "setup.step" || !this.current) return;
    const step = str(d.step);
    const line = TAGGED(this.current, step);
    if (!line || d.status !== "succeeded") return;
    if (step === "repair" && d.outcome && d.outcome !== "success") Object.assign(line, { tone: "warn", text: "Tirion stopped early", note: clean(str(d.outcome).replaceAll("_", " ")) });
    else if (step === "scope" && Array.isArray(d.files)) {
      const broken = Array.isArray(d.violations) ? d.violations.length : 0;
      line.detail = false;
      Object.assign(line, { tone: broken ? "bad" : "ok", text: `Changed ${plural(d.files.length, "file")}`, note: `+${num(d.added)} -${num(d.removed)}${broken ? ", more than I planned" : ""}` });
    } else if (step === "tests" && d.ran) {
      const broke = Array.isArray(d.newlyFailing) ? d.newlyFailing.length : 0;
      Object.assign(line, { tone: broke ? "bad" : "ok", text: `${plural(num(d.total), "test")} ran, ${broke ? `${broke} newly failing` : "nothing new broke"}` });
    } else if (step === "verify" && d.ok) {
      const fresh = Array.isArray(d.newIssues) ? d.newIssues.length : 0;
      Object.assign(line, { tone: d.targetFixed && !fresh ? "ok" : "bad", text: `SonarQube: ${d.targetFixed ? "the problem is gone" : "the problem is still there"}, ${fresh ? `${plural(fresh, "new problem")}` : "no new ones"}` });
    } else if (step === "pr" && d.url) Object.assign(line, { tone: "ok", text: `Pull request #${num(d.number)} is open`, note: clean(str(d.url)) });
  }

  private attemptFinished(d: Data): void {
    const key = str(d.issue);
    const verdict = str(d.verdict);
    const reasons = clean(Array.isArray(d.reasons) ? d.reasons.join("; ") : "");
    const file = base(this.attempt?.file ?? "");
    const item = this.current;
    const until = this.now() + 9000;
    if (verdict === "accept") {
      this.statuses.set(key, "verified");
      const pr = d.pr as Data | null | undefined;
      if (item) item.state = "ok";
      this.flash = { mood: "happy", head: pr ? `Fixed. Pull request #${num(pr.number)} is open` : `Fixed ${file}`, say: "The problem is gone and nothing new broke. Merging it is your call.", until };
    } else if (verdict === "reject") {
      this.statuses.set(key, "rejected");
      if (item) item.state = "bad";
      item?.lines.push({ tone: "bad", text: "Thrown away, nothing was pushed", note: reasons });
      this.flash = { mood: "oops", head: "That fix didn’t pass", say: "It goes in the bin. The reason will be in your report.", until };
    } else if (verdict === "escalate" && d.underReview === true) {
      // Every check passed and nobody second-guessed it: still `escalated` for the count, but said plainly.
      this.statuses.set(key, "escalated");
      if (item) item.state = "warn";
      item?.lines.push({ tone: "warn", text: "Fix under review: it passed every check, but no second opinion was possible", note: "nothing was pushed; the change is in the report" });
      this.flash = { mood: "think", head: "This fix is waiting for you", say: "It passed every check but I couldn’t get a second opinion, so it’s waiting in the report.", until };
    } else if (verdict === "escalate") {
      this.statuses.set(key, "escalated");
      if (item) item.state = "warn";
      item?.lines.push({ tone: "warn", text: "Needs you: I can’t tell if this is right", note: reasons });
      this.flash = { mood: "think", head: "This one needs you", say: "I couldn’t prove it either way, so I’m leaving it for you in the report.", until };
    } else {
      if (item) item.state = "warn";
      item?.lines.push({ tone: "warn", text: verdict === "provider_retry" ? "The model wasn’t available, this try doesn’t count" : "Not good enough, I’ll try again", note: reasons });
      this.flash = { mood: "oops", head: verdict === "provider_retry" ? "The model wasn’t available" : "Not good enough yet", say: verdict === "provider_retry" ? "I’ll use another one, or wait until it’s back." : "I’ll have another go, knowing what went wrong.", until };
    }
    this.active = this.attempt = this.teamNow = undefined;
  }

  // ------------------------------------------------------------------------------ the scene

  /**
   * The team's rows, during a fix that has them: not between fixes, not for a team that is switched off
   * or an old log (no agent ever started there), and not once the night is over.
   */
  team(): TeamPanel | undefined {
    if (!this.board || !this.attempt || this.finished) return undefined;
    return this.board.snapshot(["scope", "diff", "tests", "verify"].includes(this.active?.step ?? ""));
  }

  /** The agents that are at work, as the log says; for a terminal too small for the panel. */
  teamWorking(): string[] {
    return this.attempt && !this.finished ? (this.board?.working().map((r) => r.name) ?? []) : [];
  }

  scene(): Scene {
    const now = this.now();
    const t = this.tally;
    if (this.finished) {
      if (this.finished.reason.startsWith("preflight failed")) return { stage: 0, mood: "oops", head: "Can’t start yet", say: "Fix the checks marked in red, then run me again. Nothing was changed." };
      return {
        stage: STAGES.length,
        mood: t.verified > 0 ? "happy" : this.finished.reason.startsWith("of an error") ? "oops" : "think",
        head: `Night shift over. ${t.verified ? `${plural(t.verified, "fix", "fixes")} to review` : "No fixes this time"}`,
        say: t.verified ? "They passed your tests and a fresh scan. Read them before you merge, I can still be wrong." : "Nothing passed every check, so nothing was pushed. The report says why."
      };
    }
    if (this.paused) return { stage: 3, mood: "sleep", head: `Paused at ${clock(this.paused.at)}`, say: `I was here: ${clean(duringText(this.paused.during))}. I’ll go on from there.` };
    if (this.flash && now < this.flash.until) return { stage: 5, mood: this.flash.mood, head: this.flash.head, say: this.flash.say };
    const busy = (text: string) => (this.active ? { busy: { text, since: this.active.since } } : {});
    const step = this.active?.step ?? "";
    if (this.waiting) return { stage: 3, mood: "sleep", head: `${waitText(this.waiting.reason)[0]} until ${clock(this.waiting.until)}`, say: `${waitText(this.waiting.reason)[1]}. I’ll carry on by myself.` };
    if (this.attempt) {
      const file = base(this.attempt.file);
      const again = this.current?.title.includes(", continued") ?? false;
      const message = clean(this.issue(this.attempt.key)?.message ?? "One small, bounded change.");
      // While the team is asked, the headline, the mug and the spinner follow the agent the log says is at work, and only that one.
      // A fix the Verifier sent back: the stage is Plan again while the Planner and the Engineer rework it. The mug still acts out whoever is at work.
      if (step === "review" && this.active && this.board?.sentBack()) {
        const who = this.teamNow ? TEAM_SCENE[this.teamNow.agent] : undefined;
        return { stage: 2, mood: who?.mood ?? "think", head: "The Verifier sent it back", say: "The Planner gets the reason and tries another way.", busy: { text: who?.busy ?? "Asking the agent team", since: this.teamNow?.since ?? this.active.since } };
      }
      const at = this.teamNow && this.active && ["triage", "review"].includes(step) ? TEAM_SCENE[this.teamNow.agent] : undefined;
      if (at && this.teamNow) return { stage: step === "triage" ? 2 : 4, mood: at.mood, head: at.head(file), say: at.say, busy: { text: at.busy, since: this.teamNow.since } };
      const team = (fallback: string) => (this.active ? { busy: { text: fallback, since: this.active.since } } : {});
      if (["worktree", "plan", "triage"].includes(step)) return { stage: 2, mood: "think", head: `Planning a fix for ${file}`, say: "Which files, how big, and what counts as fixed. Decided before any code changes.", ...(step === "triage" ? team("Asking the agent team") : busy("Planning")) };
      if (["diff", "scope", "tests", "verify", "review"].includes(step)) return { stage: 4, mood: step === "review" ? "think" : "test", head: `Checking the fix in ${file}`, say: "Your tests, then a fresh SonarQube scan. The agent doesn’t get to grade its own work.", ...(step === "review" ? team("Asking the agent team") : busy(step === "verify" ? "Waiting for SonarQube" : step === "tests" ? "Running your tests" : "Reading the change")) };
      if (["decision", "commit", "push", "pr"].includes(step)) return { stage: 5, mood: "test", head: `Deciding on ${file}`, say: "Fixed rules look at the evidence. The Verifier can only make the verdict stricter, never approve.", ...busy(step === "pr" ? "Opening the pull request" : "Deciding") };
      return { stage: 3, mood: "code", head: `${again ? "Back to fixing" : "Fixing"} ${file}`, say: message, ...busy("Tirion is writing the fix") };
    }
    if (step === "prioritise") return { stage: 1, mood: "think", head: "Picking what to fix first", say: "Small, safe and testable goes first. Risky stuff waits for you.", ...busy("Ranking the problems") };
    if (step === "baseline-tests") return { stage: 0, mood: "test", head: `Running ${this.repo}’s tests`, say: this.baselineRuns > 1 ? "Before I touch anything, and more than once, so a flaky test can’t fool me later." : "Before I touch anything, so I know what was already broken.", ...busy("Running your tests") };
    if (step) return { stage: 0, mood: "scan", head: `Looking for problems in ${this.repo}`, say: "SonarQube reads the code and lists what’s wrong with it.", ...busy(/scan|verify-baseline/.test(step) ? "Waiting for SonarQube" : "Setting up") };
    if (this.checking || !this.items.some((i) => i.key.startsWith("setup:"))) return { stage: 0, mood: "scan", head: "Checking everything is ready", say: "Better to find a missing key now than at 3 in the morning.", busy: { text: "Checking", since: this.startedAt ?? new Date(now).toISOString() } };
    return { stage: 3, mood: "think", head: "Choosing the next fix", say: "One at a time, most useful first." };
  }

  // ------------------------------------------------------------------------- live file following

  private tailFor(step: string, d: Data): { tail?: Tail } {
    const dir = d.scope === "setup" ? join(this.runDir, "baselines", str(d.epoch)) : join(this.runDir, "attempts", str(d.issue), `a${num(d.attempt)}`);
    switch (step) {
      case "baseline-tests":
        return { tail: new Tail(Array.from({ length: this.baselineRuns }, (_, i) => join(dir, `baseline${i ? `-${i + 1}` : ""}-tests.log`))) };
      case "tests":
        return { tail: new Tail([join(dir, "repair-tests.log")]) };
      case "baseline-scan":
        return { tail: new Tail([join(dir, "scan", "scanner.log")]) };
      case "verify-baseline":
      case "verify":
        return { tail: new Tail([join(dir, "verify-scan", "scanner.log")]) };
      case "repair":
        return { tail: new Tail([join(dir, "tirion-events.jsonl")]) };
      default:
        return {};
    }
  }

  /** Reads whatever the running step has written since the last call. Cheap; call it on a timer. */
  poll(): void {
    const { active, current } = this;
    if (!active?.tail || !current) return;
    const line = TAGGED(current, active.step);
    if (!line) return;
    try {
      for (const { text, file } of active.tail.read()) {
        if (active.step === "repair") this.toolEvent(current, text);
        else if (active.step.endsWith("tests")) {
          const percent = /\[\s*(\d{1,3})%\]\s*$/.exec(text);
          if (percent) {
            line.progress = Math.min(1, Number(percent[1]) / 100);
            if (active.step === "baseline-tests" && this.baselineRuns > 1) line.note = `round ${file + 1} of ${this.baselineRuns}`;
          }
        } else {
          const said = scannerSaid(text);
          if (said) line.note = clean(said).slice(0, 90);
        }
      }
    } catch {
      // the file can vanish or be half-written; the next poll tries again
    }
  }

  /** One line of Tirion's event stream: what it reads, runs and changes. */
  private toolEvent(item: FeedItem, raw: string): void {
    if (!raw.includes('"tool_call_')) return;
    let event: { type?: string; data?: Data };
    try {
      event = JSON.parse(raw) as typeof event;
    } catch {
      return;
    }
    const d = event.data ?? {};
    const push = (line: FeedLine) => {
      item.lines.push({ ...line, nested: true, detail: true });
    };
    if (event.type === "tool_call_completed") {
      const said = item.lines.at(-1)?.text.startsWith("that didn’t work");
      if ((d.status === "Error" || d.status === "Stale") && !said) push({ tone: "warn", text: "that didn’t work, trying another way" });
      return;
    }
    if (event.type !== "tool_call_started") return;
    const a = (d.arguments ?? {}) as Data;
    const name = str(d.name);
    // The team panel's Tirion row says what its event stream shows, no more.
    const first = (a.operations as Data[] | undefined)?.[0];
    const file = clean(base(str(a.path ?? first?.path)));
    this.board?.tirionDoing(name === "read_slice" ? (file ? `reading ${file}` : "reading the code") : name === "grep" ? "searching the code" : name === "shell" ? "running a command" : name === "apply_patch" || name === "write_file" ? (file ? `editing ${file}` : "editing") : "working on it");
    if (name === "read_slice") push({ tone: "text", text: `Read ${clean(base(str(a.path)))}`, ...(a.start_line ? { note: `lines ${num(a.start_line)} to ${num(a.end_line)}` } : {}) });
    else if (name === "grep") push({ tone: "text", text: `Search “${clean(str(a.pattern)).slice(0, 60)}”`, note: clean(str(a.path)) });
    else if (name === "shell") push({ tone: "text", text: `Run ${shortCommand(clean(str(a.command)))}` });
    else if (name === "apply_patch" && Array.isArray(a.operations)) {
      for (const op of a.operations as Data[]) {
        const diff = changedLines(str(op.search), str(op.replace));
        push({ tone: "text", text: `Edit ${clean(base(str(op.path)))}`, note: `+${diff.filter((x) => x.tone === "add").length} -${diff.filter((x) => x.tone === "del").length}` });
        for (const x of diff.slice(0, 8)) push(x);
        if (diff.length > 8) push({ tone: "dim", text: `and ${diff.length - 8} more lines` });
      }
    } else if (name === "write_file" && typeof a.path === "string") {
      // A whole file written: its lines are all new as far as the log can tell.
      const written = changedLines("", str(a.content));
      push({ tone: "text", text: `Write ${clean(base(a.path))}`, note: `+${written.length}` });
      for (const x of written.slice(0, 8)) push(x);
      if (written.length > 8) push({ tone: "dim", text: `and ${written.length - 8} more lines` });
    } else push({ tone: "text", text: clean(name.replaceAll("_", " ")) });
  }
}

/** What a wait is called, and why it happens. */
function waitText(reason: string): [string, string] {
  if (reason.startsWith("pacing")) return ["Coffee break", "Spacing out the fixes so your model plan lasts the night"];
  if (reason.includes("new commits")) return ["Keeping watch", "My list is done, so I’m looking out for new commits"];
  return ["Waiting for a model", clean(reason).replace(/^./, (c) => c.toUpperCase()).replace(/\.$/, "")];
}

/** A command without the long folder in front of its program. */
const shortCommand = (command: string) =>
  command
    .replace(/^&\s*/, "")
    .replace(/^["']?[A-Za-z]:[\\/].*[\\/]([\w.-]+)\.exe["']?(?=\s|$)/, "$1")
    .replace(/^(["']?)(?:[A-Za-z]:)?[\\/](?:(?!\1\s)[^"'])*?[\\/]([\w.-]+?)(?:\.exe)?\1(?=\s|$)/, "$2");

/** The lines a search/replace really changes, without the shared context around them. */
export function changedLines(before: string, after: string): FeedLine[] {
  const a = before.replace(/\n$/, "").split("\n");
  const b = after.replace(/\n$/, "").split("\n");
  while (a.length && b.length && a[0] === b[0]) a.shift(), b.shift();
  while (a.length && b.length && a.at(-1) === b.at(-1)) a.pop(), b.pop();
  const indent = Math.min(...[...a, ...b].filter((l) => l.trim()).map((l) => l.length - l.trimStart().length), 80);
  const line = (tone: "add" | "del") => (l: string): FeedLine => ({ tone, text: `${tone === "add" ? "+" : "-"} ${clean(l.slice(indent))}` });
  return [...a.filter((l) => l.trim()).map(line("del")), ...b.filter((l) => l.trim()).map(line("add"))];
}

/** Follows files that are still being written, one after the other, returning complete new lines. */
class Tail {
  private readonly files: string[];
  private readonly offsets: number[];

  constructor(files: string[]) {
    this.files = files;
    this.offsets = files.map(() => 0);
  }

  read(): { text: string; file: number }[] {
    const out: { text: string; file: number }[] = [];
    this.files.forEach((path, file) => {
      if (!existsSync(path)) return;
      const fd = openSync(path, "r");
      try {
        const size = Math.min(fstatSync(fd).size - this.offsets[file]!, 4_000_000);
        if (size <= 0) return;
        const buffer = Buffer.alloc(size);
        const got = readSync(fd, buffer, 0, size, this.offsets[file]!);
        const end = buffer.subarray(0, got).lastIndexOf(10);
        if (end < 0) return;
        this.offsets[file]! += end + 1;
        for (const text of buffer.subarray(0, end).toString("utf8").split(/\r?\n/)) out.push({ text, file });
      } finally {
        closeSync(fd);
      }
    });
    return out;
  }
}
