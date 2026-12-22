// The full-screen terminal dashboard: the mug and one plain sentence on top, a scrolling activity
// feed below it, and the score pinned at the bottom. It draws what NightFeed says and nothing else.
//
// It uses the terminal's alternate screen, so the shell's own history comes back when it closes.
// Only rows that changed are written, which keeps an all-night run light and free of flicker.

import { relative } from "node:path";
import { agentName } from "../agents/names.ts";
import type { FeedItem, FeedLine, NightFeed, TeamRow, Tone } from "./feed.ts";
import { compactText, type TeamHandoff } from "./team-panel.ts";
import { STAGES } from "./feed.ts";
import { bg, fg, MUG_ROWS, MUG_WIDTH, mugFrame, type Color } from "./pixel-mug.ts";

const SPINNER = "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏";
const bold = (s: string) => `\x1b[1m${s}\x1b[22m`;
// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-9;?]*[a-zA-Z]/g;

/** Columns one character takes: 2 for CJK and emoji, 0 for combining marks. */
function charWidth(ch: string): number {
  const c = ch.codePointAt(0)!;
  if ((c >= 0x300 && c <= 0x36f) || (c >= 0xfe00 && c <= 0xfe0f)) return 0;
  return (c >= 0x1100 && c <= 0x115f) || (c >= 0x2e80 && c <= 0xa4cf) || (c >= 0xac00 && c <= 0xd7a3) || (c >= 0xf900 && c <= 0xfaff) || (c >= 0xfe30 && c <= 0xfe6f) || (c >= 0xff00 && c <= 0xff60) || (c >= 0x1f300 && c <= 0x1faff) ? 2 : 1;
}
export const width = (s: string) => [...s.replace(ANSI, "")].reduce((n, ch) => n + charWidth(ch), 0);
const pad = (s: string, n: number) => s + " ".repeat(Math.max(0, n - width(s)));
function cut(s: string, n: number): string {
  if (width(s) <= n) return s;
  let out = "";
  let w = 0;
  for (const ch of s) {
    w += charWidth(ch);
    if (w > n - 1) break;
    out += ch;
  }
  return n > 0 ? `${out}…` : "";
}
/** Cuts a styled row to n columns, keeping its colour codes. */
function cutStyled(s: string, n: number): string {
  if (width(s) <= n) return s;
  let out = "";
  let w = 0;
  for (const part of s.split(/(\x1b\[[0-9;?]*[a-zA-Z])/)) {
    if (part.startsWith("\x1b")) out += part;
    else
      for (const ch of part) {
        w += charWidth(ch);
        if (w <= n) out += ch;
      }
  }
  return out;
}
function wrap(text: string, n: number, maxLines: number): string[] {
  const lines = [""];
  for (const word of text.split(" ")) {
    const next = `${lines.at(-1)} ${word}`.trim();
    if (width(next) > n && lines.at(-1)) lines.push(word);
    else lines[lines.length - 1] = next;
  }
  const kept = lines.slice(0, maxLines).map((l) => cut(l, n));
  if (lines.length > maxLines) kept[maxLines - 1] = cut(`${kept[maxLines - 1]} …`, n);
  return kept;
}

const MARK: Record<Tone, [Color, string]> = {
  ok: ["green", "✓ "], bad: ["red", "✗ "], warn: ["amber", "! "], run: ["cream", ""], text: ["cream", ""], dim: ["dim", ""], add: ["green", ""], del: ["red", ""]
};
const DOT: Record<FeedItem["state"], Color> = { run: "cream", ok: "green", bad: "red", warn: "amber", wait: "coffee", info: "muted" };

const bar = (part: number, size: number) => {
  const full = Math.round(part * size);
  return `${fg("coffee")}${"━".repeat(full)}${fg("faint")}${"━".repeat(size - full)}`;
};

export interface ViewOptions {
  columns: number;
  rows: number;
  frame: number;
  now: number;
  scroll?: number;
  details?: boolean;
  /** Only looking at a run: pausing and quitting it are not possible from here. */
  watching?: boolean;
}

function drawLine(line: FeedLine, w: number, first: boolean, frame: number): string {
  const lead = `${fg("faint")}${first ? "  └  " : "     "}${line.nested ? "  " : ""}`;
  const [color, mark] = MARK[line.tone];
  const spin = line.tone === "run" ? `${fg("red")}${SPINNER[frame % 10]} ` : `${fg(color)}${mark}`;
  let room = w - width(lead) - width(spin);
  const text = cut(line.text, room);
  room -= width(text) + 2;
  let tail = "";
  if (line.progress !== undefined && room > 18) {
    tail += `  ${bar(line.progress, 12)} ${fg("cream")}${Math.round(line.progress * 100)}%`;
    room -= 19;
  }
  if (line.note && room > 6) tail += `  ${fg("muted")}${cut(line.note, room)}`;
  return `${lead}${spin}${fg(line.tone === "ok" ? "cream" : line.nested && line.tone === "text" ? "dim" : color)}${text}${tail}`;
}

const SHORT_TIME = (ms: number) => (ms >= 60_000 ? `${Math.floor(ms / 60_000)}:${String(Math.floor((ms % 60_000) / 1000)).padStart(2, "0")}` : `${(ms / 1000).toFixed(1)}s`);

const ROW_MARK: Record<TeamRow["state"], [Color, string]> = {
  idle: ["faint", "○"], working: ["red", ""], done: ["green", "✓"], back: ["amber", "←"], doubt: ["amber", "!"], down: ["red", "✗"], cut: ["amber", "!"], skipped: ["faint", "–"]
};

/**
 * One row of the team panel, exactly `w` columns wide at most. Model names have their own column from 66 columns
 * on (wide enough for `claude-sonnet-5-5`); with less room they are left out, never cut. The marks are one column
 * wide everywhere (`←` and `~`, not `↩` and `↪`, which many terminals draw double).
 */
function teamRow(row: TeamRow, w: number, frame: number, now: number): string {
  const [color, mark] = ROW_MARK[row.state];
  const lead = `${fg(color)}${row.state === "working" ? SPINNER[frame % 10] : mark} ${fg(row.state === "idle" || row.state === "skipped" ? "muted" : "cream")}${pad(row.name, 9)} `;
  const time = row.state === "working" ? elapsed(Math.max(0, now - Date.parse(row.since ?? ""))) : row.tookMs !== undefined ? SHORT_TIME(row.tookMs) : "";
  const timeCol = `  ${pad(time, 5)}`;
  const model = row.model ? `${row.fallback ? "~" : ""}${row.model}` : "";
  const modelCol = 19;
  const withModel = w >= 66;
  const text = (room: number) => `${fg(row.state === "idle" || row.state === "skipped" ? "faint" : row.state === "working" ? "cream" : row.state === "done" ? "dim" : color)}${pad(cut(width(row.text) > room ? compactText(row.text) : row.text, room), room)}`;
  const room = Math.max(4, w - 12 - 7 - (withModel ? modelCol : 0));
  const modelText = withModel ? `${fg(row.fallback ? "amber" : "muted")}${pad(cut(model, modelCol - 1), modelCol)}` : "";
  return cutStyled(`${lead}${text(room)}${modelText}${fg("muted")}${timeCol}`, w);
}

/** The last handoff: the names in bold, red while it is fresh (1.2 s) and coffee after that, the reason dim. */
function teamHandoff(h: TeamHandoff, w: number, now: number): string {
  const head = cut(`${agentName(h.from)} → ${agentName(h.to)}`, w);
  const room = w - width(head) - 2;
  const reason = h.reason && room > 6 ? `  ${fg("dim")}${cut(`“${h.reason}”`, room)}` : "";
  return `${fg(now - Date.parse(h.at) < 1200 ? "red" : "coffee")}${bold(head)}${reason}`;
}

function feedRows(feed: NightFeed, w: number, options: ViewOptions): string[] {
  const out: string[] = [];
  for (const item of feed.items) {
    const time = new Date(item.at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
    const pulse = item.state === "run" && options.frame % 10 < 5 ? "muted" : DOT[item.state];
    if (out.length) out.push("");
    out.push(pad(`${fg(pulse)}● ${fg("cream")}${bold(cut(item.title, w - 9))}`, w - 5) + `${fg("muted")}${time}`);
    const lines = item.lines.filter((l) => !l.detail || item.state === "run" || options.details);
    // Tool activity can be long: while it runs, only its newest lines matter.
    const nested = lines.filter((l) => l.nested);
    const hidden = options.details ? new Set<FeedLine>() : new Set(nested.slice(0, Math.max(0, nested.length - 12)));
    // Tool lines sit under the step that made them, whatever was appended later.
    const top = lines.filter((l) => !l.nested);
    const ordered = top.flatMap((l) => (l.step === "repair" ? [l, ...nested.filter((n) => !hidden.has(n))] : [l]));
    ordered.forEach((l, i) => out.push(drawLine(l, w, i === 0, options.frame)));
  }
  return out;
}

/** The whole screen as `rows` strings, each exactly `columns` wide. Pure, so it can be tested. */
export function renderDashboard(feed: NightFeed, options: ViewOptions): string[] {
  const { columns, rows, frame, now } = options;
  const w = Math.max(20, Math.min(columns - 4, 130));
  const scene = feed.scene();
  const L: string[] = [];
  const right = feed.deadline && !feed.finished ? `works until ${new Date(feed.deadline).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}` : "";
  const title = `${fg("cream")}${bold("O R A C L E")} ${fg("red")}●`;
  const tag = w > 74 ? `${fg("dim")}  fixes code problems while you sleep` : "";
  L.push(pad(title + tag, w - width(right)) + fg("dim") + right);

  // The mug never gives way to the team: it is there from 78 columns and 24 rows.
  const big = columns >= 78 && rows >= 24;
  const tw = big ? w - MUG_WIDTH - 4 : w;
  const stages = STAGES.map((name, i) => (i < scene.stage ? `${fg("cream")}● ${name}` : i === scene.stage ? `${fg("red")}${scene.busy ? SPINNER[frame % 10] : "◆"} ${bold(name)}` : `${fg("faint")}○ ${name}`));
  const team = feed.team();
  const stageRows = tw >= 66 ? [stages.join("  ")] : [stages.slice(0, 4).join("  "), stages.slice(4).join("  ")];
  const talk = [
    ...wrap(scene.head, tw, 2).map((l) => fg("cream") + bold(l)),
    ...(big ? [""] : []),
    ...wrap(scene.say, Math.min(tw, 66), big ? 3 : 2).map((l) => fg("dim") + l),
    "",
    ...stageRows
  ];
  // During a fix with a team: headline, comment, stages, the five rows and the last handoff, in the mug's 14 rows.
  const panel = big && team ? [
    fg("cream") + bold(cut(scene.head, tw)),
    fg("dim") + cut(scene.say, tw),
    "",
    // Tight: only the stage that is on keeps its name.
    cutStyled(tw >= 58 ? stages.join("  ") : STAGES.map((name, i) => (i === scene.stage ? stages[i]! : stages[i]!.slice(0, stages[i]!.indexOf(" ") + 1).trimEnd())).join(" "), tw),
    "",
    ...team.rows.map((row) => teamRow(row, tw, frame, now)),
    "",
    ...(team.handoff ? [teamHandoff(team.handoff, tw, now)] : [])
  ] : undefined;
  if (big) {
    const mug = mugFrame(scene.mood, frame);
    const shown = panel ?? talk;
    const top = panel ? 1 : Math.max(0, Math.floor((MUG_ROWS - talk.length) / 2) + 1);
    mug.forEach((line, i) => L.push(pad(line, MUG_WIDTH + 4) + (shown[i - top] ?? "")));
  } else {
    // No mug and no panel: one line says who is at work, and the score and the keys keep their place.
    const working = feed.teamWorking();
    const who = working.length > 0 ? [`${fg("cream")}${cut(`${working.join(" and ")} ${working.length > 1 ? "are" : "is"} working`, tw)}`] : [];
    const budget = Math.max(2, rows - 4 - 3);
    const small = [...wrap(scene.head, tw, 1).map((l) => fg("cream") + bold(l)), ...who, ...stageRows, ...wrap(scene.say, Math.min(tw, 66), 2).map((l) => fg("dim") + l)];
    const compact = rows < 20 || who.length > 0 ? small : talk;
    L.push(...(rows < 20 ? [] : [""]), ...compact.slice(0, budget));
  }
  L.push(`${fg("faint")}${"─".repeat(w)}`);

  // pinned bottom: spinner line, rule, score, keys
  const t = feed.tally;
  const bottom: string[] = [];
  if (scene.busy) bottom.push(`${fg("red")}${SPINNER[frame % 10]} ${fg("cream")}${scene.busy.text}… ${fg("muted")}${elapsed(now - Date.parse(scene.busy.since))}`);
  else bottom.push("");
  bottom.push(`${fg("faint")}${"─".repeat(w)}`);
  if (t.total) {
    const size = Math.min(t.total, w > 90 ? 30 : 12);
    const seg = (n: number) => Math.round((n / t.total) * size);
    const [v, r, e] = [seg(t.verified), seg(t.rejected), seg(t.escalated)];
    const cells = `${fg("coffee")}${"▰".repeat(v)}${fg("red")}${"▰".repeat(r)}${fg("amber")}${"▰".repeat(e)}${fg("faint")}${"▱".repeat(Math.max(0, size - v - r - e))}`;
    bottom.push(`${cells}  ${fg("cream")}${bold(String(t.verified))} to review  ${bold(String(t.rejected))} thrown away${t.escalated ? `  ${bold(String(t.escalated))} need you` : ""}  ${bold(String(t.left))} left`);
  } else bottom.push(`${fg("muted")}Nothing picked yet`);
  bottom.push(feed.stopping && !feed.finished ? `${fg("amber")}quitting: finishing this fix, then the report${fg("muted")}   ctrl+c again to quit right now` : feed.pausing ? `${fg("amber")}pausing in a moment${fg("muted")}   ctrl+p again to pause right now` : `${fg("muted")}${options.watching ? "ctrl+c close" : "ctrl+p pause   ctrl+c quit"}   ↑↓ scroll   ctrl+o ${options.details ? "hide" : "show"} details`);

  const room = Math.max(0, rows - L.length - bottom.length);
  const all = feedRows(feed, w, options);
  const scroll = Math.max(0, Math.min(options.scroll ?? 0, Math.max(0, all.length - room)));
  const end = all.length - scroll;
  const part = all.slice(Math.max(0, end - room), end);
  if (scroll > 0 && part.length) part[part.length - 1] = `${fg("amber")}↓ ${scroll} newer lines, press end to jump back`;
  while (part.length < room) part.push("");
  L.push(...part, ...bottom);
  return L.slice(0, rows).map((line) => `${bg("bg")}${pad(cutStyled(`  ${line}`, columns), columns)}\x1b[0m`);
}

function elapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const p = (n: number) => String(n).padStart(2, "0");
  return s < 3600 ? `${Math.floor(s / 60)}:${p(s % 60)}` : `${Math.floor(s / 3600)}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`;
}

/** What stays in the shell after the dashboard closes. */
export function farewell(feed: NightFeed, runDir: string, columns: number, watching = false): string {
  if (watching && !feed.finished) return "\nYou left the dashboard. The run itself is not affected.\n";
  const scene = feed.scene();
  const t = feed.tally;
  // A command that can be pasted, whether this was started as `oracle` or as `node bin/oracle.mjs`.
  const script = process.argv[1] ?? "";
  const self = script.endsWith(".mjs") ? `node ${relative(process.cwd(), script).replaceAll("\\", "/")}` : "oracle";
  const lines = feed.finished
    ? [bold(scene.head), "", ...wrap(scene.say, 60, 3), "", `${t.verified} to review, ${t.rejected} thrown away, ${t.escalated} need you`, "", `Report  ${runDir}${runDir.includes("\\") ? "\\" : "/"}report.html`]
    : [bold(feed.paused ? scene.head : "Stopped before the end."), "", ...(feed.paused ? wrap(scene.say, 60, 3) : ["Nothing is lost."]), "", "Carry on from the same place with:", "", `${self} resume "${relative(process.cwd(), runDir) || "."}"`];
  if (columns < 80) return `\n${lines.join("\n")}\n`;
  const mug = mugFrame(feed.finished ? scene.mood : "sleep", 8);
  const top = Math.max(0, Math.floor((MUG_ROWS - lines.length) / 2) + 1);
  return `\n${mug.map((m, i) => `${m.replaceAll(bg("bg"), "\x1b[49m")}\x1b[0m    ${lines[i - top] ?? ""}`).join("\n")}\x1b[0m\n`;
}

/** Whether this terminal can show the dashboard. */
export const canShowDashboard = () => Boolean(process.stdout.isTTY && process.stdin.isTTY && process.env.TERM !== "dumb" && !process.env.NO_COLOR);

export class Dashboard {
  private readonly feed: NightFeed;
  private readonly runDir: () => string;
  private readonly onInterrupt: () => void;
  private readonly clock: () => number;
  private readonly watching: boolean;
  private readonly onPause: (() => void) | undefined;
  private timer: NodeJS.Timeout | undefined;
  private frame = 0;
  private scroll = 0;
  private details = false;
  private drawn: string[] = [];
  private open = false;

  constructor(options: { feed: NightFeed; runDir: () => string; onInterrupt: () => void; clock?: () => number; watching?: boolean; onPause?: () => void }) {
    this.feed = options.feed;
    this.runDir = options.runDir;
    this.onInterrupt = options.onInterrupt;
    this.clock = options.clock ?? Date.now;
    this.watching = options.watching ?? false;
    this.onPause = options.onPause;
  }

  start(): void {
    if (this.open) return;
    this.open = true;
    process.stdout.write("\x1b[?1049h\x1b[?25l\x1b[2J");
    process.stdin.setRawMode?.(true);
    process.stdin.resume();
    process.stdin.on("data", this.onKey);
    process.stdout.on("resize", this.onResize);
    process.on("exit", this.close);
    this.timer = setInterval(this.tick, 120);
    this.tick();
  }

  /** Leaves the alternate screen and prints the summary. Safe to call twice; also runs on exit. */
  close = (): void => {
    if (!this.open) return;
    this.open = false;
    clearInterval(this.timer);
    process.stdin.off("data", this.onKey);
    process.stdout.off("resize", this.onResize);
    process.off("exit", this.close);
    try {
      process.stdin.setRawMode?.(false);
      process.stdin.pause();
      process.stdout.write(`\x1b[0m\x1b[?25h\x1b[?1049l${farewell(this.feed, this.runDir(), process.stdout.columns ?? 80, this.watching)}`);
    } catch {
      // The terminal itself is gone.
    }
  };

  private onResize = (): void => {
    this.drawn = [];
    process.stdout.write("\x1b[0m\x1b[2J");
    this.draw();
  };

  // Raw mode turns Ctrl+C into a key, so it reaches O.R.A.C.L.E alone and not the tests or the
  // repair agent it started: the current step really does get to finish.
  private onKey = (data: Buffer): void => {
    const page = Math.max(5, (process.stdout.rows ?? 30) - 24);
    for (const key of data.toString("utf8").match(/\x1b\[[0-9;]*[A-Za-z~]|[\s\S]/g) ?? []) {
      if (key === "\x03") this.onInterrupt();
      else if (key === "\x10") this.onPause?.();
      else if (key === "\x0f") this.details = !this.details;
      else if (key === "\x0c") this.drawn = [];
      else if (key === "\x1b[A") this.scroll += 1;
      else if (key === "\x1b[B") this.scroll -= 1;
      else if (key === "\x1b[5~") this.scroll += page;
      else if (key === "\x1b[6~") this.scroll -= page;
      else if (key === "\x1b[F" || key === "\x1b[4~") this.scroll = 0;
    }
    this.scroll = Math.max(0, Math.min(this.scroll, 5000));
    if (this.open) this.draw();
  };

  private tick = (): void => {
    this.frame += 1;
    // Something else may have written to the screen: repaint everything now and then.
    if (this.frame % 100 === 0) this.drawn = [];
    this.feed.poll();
    this.draw();
  };

  private draw(): void {
    try {
      const rows = process.stdout.rows ?? 30;
      const columns = process.stdout.columns ?? 100;
      const next = renderDashboard(this.feed, { columns, rows, frame: this.frame, now: this.clock(), scroll: this.scroll, details: this.details, watching: this.watching });
      let out = "";
      next.forEach((line, i) => {
        if (line !== this.drawn[i]) out += `\x1b[${i + 1};1H${line}`;
      });
      this.drawn = next;
      if (out) process.stdout.write(`\x1b[?2026h${out}\x1b[?2026l`);
    } catch {
      // Drawing must never stop a run.
    }
  }
}
