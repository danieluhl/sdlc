import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";

import type { TargetRepoConfig } from "../types.js";

function git(args: string[], cwd: string): string {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();
}

function normalizeGitHubUrl(remote: string): string {
  if (remote.startsWith("git@github.com:")) {
    const path = remote.slice("git@github.com:".length).replace(/\.git$/, "");
    return `https://github.com/${path}`;
  }
  if (remote.startsWith("https://github.com/")) {
    return remote.replace(/\.git$/, "");
  }
  return remote.replace(/\.git$/, "");
}

export function resolveTargetRepo(repoPath: string): TargetRepoConfig {
  const rootPath = resolve(repoPath);
  if (!existsSync(rootPath)) {
    throw new Error(`Target repo path does not exist: ${rootPath}`);
  }

  let repoUrl: string;
  try {
    repoUrl = normalizeGitHubUrl(git(["remote", "get-url", "origin"], rootPath));
  } catch {
    throw new Error(
      `Could not resolve git remote for ${rootPath}. Ensure origin is configured.`
    );
  }

  let defaultBranch = "main";
  try {
    defaultBranch = git(["symbolic-ref", "refs/remotes/origin/HEAD"], rootPath)
      .replace("refs/remotes/origin/", "");
  } catch {
    try {
      defaultBranch = git(["rev-parse", "--abbrev-ref", "HEAD"], rootPath);
    } catch {
      defaultBranch = "main";
    }
  }

  const agentWorkRoot = join(rootPath, "agent-work");
  const issueCreationGuidePath = existsSync(
    join(rootPath, ".cursor/commands/_issue-creation.md")
  )
    ? join(rootPath, ".cursor/commands/_issue-creation.md")
    : null;

  return {
    rootPath,
    repoUrl,
    defaultBranch,
    agentWork: {
      root: agentWorkRoot,
      readyDir: join(agentWorkRoot, "ready"),
      workingDir: join(agentWorkRoot, "working"),
      completeDir: join(agentWorkRoot, "complete"),
    },
    issueCreationGuidePath,
  };
}

export function branchForTask(workItemId: string, taskName: string): string {
  const slug = workItemId.replace(/[^a-z0-9-]+/gi, "-").toLowerCase();
  return `agent/${slug}/${taskName}`;
}
