// How the agents are called in plain words (the dashboard, the report, the pull request). Kept apart
// from the model code so the readers of the evidence log need not load the model providers.

export type AgentRole = "scout" | "planner" | "engineer" | "verifier";

export const AGENT_NAMES: Record<AgentRole, string> = { scout: "Scout", planner: "Planner", engineer: "Engineer", verifier: "Verifier" };

/** The name of an agent id from the log; an id this version does not know is shown as it is. */
export const agentName = (agent: string): string => (AGENT_NAMES as Record<string, string | undefined>)[agent] ?? agent;
