import { resolveConfig, type OracleConfig } from "../../src/config.ts";
import type { SonarIssue } from "../../src/sonar/client.ts";

export const PROJECT = "demo_project";

export function issue(over: Partial<SonarIssue> & { key: string }): SonarIssue {
  return {
    rule: "python:S1481",
    component: `${PROJECT}:app/service.py`,
    project: PROJECT,
    line: 10,
    textRange: { startLine: 10, endLine: 10 },
    message: "Remove the unused local variable.",
    effort: "5min",
    impacts: [{ softwareQuality: "MAINTAINABILITY", severity: "LOW" }],
    issueStatus: "OPEN",
    ...over
  };
}

export function config(over: Record<string, unknown> = {}, baseDir = process.cwd()): OracleConfig {
  return resolveConfig(
    {
      target: { repo: "someone/demo", baseBranch: "main" },
      sonar: { organization: "org", projectKey: PROJECT },
      tests: { command: ["python", "-m", "pytest", "--junitxml={junit}"] },
      ...over
    },
    baseDir,
    {}
  );
}
