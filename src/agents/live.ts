// The team call as it happens. `TeamOptions.onEvent` receives one event for each thing that really
// took place: an agent's turn began, a model failed and the next was asked, a turn ended, a handoff was
// carried out, the team reached its answer or could not. Nothing is made up and nothing is announced
// ahead of time: every event is read off the records of the model requests (`calls`), the same records
// the trace in the evidence log is built from, so the two cannot disagree.
//
// The callback belongs to someone else (the run's evidence log, the dashboard): whatever it does, even
// throwing, must never reach the team call. That is why every call into it goes through `emit`.

import type { AgentRole, ChainReport, ModelCallRecord } from "./models.ts";
import type { AgentTrace } from "./team.ts";

/** What the team concluded. A work order carries its approach in one sentence, not the whole order. */
export type TeamAnswer =
  | { kind: "work_order" | "rework"; approach: string }
  | { kind: "needs_person"; reason: string }
  | { kind: "confirm" | "doubt"; reasons: string[] };

export type TeamEvent =
  /** An agent's turn begins; `model` is the first model it asks. */
  | { type: "agent.started"; agent: AgentRole; model: string }
  /** `model` failed; `next` is asked in its place (the same model again after a short wait), when there is one. */
  | { type: "agent.fallback"; agent: AgentRole; model: string; next?: string; reason: string }
  /** An agent's turn ends. This is the same record the trace keeps. */
  | { type: "agent.turn"; turn: AgentTrace }
  /** Omega carried a handoff out. A handoff a model asked for and Omega refused never shows up here. */
  | { type: "agent.handoff"; from: string; to: string; reason: string }
  | { type: "agent.answer"; agent: string; answer: TeamAnswer }
  | { type: "agent.unavailable"; reason: string };

export type TeamEventSink = (event: TeamEvent) => void | Promise<void>;

const SHORT_REASON = 200;

/** The first sentence of a text, on one line and cut short when it still runs long. */
export function firstSentence(text: string, max = 240): string {
  const flat = text.replace(/\s+/g, " ").trim();
  const end = /[.!?](?=\s|$)/.exec(flat);
  const sentence = end ? flat.slice(0, end.index + 1) : flat;
  return sentence.length > max ? `${sentence.slice(0, max - 1)}…` : sentence;
}

/**
 * Follows the model requests of one call and reports them. A turn is what the trace calls an agent:
 * the run of requests of one agent, however many models it took. It ends when another agent's first
 * request begins (and a handoff is claimed only then, when the request before it asked for exactly that
 * agent: Omega's own routing is what makes the next agent run) or when the call is over (`close`).
 */
export class LiveReport implements ChainReport {
  private readonly sink: TeamEventSink | undefined;
  private readonly calls: readonly ModelCallRecord[];
  private readonly turnOf: (upTo: number) => AgentTrace | undefined;
  private open = false;

  /** `turnOf(n)` is the last agent's turn in the first `n` records. */
  constructor(sink: TeamEventSink | undefined, calls: readonly ModelCallRecord[], turnOf: (upTo: number) => AgentTrace | undefined) {
    this.sink = sink;
    this.calls = calls;
    this.turnOf = turnOf;
  }

  /** Hands one event to the callback. A callback that throws, or whose promise fails, is ignored. */
  emit(event: TeamEvent): void {
    if (!this.sink) return;
    try {
      const done = this.sink(event);
      if (done && typeof done.then === "function") done.then(undefined, () => undefined);
    } catch {
      // the callback is not ours to worry about
    }
  }

  asking(record: ModelCallRecord): void {
    try {
      const index = this.calls.indexOf(record);
      const before = index > 0 ? this.calls[index - 1] : undefined;
      if (before && before.agent === record.agent) return;
      if (before) this.endTurn(index);
      if (before?.ok && before.handoff?.to === record.agent) this.emit({ type: "agent.handoff", from: before.agent, to: record.agent, reason: before.handoff.reason });
      this.open = true;
      this.emit({ type: "agent.started", agent: record.agent as AgentRole, model: record.model });
    } catch {
      // reporting never changes the call
    }
  }

  failed(record: ModelCallRecord, next: string | undefined): void {
    this.emit({ type: "agent.fallback", agent: record.agent as AgentRole, model: record.model, ...(next ? { next } : {}), reason: (record.error ?? "failed").slice(0, SHORT_REASON) });
  }

  /** The call is over: the agent that was last at work ends its turn. */
  close(): void {
    try {
      if (this.open) this.endTurn(this.calls.length);
    } catch {
      // reporting never changes the call
    }
  }

  private endTurn(upTo: number): void {
    this.open = false;
    const turn = this.turnOf(upTo);
    if (turn) this.emit({ type: "agent.turn", turn });
  }
}
