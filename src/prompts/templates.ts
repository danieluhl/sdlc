import type { ParallelTask, ReviewIssue, ValidationIssue, WorkItem, WorkPlan } from "../types.js";

export function buildPlanPrompt(workItem: WorkItem): string {
  return [
    "You are orchestrating the SDLC plan phase.",
    "Act as the `plan` sub-agent (not `planner`) and produce an executable task plan.",
    "",
    `Work item id: ${workItem.id}`,
    `Title: ${workItem.title}`,
    `Cap label: ${workItem.capLabel}`,
    `PR type: ${workItem.prType}`,
    "",
    "Work item body:",
    workItem.body,
    "",
    "Inspect the repository for context if needed, then respond.",
    "",
    "CRITICAL output rules:",
    "- Your entire final message must be ONE JSON object matching the plan sub-agent schema.",
    "- No markdown fences, no headings, no prose, and no questions to the user.",
    "- Always include a non-empty `tasks` array, even for trivial one-file doc changes.",
    `- Set workItemId to "${workItem.id}", capLabel to "${workItem.capLabel}", prType to "${workItem.prType}".`,
  ].join("\n");
}

export function buildTaskPrompt(args: {
  plan: WorkPlan;
  task: ParallelTask;
  branch: string;
  startingRef: string;
  upstreamHandoffs: string[];
}): string {
  const upstream =
    args.upstreamHandoffs.length > 0
      ? [
          "",
          "Upstream handoffs (read-only context):",
          ...args.upstreamHandoffs.map((h, i) => `--- upstream ${i + 1} ---\n${h}`),
        ].join("\n")
      : "";

  return [
    "You are orchestrating the SDLC build phase.",
    "Spawn or act as the `build` sub-agent to implement exactly this task.",
    "",
    `Plan title: ${args.plan.title}`,
    `Plan summary: ${args.plan.summary}`,
    "",
    `Task name: ${args.task.name}`,
    `Scoped goal: ${args.task.scopedGoal}`,
    "",
    "Acceptance criteria:",
    ...(args.task.acceptance ?? []).map((c) => `- ${c}`),
    "",
    args.task.pathsAllowed?.length
      ? `Paths allowed:\n${args.task.pathsAllowed.map((p) => `- ${p}`).join("\n")}`
      : "Paths allowed: (use judgment; prefer minimal scope)",
    "",
    args.task.pathsForbidden?.length
      ? `Paths forbidden:\n${args.task.pathsForbidden.map((p) => `- ${p}`).join("\n")}`
      : "",
    "",
    `Branch discipline: start from \`${args.startingRef}\`, push \`${args.branch}\`, report it in your handoff.`,
    upstream,
    "",
    "End with the structured handoff format from the build sub-agent prompt.",
  ]
    .filter(Boolean)
    .join("\n");
}

export function buildReviewPrompt(args: {
  plan: WorkPlan;
  workSummary: string;
}): string {
  return [
    "You are orchestrating the SDLC review phase.",
    "Spawn or act as the `review` sub-agent.",
    "Use `/review-bugbot` to review the implementation.",
    "",
    "Original plan:",
    JSON.stringify(args.plan, null, 2),
    "",
    "Work summary to review:",
    args.workSummary,
    "",
    "Return the review sub-agent output format with updated work summary and JSON issues.",
  ].join("\n");
}

export function buildFixPrompt(args: {
  phase: "review-fix" | "validate-fix";
  issue: ReviewIssue | ValidationIssue;
  workSummary: string;
  branch: string | null;
}): string {
  const issueJson = JSON.stringify(args.issue, null, 2);
  return [
    `You are orchestrating the SDLC ${args.phase} phase.`,
    "Spawn or act as the `fix` sub-agent.",
    "",
    "Assigned issue:",
    issueJson,
    "",
    args.branch ? `Work on branch: ${args.branch}` : "",
    "",
    "Current work summary:",
    args.workSummary,
    "",
    "Fix the assigned issue only, then return the fix sub-agent handoff and note the update in the work summary section.",
  ]
    .filter(Boolean)
    .join("\n");
}

export function buildValidatePrompt(args: {
  plan: WorkPlan;
  workSummary: string;
}): string {
  return [
    "You are orchestrating the SDLC validate phase.",
    "Spawn or act as the `validate` sub-agent.",
    "Validate against the original plan using browser UI when applicable.",
    "",
    "Original plan:",
    JSON.stringify(args.plan, null, 2),
    "",
    "Work summary:",
    args.workSummary,
    "",
    "Return the validate sub-agent output format with verification and JSON issues.",
  ].join("\n");
}

export function buildIssueBody(args: {
  plan: WorkPlan;
  workSummary: string;
  reviewSummary: string;
  validationSummary: string;
  issueGuide: string | null;
}): string {
  const sections = [
    "## Summary",
    args.plan.summary,
    "",
    "## Work completed",
    args.workSummary,
    "",
    "## Review",
    args.reviewSummary,
    "",
    "## Validation",
    args.validationSummary,
  ];

  if (args.issueGuide) {
    sections.push("", "## Issue creation compliance", args.issueGuide);
  }

  return sections.join("\n");
}
