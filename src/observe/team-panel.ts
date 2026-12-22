// What the team panel shows: one row for each of the five who work on a fix (Scout, Planner,
// Engineer, Tirion, Verifier) and the last handoff. A row changes only when an event of the log says
// so: nobody is "working" because it is their turn on paper, and nothing here guesses what an agent
// thinks. The words are ours; the facts (who, which model, how long, why) are the log's.
//
// NightFeed owns one board for the fix it is on and draws nothing; dashboard.ts draws it.

export type TeamAgent = "scout" | "planner" | "engineer" | "tirion" | "verifier";

export const TEAM_ORDER: readonly TeamAgent[] = ["scout", "planner", "engineer", "tirion", "verifier"];

const NAME: Record<TeamAgent, string> = { scout: "Scout", planner: "Planner", engineer: "Engineer", tirion: "Tirion", verifier: "Verifier" };

/**
 * idle: has not been asked yet · working · done · back: sent the work back (the Verifier to the Planner) ·
 * doubt: says a person should look · down: could not answer · cut: was in the middle of it when the run died ·
 * skipped: not needed this time.
 */
export type RowState = "idle" | "working" | "done" | "back" | "doubt" | "down" | "cut" | "skipped";

export interface TeamRow {
  agent: TeamAgent;
  name: string;
  state: RowState;
  text: string;
  /** The model asked now (working) or the one that really answered (done), without its vendor. */
  model?: string;
  /** Another model than the first one was asked, because one failed. */
  fallback?: boolean;
  /** When it began, for the running time of a working row. */
  since?: string;
  /** How long its turn took, once it is over. */
  tookMs?: number;
}

export interface TeamHandoff {
  from: string;
  to: string;
  reason: string;
  /** When it happened (ISO), so the line can show it is fresh. */
  at: string;
}

export interface TeamPanel {
  rows: TeamRow[];
  handoff?: TeamHandoff;
}

const IDLE: Record<TeamAgent, string> = {
  scout: "waiting to look at it",
  planner: "waiting for the Scout",
  engineer: "waiting for a plan",
  tirion: "waiting for the work order",
  verifier: "waiting for something to check"
};

const WORKING: Record<TeamAgent, string> = {
  scout: "checking it’s safe to fix",
  planner: "working out what to change",
  engineer: "writing the work order",
  tirion: "writing the fix",
  verifier: "checking the fix"
};

const DONE: Record<TeamAgent, string> = {
  scout: "had a look",
  planner: "plan is ready",
  engineer: "work order is ready",
  tirion: "fix is written",
  verifier: "had a look"
};

/** After a fix is sent back, what the Engineer and Tirion had done no longer counts. */
const REDO: Partial<Record<TeamAgent, string>> = { engineer: "waiting for the new plan", tirion: "waiting for the next work order" };

/**
 * Shorter wording for a row that has less room than its text needs (the 80x24 screen), so a row is
 * never cut in the middle of a word. Texts that are not listed are short already.
 */
const COMPACT: Record<string, string> = {
  "checking it’s safe to fix": "checking it’s safe",
  "working out what to change": "working out the plan",
  "waiting for the work order": "waiting for the order",
  "waiting for something to check": "waiting for evidence",
  "waiting for the tests and the scan": "waiting for the tests",
  "waiting for the new plan": "waiting for the plan",
  "waiting for the next work order": "waiting for next order",
  "says a person should look": "a person should look"
};
export const compactText = (text: string): string => COMPACT[text] ?? text;

/** `groq:openai/gpt-oss-20b` is `gpt-oss-20b` on a row: the vendor and the maker take room and say little. */
export const shortModel = (model: string): string => model.replace(/^[^:]*:/, "").split("/").pop() ?? model;

const isAgent = (id: string): id is TeamAgent => (TEAM_ORDER as readonly string[]).includes(id);

export class TeamBoard {
  /** The fix it belongs to: `issue#attempt`. */
  readonly key: string;
  private readonly rows: Record<TeamAgent, TeamRow>;
  private last: TeamHandoff | undefined;

  constructor(key: string) {
    this.key = key;
    this.rows = Object.fromEntries(TEAM_ORDER.map((agent) => [agent, { agent, name: NAME[agent], state: "idle", text: IDLE[agent] } satisfies TeamRow])) as Record<TeamAgent, TeamRow>;
  }

  /** A new state starts from a clean row: what it keeps (its model, how long it took) is named by the caller. */
  private set(agent: TeamAgent, state: RowState, text: string, extra: Partial<Pick<TeamRow, "model" | "fallback" | "since" | "tookMs">> = {}): void {
    this.rows[agent] = { agent, name: NAME[agent], state, text, ...extra };
  }

  /** What a row keeps when its state changes but its turn does not. */
  private kept(agent: TeamAgent): Partial<Pick<TeamRow, "model" | "fallback" | "tookMs">> {
    const row = this.rows[agent];
    return { ...(row.model ? { model: row.model } : {}), ...(row.fallback ? { fallback: true } : {}), ...(row.tookMs !== undefined ? { tookMs: row.tookMs } : {}) };
  }

  /** An agent's turn begins. */
  started(agent: string, model: string, at: string): void {
    if (isAgent(agent)) this.set(agent, "working", WORKING[agent], { model: shortModel(model), since: at });
  }

  /** A model failed; `next` is asked now, if there is one. Either way the row says a fallback happened. */
  fallback(agent: string, model: string, next: string | undefined): void {
    if (!isAgent(agent)) return;
    const row = this.rows[agent];
    if (row.state === "working") this.set(agent, "working", row.text, { model: shortModel(next ?? model), fallback: true, ...(row.since ? { since: row.since } : {}) });
  }

  /** A turn is over; `model` is the one that really answered. */
  turn(agent: string, model: string, requests: number, failed: number, tookMs: number): void {
    if (!isAgent(agent)) return;
    if (failed >= requests) this.set(agent, "down", "couldn’t get an answer", { model: shortModel(model), fallback: failed > 0, tookMs });
    else this.set(agent, "done", DONE[agent], { model: shortModel(model), ...(failed > 0 ? { fallback: true } : {}), tookMs });
  }

  /** Omega carried a handoff out. */
  handoff(from: string, to: string, reason: string, at: string): void {
    this.last = { from, to, reason, at };
    if (!isAgent(from) || !isAgent(to)) return;
    const keep = this.kept(from);
    // The Verifier asking the Planner again is a fix sent back; any other handoff is just passing the work on
    // (the handoff line below the rows names who got it).
    if (from === "verifier") {
      this.set(from, "back", "sent it back", keep);
      if (to === "planner") for (const agent of ["engineer", "tirion"] as const) this.set(agent, "idle", REDO[agent]!);
    } else this.set(from, "done", "passed it on", keep);
  }

  /** The Verifier sent the fix back, and the Planner and the Engineer are working on another way. */
  sentBack(): boolean {
    return this.rows.verifier.state === "back";
  }

  /** What the team concluded. */
  answer(agent: string, kind: string): void {
    if (!isAgent(agent)) return;
    const keep = this.kept(agent);
    if (kind === "needs_person") this.set(agent, "doubt", "says a person should look", keep);
    else if (kind === "doubt") this.set(agent, "doubt", "doubts the fix", keep);
    else if (kind === "confirm") this.set(agent, "done", "nothing to object to", keep);
    else if (kind === "work_order") this.set(agent, "done", "work order is ready", keep);
    else if (kind === "rework") this.set(agent, "done", "new work order is ready", keep);
  }

  /** The team could not be asked at all in this step: whoever was to begin it could not answer. */
  unavailable(step: string): void {
    for (const agent of TEAM_ORDER) if (this.rows[agent].state === "working") this.set(agent, "down", "couldn’t get an answer", this.kept(agent));
    const first: TeamAgent = step === "review" ? "verifier" : "scout";
    if (this.rows[first].state === "idle") this.set(first, "down", "not available right now");
  }

  /** Tirion's step began. */
  tirionStarted(at: string): void {
    this.set("tirion", "working", WORKING.tirion, { since: at });
  }

  /** The model Tirion works with, as `tirion.started` / `tirion.resumed` say: `claude-sonnet-5-5` is shown as `sonnet-5-5`. */
  tirionModel(model: string): void {
    const row = this.rows.tirion;
    if (row.state === "working" && model) row.model = model.replace(/^claude-/, "");
  }

  /** What Tirion's event stream shows it doing: "reading ssl.py". */
  tirionDoing(text: string): void {
    if (this.rows.tirion.state === "working") this.rows.tirion.text = text;
  }

  /** A step of the fix is over. `skipped` steps never ran. */
  stepOver(step: string, how: { skipped?: boolean; ok?: boolean; durationMs?: number }): void {
    const triage: TeamAgent[] = ["scout", "planner", "engineer"];
    if (step === "triage") {
      for (const agent of triage) {
        const row = this.rows[agent];
        if (row.state === "working") this.set(agent, "cut", "never reported back", this.kept(agent));
        else if (row.state === "idle") this.set(agent, "skipped", "not needed this time");
      }
    } else if (step === "review") {
      const row = this.rows.verifier;
      if (row.state === "working") this.set("verifier", "cut", "never reported back", this.kept("verifier"));
      else if (row.state === "idle") this.set("verifier", "skipped", "nothing to look at");
    } else if (step === "repair") {
      const row = this.rows.tirion;
      const model = row.model ? { model: row.model } : {};
      if (how.skipped) this.set("tirion", "skipped", "not needed this time");
      else if (how.ok === false) this.set("tirion", "down", "stopped with an error", { ...model, tookMs: how.durationMs ?? 0 });
      else if (row.state === "working") this.set("tirion", "done", DONE.tirion, { ...model, tookMs: how.durationMs ?? 0 });
    }
  }

  /** The run died or paused: whoever was mid-turn is cut off, not left spinning. */
  cutOff(paused: boolean): void {
    for (const agent of TEAM_ORDER) {
      if (this.rows[agent].state === "working") this.set(agent, "cut", paused ? "paused here" : "cut off here", this.kept(agent));
    }
  }

  /** Who is at work now, by name, for a terminal too small for the panel. */
  working(): TeamRow[] {
    return TEAM_ORDER.map((agent) => this.rows[agent]).filter((row) => row.state === "working");
  }

  /** The rows as they are, with the Verifier waiting for the evidence while the tests and the scan run (they belong to nobody). */
  snapshot(evidenceRunning: boolean): TeamPanel {
    const rows = TEAM_ORDER.map((agent) => ({ ...this.rows[agent] }));
    const verifier = rows.find((r) => r.agent === "verifier")!;
    if (evidenceRunning && verifier.state === "idle") verifier.text = "waiting for the tests and the scan";
    return { rows, ...(this.last ? { handoff: { ...this.last } } : {}) };
  }
}
