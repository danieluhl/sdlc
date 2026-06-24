import { readFileSync } from "node:fs";

import type { CapLabel, TargetRepoConfig, WorkPlan } from "../types.js";
import { extractGitHubUrl, gh } from "./gh.js";

export interface CreatedIssue {
  url: string;
  number: string;
}

export function readIssueCreationGuide(config: TargetRepoConfig): string | null {
  if (!config.issueCreationGuidePath) return null;
  return readFileSync(config.issueCreationGuidePath, "utf8");
}

export function parseIssueNumber(issueUrl: string): string | null {
  const match = /\/issues\/(\d+)\/?(?:\?.*)?$/i.exec(issueUrl);
  return match?.[1] ?? null;
}

export function createTrackingIssue(args: {
  config: TargetRepoConfig;
  plan: WorkPlan;
  body: string;
  dryRun?: boolean;
}): CreatedIssue | null {
  const title = args.plan.title;
  const label = args.plan.capLabel satisfies CapLabel;

  if (args.dryRun) {
    console.error(`[sdlc:issue] dry-run: would create issue "${title}" with ${label}`);
    return { url: "https://github.com/example/repo/issues/0", number: "0" };
  }

  const output = gh(
    [
      "issue",
      "create",
      "--title",
      title,
      "--body",
      args.body,
      "--label",
      label,
    ],
    args.config.rootPath
  );

  const url = extractGitHubUrl(output);
  const number = parseIssueNumber(url);
  if (!number) {
    throw new Error(`Could not parse issue number from: ${output}`);
  }

  return { url, number };
}

export function verifyCapLabel(config: TargetRepoConfig, issueNumber: string): void {
  const labelsJson = gh(
    ["issue", "view", issueNumber, "--json", "labels"],
    config.rootPath
  );
  const parsed = JSON.parse(labelsJson) as { labels: Array<{ name: string }> };
  const capLabels = parsed.labels
    .map((l) => l.name)
    .filter((name) => name.startsWith("cap:"));
  if (capLabels.length !== 1) {
    throw new Error(
      `Issue #${issueNumber} must have exactly one cap: label; found: ${capLabels.join(", ") || "(none)"}`
    );
  }
}
