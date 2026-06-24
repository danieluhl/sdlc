#!/usr/bin/env node
import { resolve } from "node:path";

import {
  DEFAULT_BUILD_MODEL,
  DEFAULT_PLAN_MODEL,
  resolveBuildModel,
  resolvePlanModel,
} from "./config/models.js";
import { runSdlc } from "./pipeline/run-sdlc.js";

function resolveRepoPath(explicit?: string): string {
  if (explicit) return resolve(explicit);
  if (process.env.SDLC_REPO) return resolve(process.env.SDLC_REPO);
  return process.cwd();
}

function printUsage(): void {
  console.error(`Usage: sdlc [options]

Run from the target repository directory, or pass --repo / set SDLC_REPO.

Options:
  --repo <path>       Target repository (default: $SDLC_REPO or current directory)
  --dry-run           Walk the pipeline without calling agents or mutating state
  --skip-issue        Skip GitHub issue creation (also skips PR)
  --skip-pr           Skip pull request creation
  --plan-model <id>   Model for plan phase (default: ${DEFAULT_PLAN_MODEL})
  --build-model <id>  Model for build/review/validate/fix (default: ${DEFAULT_BUILD_MODEL})
  --help              Show this help

Environment:
  CURSOR_API_KEY      Required unless --dry-run
`);
}

function parseArgs(argv: string[]): {
  repoPath?: string;
  dryRun: boolean;
  skipIssue: boolean;
  skipPr: boolean;
  planModel?: string;
  buildModel?: string;
  help: boolean;
} {
  const result = {
    repoPath: undefined as string | undefined,
    dryRun: false,
    skipIssue: false,
    skipPr: false,
    planModel: undefined as string | undefined,
    buildModel: undefined as string | undefined,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--") continue;
    switch (arg) {
      case "--repo":
        result.repoPath = argv[++i];
        break;
      case "--dry-run":
        result.dryRun = true;
        break;
      case "--skip-issue":
        result.skipIssue = true;
        break;
      case "--skip-pr":
        result.skipPr = true;
        break;
      case "--plan-model":
        result.planModel = argv[++i];
        break;
      case "--build-model":
        result.buildModel = argv[++i];
        break;
      case "--help":
      case "-h":
        result.help = true;
        break;
      default:
        throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return result;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printUsage();
    return;
  }

  const repoPath = resolveRepoPath(args.repoPath);
  console.error(`[sdlc] target repo: ${repoPath}`);

  const apiKey = process.env.CURSOR_API_KEY;
  if (!args.dryRun && !apiKey) {
    console.error("CURSOR_API_KEY is required unless --dry-run is set");
    process.exit(1);
  }

  const result = await runSdlc({
    repoPath,
    apiKey: apiKey ?? "dry-run",
    dryRun: args.dryRun,
    skipIssue: args.skipIssue,
    skipPr: args.skipPr,
    planModel: resolvePlanModel(args.planModel),
    buildModel: resolveBuildModel(args.buildModel),
  });

  const output = {
    planModel: resolvePlanModel(args.planModel),
    buildModel: resolveBuildModel(args.buildModel),
    workItemId: result.workItem.id,
    title: result.plan.title,
    tasks: result.plan.tasks.map((t) => t.name),
    buildStatuses: result.buildHandoffs.map((h) => ({
      task: h.taskName,
      status: h.status,
      branch: h.branch,
    })),
    reviewIssueCount: result.review.issues.length,
    validation: result.validation.verification,
    validationIssueCount: result.validation.issues.length,
    issueUrl: result.issueUrl,
    issueNumber: result.issueNumber,
    prUrl: result.prUrl,
    deliverableBranch: result.deliverableBranch,
  };

  console.log(JSON.stringify(output, null, 2));
}

main().catch((err: unknown) => {
  if (err instanceof Error) {
    console.error(err.message);
    if (err.stack) console.error(err.stack);
  } else {
    console.error(err);
  }
  process.exit(1);
});
