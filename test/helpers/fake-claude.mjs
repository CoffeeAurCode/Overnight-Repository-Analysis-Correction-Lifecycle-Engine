// A stand-in for the `claude` program, run by node. It never calls any model. What it does is chosen by
// FAKE_CLAUDE_MODE; every call is appended as one JSON line to FAKE_CLAUDE_LOG (the arguments, the stdin
// text, and which of the secret variables it could see).

import { spawn } from "node:child_process";
import { appendFileSync, writeFileSync } from "node:fs";

const argv = process.argv.slice(2);
const mode = process.env.FAKE_CLAUDE_MODE ?? "confirm";
const flag = (name) => {
  const at = argv.indexOf(name);
  return at >= 0 ? argv[at + 1] : undefined;
};

let stdin = "";
process.stdin.setEncoding("utf8");
for await (const chunk of process.stdin) stdin += chunk;

const SECRETS = ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "SONAR_TOKEN", "GITHUB_TOKEN", "GH_TOKEN", "GROQ_API_KEY"];
if (process.env.FAKE_CLAUDE_LOG) {
  appendFileSync(
    process.env.FAKE_CLAUDE_LOG,
    `${JSON.stringify({ argv, stdin, cwd: process.cwd(), secretsSeen: SECRETS.filter((name) => process.env[name] !== undefined), hasPath: Boolean(process.env.PATH ?? process.env.Path) })}\n`
  );
}

const out = (value, code = 0) => {
  process.stdout.write(`${JSON.stringify(value)}\n`);
  process.exit(code);
};
const base = { type: "result", subtype: "success", is_error: false, usage: { input_tokens: 10, cache_creation_input_tokens: 200, cache_read_input_tokens: 3000, output_tokens: 50 }, modelUsage: { "claude-sonnet-5-5": { inputTokens: 10 } } };
const behaviour = { normalCase: "same", onError: "same", onCancelOrStop: "same" };
const schema = flag("--json-schema") ? JSON.parse(flag("--json-schema")) : { properties: {} };
const offersHandoff = Boolean(schema.properties?.handoff);
const verdictReply = (verdict, reasons) => ({ oldCode: behaviour, newCode: behaviour, callers: "none shown", skippedWork: "none", remainingRisk: "none", verdict, ...(reasons === undefined ? {} : { reasons }) });

if (argv.includes("--version")) {
  process.stdout.write("2.1.0 (Claude Code)\n");
  process.exit(0);
}
if (argv[0] === "auth" && argv[1] === "status") {
  if (mode === "signed-out") out({ loggedIn: false, authMethod: "none" }, 1);
  out({ loggedIn: true, authMethod: "claude.ai", email: "private.person@example.com", orgName: "Private Org", subscriptionType: "pro" });
}

switch (mode) {
  case "confirm":
    out({ ...base, structured_output: verdictReply("confirm", []) });
    break;
  case "doubt":
    out({ ...base, structured_output: verdictReply("doubt", ["the error path now swallows the exception"]) });
    break;
  case "handoff":
    out({ ...base, structured_output: { oldCode: behaviour, newCode: behaviour, callers: "none shown", skippedWork: "none", remainingRisk: "none", verdict: "handoff", handoff: { agent: "planner", reason: "SonarQube still reports the issue" } } });
    break;
  case "confirm-no-reasons":
    out({ ...base, structured_output: verdictReply("confirm") });
    break;
  case "confirm-null-reasons":
    out({ ...base, structured_output: verdictReply("confirm", null) });
    break;
  case "limit":
    out({ ...base, is_error: true, api_error_status: 429, result: `Claude AI usage limit reached|${Math.floor(Date.now() / 1000) + 7200}` }, 1);
    break;
  case "limit-plain":
    out({ ...base, is_error: true, api_error_status: 429, result: "You've hit your limit · resets 3pm (Europe/Berlin)" }, 1);
    break;
  case "login":
    out({ ...base, is_error: true, api_error_status: 401, result: "Invalid API key · Please run /login" }, 1);
    break;
  case "broken":
    process.stdout.write("this is { not json\n");
    break;
  case "exit3":
    process.stderr.write("something went wrong\n");
    process.exit(3);
    break;
  case "hang": {
    // A grandchild too, so that a test can see the whole tree end.
    const grandchild = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
    writeFileSync(process.env.FAKE_CLAUDE_PIDS, JSON.stringify({ child: process.pid, grandchild: grandchild.pid }));
    setInterval(() => {}, 1000);
    break;
  }
  default:
    out({ ...base, structured_output: verdictReply("confirm", []) });
}
