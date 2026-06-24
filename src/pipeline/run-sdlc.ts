import type { AgentOptions } from "@cursor/sdk";

import {
  claimReadyWorkItem,
  completeWorkItem,
  requeueWorkItem,
} from "../agent-work/queue.js";
import {
  resultText,
  runCloudAgent,
  runLocalAgent,
} from "../agents/runner.js";
import { resolveBuildModel, resolvePlanModel } from "../config/models.js";
import { branchForTask, resolveTargetRepo } from "../config/target-repo.js";
import {
  appendFixesToSummary,
  mergeHandoffsIntoSummary,
  parseReviewResult,
  parseValidationResult,
  parseWorkPlan,
  toHandoffSummary,
} from "../handoff/parse.js";
import { createTrackingIssue, readIssueCreationGuide } from "../github/issue.js";
import {
  createPullRequest,
  formatPrBody,
  resolveDeliverableBranch,
  verifyPullRequestLink,
} from "../github/pull-request.js";
import { loadSdlcSubagents, subagentsForSdk } from "../subagents/load.js";
import {
  buildFixPrompt,
  buildIssueBody,
  buildPlanPrompt,
  buildReviewPrompt,
  buildTaskPrompt,
  buildValidatePrompt,
} from "../prompts/templates.js";
import type {
  HandoffSummary,
  ParallelTask,
  ReviewIssue,
  SdlcOptions,
  SdlcRunResult,
  ValidationIssue,
  WorkItem,
  WorkPlan,
} from "../types.js";

function baseAgentOptions(args: {
  apiKey: string;
  subagents: ReturnType<typeof subagentsForSdk>;
  model: string;
}): Pick<AgentOptions, "apiKey" | "agents" | "model"> {
  return {
    apiKey: args.apiKey,
    ...(args.subagents ? { agents: args.subagents } : {}),
    model: { id: args.model },
  };
}

function topoSortTasks(tasks: ParallelTask[]): ParallelTask[][] {
  const byName = new Map(tasks.map((t) => [t.name, t]));
  const remaining = new Set(tasks.map((t) => t.name));
  const completed = new Set<string>();
  const waves: ParallelTask[][] = [];

  while (remaining.size > 0) {
    const wave: ParallelTask[] = [];
    for (const name of [...remaining]) {
      const task = byName.get(name);
      if (!task) continue;
      const deps = task.dependsOn ?? [];
      if (deps.every((dep) => completed.has(dep))) {
        wave.push(task);
      }
    }

    if (wave.length === 0) {
      throw new Error(
        "Task dependency cycle or missing dependency in plan.tasks"
      );
    }

    waves.push(wave);
    for (const task of wave) {
      remaining.delete(task.name);
      completed.add(task.name);
    }
  }

  return waves;
}

async function runBuildWave(args: {
  options: SdlcOptions;
  config: ReturnType<typeof resolveTargetRepo>;
  subagents: ReturnType<typeof subagentsForSdk>;
  plan: WorkPlan;
  tasks: ParallelTask[];
  handoffByTask: Map<string, HandoffSummary>;
}): Promise<HandoffSummary[]> {
  const buildModel = resolveBuildModel(args.options.buildModel);

  const results = await Promise.all(
    args.tasks.map(async (task) => {
      const branch = branchForTask(args.plan.workItemId, task.name);
      const upstreamHandoffs = (task.dependsOn ?? [])
        .map((dep) => args.handoffByTask.get(dep)?.body)
        .filter((body): body is string => Boolean(body));

      const prompt = buildTaskPrompt({
        plan: args.plan,
        task,
        branch,
        startingRef: args.config.defaultBranch,
        upstreamHandoffs,
      });

      if (args.options.dryRun) {
        console.error(`[sdlc:build] dry-run: would spawn cloud agent for ${task.name}`);
        return toHandoffSummary({
          taskName: task.name,
          body: `## Status\nsuccess\n\n## Branch\n\`${branch}\`\n\n## What I did\n- dry-run placeholder`,
          agentId: "dry-run",
          runId: "dry-run",
        });
      }

      const result = await runCloudAgent({
        phase: "build",
        prompt,
        options: {
          ...baseAgentOptions({
            apiKey: args.options.apiKey,
            subagents: args.subagents,
            model: buildModel,
          }),
          name: `sdlc-build-${task.name}`,
          cloud: {
            repos: [{ url: args.config.repoUrl, startingRef: args.config.defaultBranch }],
            skipReviewerRequest: true,
          },
        },
      });

      const body = resultText(result);
      return toHandoffSummary({
        taskName: task.name,
        body,
        agentId: "cloud",
        runId: result.id,
        runBranches: result.git?.branches,
      });
    })
  );

  return results;
}

async function runFixes(args: {
  phase: "review-fix" | "validate-fix";
  options: SdlcOptions;
  config: ReturnType<typeof resolveTargetRepo>;
  subagents: ReturnType<typeof subagentsForSdk>;
  workSummary: string;
  branch: string | null;
  issues: ReviewIssue[] | ValidationIssue[];
}): Promise<HandoffSummary[]> {
  const handoffs: HandoffSummary[] = [];

  for (const issue of args.issues) {
    const prompt = buildFixPrompt({
      phase: args.phase,
      issue,
      workSummary: args.workSummary,
      branch: args.branch,
    });

    if (args.options.dryRun) {
      console.error(`[sdlc:${args.phase}] dry-run: would fix ${issue.id}`);
      handoffs.push(
        toHandoffSummary({
          taskName: issue.id,
          body: `## Status\nsuccess\n\n## What I did\n- dry-run fix for ${issue.id}`,
          agentId: "dry-run",
          runId: "dry-run",
        })
      );
      continue;
    }

    const result = await runCloudAgent({
      phase: args.phase,
      prompt,
      options: {
        ...baseAgentOptions({
          apiKey: args.options.apiKey,
          subagents: args.subagents,
          model: resolveBuildModel(args.options.buildModel),
        }),
        name: `sdlc-${args.phase}-${issue.id}`,
        cloud: {
          repos: [{ url: args.config.repoUrl, startingRef: args.branch ?? args.config.defaultBranch }],
          skipReviewerRequest: true,
        },
      },
    });

    handoffs.push(
      toHandoffSummary({
        taskName: issue.id,
        body: resultText(result),
        agentId: "cloud",
        runId: result.id,
        runBranches: result.git?.branches,
      })
    );
  }

  return handoffs;
}

export async function runSdlc(options: SdlcOptions): Promise<SdlcRunResult> {
  const config = resolveTargetRepo(options.repoPath);
  const subagentDefs = loadSdlcSubagents(config.rootPath);
  const subagents = subagentsForSdk(subagentDefs, config.rootPath);
  const issueGuide = readIssueCreationGuide(config);

  const workItem = claimReadyWorkItem(config, options.dryRun);
  if (!workItem) {
    throw new Error(
      `No work item found in ${config.agentWork.readyDir}. Drop a markdown file there to queue work.`
    );
  }

  console.error(`[sdlc] picked work item: ${workItem.id} — ${workItem.title}`);

  try {
    return await runClaimedWorkItem({
      options,
      config,
      subagents,
      issueGuide,
      workItem,
    });
  } catch (err) {
    try {
      requeueWorkItem({ config, workItem, dryRun: options.dryRun });
    } catch (requeueErr) {
      console.error(
        `[sdlc:work] failed to restore ${workItem.fileName} to ready: ${
          requeueErr instanceof Error ? requeueErr.message : String(requeueErr)
        }`
      );
    }
    throw err;
  }
}

async function runClaimedWorkItem(args: {
  options: SdlcOptions;
  config: ReturnType<typeof resolveTargetRepo>;
  subagents: ReturnType<typeof subagentsForSdk>;
  issueGuide: string | null;
  workItem: WorkItem;
}): Promise<SdlcRunResult> {
  const { options, config, subagents, issueGuide, workItem } = args;

  // 1. Plan
  let plan: WorkPlan;
  if (options.dryRun) {
    console.error("[sdlc:plan] dry-run: would run local plan agent");
    plan = {
      workItemId: workItem.id,
      title: workItem.title,
      summary: workItem.body.slice(0, 200),
      capLabel: workItem.capLabel,
      prType: workItem.prType,
      acceptance: ["dry-run acceptance"],
      tasks: [
        {
          name: "dry-run-task",
          scopedGoal: "Placeholder task for dry-run",
          acceptance: ["dry-run"],
        },
      ],
    };
  } else {
    const planResult = await runLocalAgent({
      phase: "plan",
      prompt: buildPlanPrompt(workItem),
      options: {
        ...baseAgentOptions({
          apiKey: options.apiKey,
          subagents,
          model: resolvePlanModel(options.planModel),
        }),
        local: {
          cwd: config.rootPath,
          settingSources: ["project", "plugins"],
        },
      },
    });
    const planText = resultText(planResult);
    try {
      plan = parseWorkPlan(planText);
    } catch (firstErr) {
      console.error(
        `[sdlc:plan] invalid JSON plan; retrying once. First response preview:\n${planText.trim().slice(0, 500)}`
      );
      const retryResult = await runLocalAgent({
        phase: "plan",
        prompt: [
          "Your previous response was not valid plan JSON with a non-empty tasks array.",
          "Reply with ONLY one JSON object matching the plan sub-agent schema.",
          "No markdown fences, prose, or questions.",
          "",
          `Work item id: ${workItem.id}`,
          `Title: ${workItem.title}`,
          `Cap label: ${workItem.capLabel}`,
          `PR type: ${workItem.prType}`,
          "",
          "Work item body:",
          workItem.body,
          "",
          "Previous invalid response:",
          planText.trim().slice(0, 1500),
        ].join("\n"),
        options: {
          ...baseAgentOptions({
            apiKey: options.apiKey,
            subagents,
            model: resolvePlanModel(options.planModel),
          }),
          local: {
            cwd: config.rootPath,
            settingSources: ["project", "plugins"],
          },
        },
      });
      plan = parseWorkPlan(resultText(retryResult));
      if (firstErr instanceof Error) {
        console.error(`[sdlc:plan] recovered after retry (${firstErr.message})`);
      }
    }
  }

  // 2. Build (parallel waves respecting dependsOn)
  const handoffByTask = new Map<string, HandoffSummary>();
  const buildHandoffs: HandoffSummary[] = [];
  for (const wave of topoSortTasks(plan.tasks)) {
    const waveHandoffs = await runBuildWave({
      options,
      config,
      subagents,
      plan,
      tasks: wave,
      handoffByTask,
    });
    for (const handoff of waveHandoffs) {
      handoffByTask.set(handoff.taskName, handoff);
      buildHandoffs.push(handoff);
    }
  }

  let workSummary = mergeHandoffsIntoSummary(plan, buildHandoffs);
  const primaryBranch =
    buildHandoffs.find((h) => h.branch)?.branch ?? null;

  // 3. Review
  let review = parseReviewResult("");
  if (options.dryRun) {
    console.error("[sdlc:review] dry-run: would run review agent");
    review = {
      summary: workSummary,
      issues: [],
      handoffBody: "dry-run review",
    };
  } else {
    const reviewResult = await runCloudAgent({
      phase: "review",
      prompt: buildReviewPrompt({ plan, workSummary }),
      options: {
        ...baseAgentOptions({
          apiKey: options.apiKey,
          subagents,
          model: resolveBuildModel(options.buildModel),
        }),
        name: `sdlc-review-${workItem.id}`,
        cloud: {
          repos: [{ url: config.repoUrl, startingRef: primaryBranch ?? config.defaultBranch }],
          skipReviewerRequest: true,
        },
      },
    });
    review = parseReviewResult(resultText(reviewResult));
    workSummary = review.summary;
  }

  // 4. Fix review issues
  const reviewFixHandoffs = await runFixes({
    phase: "review-fix",
    options,
    config,
    subagents,
    workSummary,
    branch: primaryBranch,
    issues: review.issues,
  });
  workSummary = appendFixesToSummary(
    workSummary,
    "Review fixes",
    reviewFixHandoffs
  );

  // 5. Validate
  let validation = parseValidationResult("");
  if (options.dryRun) {
    console.error("[sdlc:validate] dry-run: would run validate agent");
    validation = {
      verification: "not-verified",
      summary: "dry-run validation",
      issues: [],
      handoffBody: "dry-run validate",
    };
  } else {
    const validateResult = await runCloudAgent({
      phase: "validate",
      prompt: buildValidatePrompt({ plan, workSummary }),
      options: {
        ...baseAgentOptions({
          apiKey: options.apiKey,
          subagents,
          model: resolveBuildModel(options.buildModel),
        }),
        name: `sdlc-validate-${workItem.id}`,
        cloud: {
          repos: [{ url: config.repoUrl, startingRef: primaryBranch ?? config.defaultBranch }],
          skipReviewerRequest: true,
        },
      },
    });
    validation = parseValidationResult(resultText(validateResult));
  }

  // 6. Fix validation issues
  const validateFixHandoffs = await runFixes({
    phase: "validate-fix",
    options,
    config,
    subagents,
    workSummary,
    branch: primaryBranch,
    issues: validation.issues,
  });
  workSummary = appendFixesToSummary(
    workSummary,
    "Validation fixes",
    validateFixHandoffs
  );

  const finalSummary = [
    workSummary,
    "",
    "## Final validation",
    validation.summary,
    "",
    `Verification: ${validation.verification}`,
  ].join("\n");

  // 7. GitHub issue
  let issueUrl: string | null = null;
  let issueNumber: string | null = null;
  if (!options.skipIssue) {
    const issueBody = buildIssueBody({
      plan,
      workSummary: finalSummary,
      reviewSummary: review.handoffBody,
      validationSummary: validation.handoffBody,
      issueGuide,
    });
    const createdIssue = createTrackingIssue({
      config,
      plan,
      body: issueBody,
      dryRun: options.dryRun,
    });
    issueUrl = createdIssue?.url ?? null;
    issueNumber = createdIssue?.number ?? null;
  }

  // 8. Pull request tied to the issue
  const allHandoffs = [
    ...buildHandoffs,
    ...reviewFixHandoffs,
    ...validateFixHandoffs,
  ];
  const { branch: deliverableBranch, allBranches } =
    resolveDeliverableBranch(allHandoffs);

  if (allBranches.length > 1) {
    console.error(
      `[sdlc:pr] warning: multiple branches detected (${allBranches.join(", ")}); using deliverable branch "${deliverableBranch}" for PR`
    );
  }

  let prUrl: string | null = null;
  if (!options.skipIssue && !options.skipPr) {
    if (!deliverableBranch) {
      throw new Error(
        "Cannot create PR: no deliverable branch found in build/fix handoffs"
      );
    }
    if (!issueNumber) {
      throw new Error("Cannot create PR: issue number missing after issue creation");
    }

    const prBody = formatPrBody({
      issueNumber,
      summary: plan.summary,
      verification: validation.verification,
    });

    prUrl = createPullRequest({
      config,
      plan,
      issueNumber,
      headBranch: deliverableBranch,
      body: prBody,
      dryRun: options.dryRun,
    });

    if (prUrl && !options.dryRun) {
      verifyPullRequestLink({ config, prUrl, issueNumber });
    }
  } else if (options.skipPr) {
    console.error("[sdlc:pr] skipped (--skip-pr)");
  }

  completeWorkItem({
    config,
    workItem,
    completion: {
      issueUrl,
      issueNumber,
      prUrl,
      deliverableBranch,
      verification: validation.verification,
    },
    dryRun: options.dryRun,
  });

  return {
    workItem,
    plan,
    buildHandoffs,
    review,
    reviewFixHandoffs,
    validation,
    validateFixHandoffs,
    finalSummary,
    issueUrl,
    issueNumber,
    prUrl,
    deliverableBranch,
  };
}
