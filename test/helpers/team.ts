// Stand-ins for the agent team's answers: results shaped exactly like prepareRepair / reviewRepair
// return them, so a run can be checked without a model or a network.

import type { AgentRole, AgentTrace, HandoffTrace, TeamTrace, WorkOrder } from "../../src/agents/index.ts";

export const ORDER: WorkOrder = {
  approach: "Remove the unused variable in area() and nothing else.",
  steps: ["Delete the unused assignment", "Leave the return value alone"],
  files: ["app/service.py"],
  watchOutFor: ["do not change the signature of area"]
};

export const OTHER_ORDER: WorkOrder = {
  approach: "Take a different route: change only the marked line, keep every comment.",
  steps: ["Replace the marker comment only"],
  files: ["app/service.py"],
  watchOutFor: ["the first attempt broke a test"]
};

/** A trace with fixed numbers: each agent made one request of 100 + 20 tokens and took 250 ms. */
export function traceOf(roles: AgentRole[], handoffs: HandoffTrace[] = []): TeamTrace {
  const agents: AgentTrace[] = roles.map((agent) => ({ agent, model: `groq:test/${agent}`, requests: 1, failedRequests: 0, fallbacks: [], inputTokens: 100, outputTokens: 20, totalTokens: 120, durationMs: 250 }));
  return { agents, handoffs, requests: agents.length, inputTokens: 100 * agents.length, outputTokens: 20 * agents.length, totalTokens: 120 * agents.length, durationMs: 250 * agents.length, droppedFiles: [], repairTried: false };
}

export const FORWARD_HANDOFFS: HandoffTrace[] = [
  { from: "scout", to: "planner", reason: "small local fix" },
  { from: "planner", to: "engineer", reason: "delete the unused line" }
];
