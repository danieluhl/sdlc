import type { AgentDefinition } from "@cursor/sdk";

export type SdlcPhase =
  | "plan"
  | "build"
  | "review"
  | "review-fix"
  | "validate"
  | "validate-fix"
  | "issue"
  | "pr";

export type WorkItemStatus = "ready" | "working" | "complete" | "blocked";

export interface WorkItem {
  id: string;
  fileName: string;
  filePath: string;
  status: WorkItemStatus;
  title: string;
  capLabel: CapLabel;
  prType: string;
  body: string;
  startedAt?: string;
}

export interface AgentWorkDirs {
  root: string;
  readyDir: string;
  workingDir: string;
  completeDir: string;
}

export type CapLabel = "cap: feature" | "cap: bug" | "cap: maintenance";

export interface ParallelTask {
  name: string;
  scopedGoal: string;
  acceptance: string[];
  pathsAllowed?: string[];
  pathsForbidden?: string[];
  dependsOn?: string[];
}

export interface WorkPlan {
  workItemId: string;
  title: string;
  summary: string;
  capLabel: CapLabel;
  prType: string;
  tasks: ParallelTask[];
  acceptance: string[];
}

export interface HandoffSummary {
  taskName: string;
  status: "success" | "partial" | "blocked" | "error";
  branch: string | null;
  body: string;
  agentId: string;
  runId: string;
}

export interface ReviewIssue {
  id: string;
  severity: "critical" | "important" | "minor";
  location: string;
  finding: string;
  fixHint?: string;
}

export interface ReviewResult {
  summary: string;
  issues: ReviewIssue[];
  handoffBody: string;
}

export interface ValidationIssue {
  id: string;
  criterion: string;
  finding: string;
  severity: "critical" | "important" | "minor";
}

export interface ValidationResult {
  verification:
    | "live-ui-verified"
    | "unit-test-verified"
    | "type-check-only"
    | "verifier-blocked"
    | "verifier-failed"
    | "not-verified";
  summary: string;
  issues: ValidationIssue[];
  handoffBody: string;
}

export interface SdlcSubagents {
  plan: AgentDefinition;
  build: AgentDefinition;
  review: AgentDefinition;
  validate: AgentDefinition;
  fix: AgentDefinition;
}

export interface TargetRepoConfig {
  rootPath: string;
  repoUrl: string;
  defaultBranch: string;
  agentWork: AgentWorkDirs;
  issueCreationGuidePath: string | null;
}

export interface SdlcRunResult {
  workItem: WorkItem;
  plan: WorkPlan;
  buildHandoffs: HandoffSummary[];
  review: ReviewResult;
  reviewFixHandoffs: HandoffSummary[];
  validation: ValidationResult;
  validateFixHandoffs: HandoffSummary[];
  finalSummary: string;
  issueUrl: string | null;
  issueNumber: string | null;
  prUrl: string | null;
  deliverableBranch: string | null;
}

export interface SdlcOptions {
  repoPath: string;
  apiKey: string;
  dryRun?: boolean;
  /** @default claude-opus-4-8 */
  planModel?: string;
  /** @default composer-2.5 */
  buildModel?: string;
  skipIssue?: boolean;
  skipPr?: boolean;
}
