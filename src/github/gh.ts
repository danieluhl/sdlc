import { execFileSync } from "node:child_process";

export function gh(args: string[], cwd: string): string {
  return execFileSync("gh", args, { cwd, encoding: "utf8" }).trim();
}

export function extractGitHubUrl(output: string): string {
  const match = /https:\/\/github\.com\/[^\s]+/m.exec(output);
  return match?.[0] ?? output;
}
