import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { HandoffSummary, TargetRepoConfig, WorkPlan } from "../types.js";
import { parseIssueNumber } from "./issue.js";
import { extractGitHubUrl, gh } from "./gh.js";

export function readPrCreationGuide(config: TargetRepoConfig): string | null {
  const path = join(config.rootPath, ".cursor/commands/commit-push.md");
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

export function formatPrTitle(plan: WorkPlan): string {
  const description =
    plan.title.length > 0
      ? plan.title.charAt(0).toLowerCase() + plan.title.slice(1)
      : plan.title;
  return `${plan.prType}: ${description}`;
}

export function formatPrBody(args: {
  issueNumber: string;
  summary: string;
  verification: string;
}): string {
  return [
    `Closes #${args.issueNumber}`,
    "",
    "## Summary",
    args.summary,
    "",
    "## Test plan",
    `- [ ] SDLC validation: \`${args.verification}\``,
  ].join("\n");
}

export function resolveDeliverableBranch(handoffs: HandoffSummary[]): {
  branch: string | null;
  allBranches: string[];
} {
  const branches = handoffs
    .map((h) => h.branch)
    .filter((branch): branch is string => Boolean(branch));
  const unique = [...new Set(branches)];
  const branch = branches.at(-1) ?? null;
  return { branch, allBranches: unique };
}

export function createPullRequest(args: {
  config: TargetRepoConfig;
  plan: WorkPlan;
  issueNumber: string;
  headBranch: string;
  body: string;
  dryRun?: boolean;
}): string | null {
  const title = formatPrTitle(args.plan);

  if (args.dryRun) {
    console.error(
      `[sdlc:pr] dry-run: would create PR "${title}" from ${args.headBranch} → ${args.config.defaultBranch} (Closes #${args.issueNumber})`
    );
    return null;
  }

  const output = gh(
    [
      "pr",
      "create",
      "--base",
      args.config.defaultBranch,
      "--head",
      args.headBranch,
      "--title",
      title,
      "--body",
      args.body,
    ],
    args.config.rootPath
  );

  return extractGitHubUrl(output);
}

export function verifyPullRequestLink(args: {
  config: TargetRepoConfig;
  prUrl: string;
  issueNumber: string;
}): void {
  const prMatch = /\/pull\/(\d+)/i.exec(args.prUrl);
  if (!prMatch) return;

  const json = gh(
    ["pr", "view", prMatch[1], "--json", "title,body"],
    args.config.rootPath
  );
  const pr = JSON.parse(json) as { title: string; body: string };
  const firstLine = pr.body.split("\n")[0]?.trim() ?? "";
  if (firstLine !== `Closes #${args.issueNumber}`) {
    throw new Error(
      `PR body must start with "Closes #${args.issueNumber}"; got "${firstLine}"`
    );
  }
}

export { parseIssueNumber };
