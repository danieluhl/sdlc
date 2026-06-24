import type {
  HandoffSummary,
  ReviewIssue,
  ReviewResult,
  ValidationIssue,
  ValidationResult,
  WorkPlan,
} from "../types.js";

export function parseHandoffBranch(handoff: string): string | null {
  const match = /^##\s+Branch\s*\r?\n([^\r\n]*)/m.exec(handoff);
  if (!match) return null;
  const raw = match[1].trim();
  if (raw.length === 0) return null;
  const unwrapped = raw.replace(/^`([^`]+)`$/, "$1").trim();
  if (/^\(no branch\)$/i.test(unwrapped)) return null;
  return unwrapped;
}

export function parseHandoffStatus(
  handoff: string
): HandoffSummary["status"] {
  const match = /^##\s+Status\s*\r?\n([^\r\n]*)/m.exec(handoff);
  const raw = match?.[1]?.trim().toLowerCase() ?? "error";
  if (raw === "success" || raw === "partial" || raw === "blocked") {
    return raw;
  }
  return "error";
}

export function extractJsonBlock<T>(text: string, requiredKey?: string): T | null {
  const candidates: string[] = [];

  for (const pattern of [
    /```json\s*\r?\n([\s\S]*?)\r?\n```/m,
    /```\s*\r?\n([\s\S]*?)\r?\n```/m,
  ]) {
    const match = pattern.exec(text);
    if (match?.[1]?.trim()) {
      candidates.push(match[1].trim());
    }
  }

  const embedded = extractBalancedJsonObject(text, requiredKey);
  if (embedded) candidates.push(embedded);

  candidates.push(text.trim());

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate) as T;
      if (requiredKey === "tasks") {
        const tasks = (parsed as { tasks?: unknown }).tasks;
        if (!Array.isArray(tasks) || tasks.length === 0) continue;
      }
      return parsed;
    } catch {
      // try next candidate
    }
  }

  return null;
}

function extractBalancedJsonObject(text: string, requiredKey?: string): string | null {
  const keys = requiredKey ? [requiredKey] : ["tasks", "issues"];
  for (const key of keys) {
    let searchFrom = 0;
    while (searchFrom < text.length) {
      const keyIdx = text.indexOf(`"${key}"`, searchFrom);
      if (keyIdx === -1) break;
      const start = text.lastIndexOf("{", keyIdx);
      if (start === -1) break;
      const slice = sliceBalancedBraces(text, start);
      if (slice) return slice;
      searchFrom = keyIdx + 1;
    }
  }
  return null;
}

function sliceBalancedBraces(text: string, start: number): string | null {
  if (text[start] !== "{") return null;
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === "{") depth += 1;
    if (ch === "}") {
      depth -= 1;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }

  return null;
}

export function toHandoffSummary(args: {
  taskName: string;
  body: string;
  agentId: string;
  runId: string;
  runBranches?: ReadonlyArray<{ branch?: string | null }>;
}): HandoffSummary {
  const fromBody = parseHandoffBranch(args.body);
  let branch = fromBody;
  if (!branch) {
    for (const b of args.runBranches ?? []) {
      const trimmed = b.branch?.trim();
      if (trimmed) {
        branch = trimmed;
        break;
      }
    }
  }

  return {
    taskName: args.taskName,
    status: parseHandoffStatus(args.body),
    branch: branch ?? null,
    body: args.body,
    agentId: args.agentId,
    runId: args.runId,
  };
}

export function parseWorkPlan(raw: string): WorkPlan {
  const parsed = extractJsonBlock<WorkPlan>(raw, "tasks");
  if (!parsed?.tasks?.length) {
    const preview = raw.trim().slice(0, 500);
    throw new Error(
      `Plan agent did not return valid JSON with a non-empty tasks array. Response preview:\n${preview}`
    );
  }

  return {
    ...parsed,
    acceptance: parsed.acceptance ?? [],
    tasks: parsed.tasks.map((task) => ({
      ...task,
      acceptance: task.acceptance ?? [],
    })),
  };
}

export function parseReviewResult(body: string): ReviewResult {
  const issuesPayload = extractJsonBlock<{ issues: ReviewIssue[] }>(body);
  const issues = issuesPayload?.issues ?? [];
  const summaryMatch = /### Work summary \(updated\)\s*\r?\n([\s\S]*?)(?:\r?\n###|\r?\n##|$)/m.exec(
    body
  );
  const summary = summaryMatch?.[1]?.trim() ?? body.trim();

  return {
    summary,
    issues,
    handoffBody: body,
  };
}

export function parseValidationResult(body: string): ValidationResult {
  const issuesPayload = extractJsonBlock<{ issues: ValidationIssue[] }>(body);
  const issues = issuesPayload?.issues ?? [];
  const verificationMatch = /### Verification\s*\r?\n([^\r\n]+)/m.exec(body);
  const verificationRaw = verificationMatch?.[1]?.trim() ?? "not-verified";
  const verificationValues = [
    "live-ui-verified",
    "unit-test-verified",
    "type-check-only",
    "verifier-blocked",
    "verifier-failed",
    "not-verified",
  ] as const;
  const verification = verificationValues.includes(
    verificationRaw as (typeof verificationValues)[number]
  )
    ? (verificationRaw as ValidationResult["verification"])
    : "not-verified";

  const summaryMatch = /### Validation summary\s*\r?\n([\s\S]*?)(?:\r?\n###|\r?\n##|$)/m.exec(
    body
  );
  const summary = summaryMatch?.[1]?.trim() ?? body.trim();

  return {
    verification,
    summary,
    issues,
    handoffBody: body,
  };
}

export function mergeHandoffsIntoSummary(
  plan: WorkPlan,
  handoffs: HandoffSummary[]
): string {
  const lines = [
    `# ${plan.title}`,
    "",
    plan.summary,
    "",
    "## Build tasks",
  ];

  for (const handoff of handoffs) {
    lines.push(
      "",
      `### ${handoff.taskName}`,
      `- Status: ${handoff.status}`,
      `- Branch: ${handoff.branch ?? "(none)"}`,
      "",
      handoff.body
    );
  }

  return lines.join("\n");
}

export function appendFixesToSummary(
  summary: string,
  label: string,
  handoffs: HandoffSummary[]
): string {
  if (handoffs.length === 0) return summary;
  const lines = [summary, "", `## ${label}`];
  for (const handoff of handoffs) {
    lines.push("", handoff.body);
  }
  return lines.join("\n");
}
