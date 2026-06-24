import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { basename, join } from "node:path";

import type { CapLabel, TargetRepoConfig, WorkItem, WorkItemStatus } from "../types.js";

const CAP_LABELS: readonly CapLabel[] = [
  "cap: feature",
  "cap: bug",
  "cap: maintenance",
];

interface WorkItemMetadata {
  id: string;
  status: WorkItemStatus;
  title: string;
  capLabel: CapLabel;
  prType: string;
  startedAt?: string;
  completedAt?: string;
  issueUrl?: string;
  issueNumber?: string;
  prUrl?: string;
  deliverableBranch?: string;
  verification?: string;
}

export interface WorkCompletion {
  issueUrl?: string | null;
  issueNumber?: string | null;
  prUrl?: string | null;
  deliverableBranch?: string | null;
  verification?: string;
}

function ensureDir(path: string): void {
  mkdirSync(path, { recursive: true });
}

function slugFromFilename(fileName: string): string {
  return fileName.replace(/\.md$/i, "");
}

function inferTitle(body: string, fallback: string): string {
  const heading = /^#\s+(.+)$/m.exec(body);
  return heading?.[1]?.trim() ?? fallback;
}

function normalizeCapLabel(value: string | undefined): CapLabel {
  if (value && CAP_LABELS.includes(value as CapLabel)) {
    return value as CapLabel;
  }
  return "cap: maintenance";
}

function inferPrType(capLabel: CapLabel): string {
  switch (capLabel) {
    case "cap: feature":
      return "feat";
    case "cap: bug":
      return "fix";
    default:
      return "chore";
  }
}

function parseFrontmatter(raw: string): {
  meta: Partial<WorkItemMetadata>;
  body: string;
} {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/m.exec(raw);
  if (!match) {
    return { meta: {}, body: raw.trim() };
  }

  const meta: Partial<WorkItemMetadata> = {};
  for (const line of match[1].split("\n")) {
    const idx = line.indexOf(":");
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim();
    const value = line.slice(idx + 1).trim();
    switch (key) {
      case "id":
        meta.id = value;
        break;
      case "status":
        meta.status = value as WorkItemStatus;
        break;
      case "title":
        meta.title = value;
        break;
      case "capLabel":
        meta.capLabel = normalizeCapLabel(value);
        break;
      case "prType":
        meta.prType = value;
        break;
      case "startedAt":
        meta.startedAt = value;
        break;
      case "completedAt":
        meta.completedAt = value;
        break;
      case "issueUrl":
        meta.issueUrl = value;
        break;
      case "issueNumber":
        meta.issueNumber = value;
        break;
      case "prUrl":
        meta.prUrl = value;
        break;
      case "deliverableBranch":
        meta.deliverableBranch = value;
        break;
      case "verification":
        meta.verification = value;
        break;
      default:
        break;
    }
  }

  return { meta, body: match[2].trim() };
}

function serializeWorkItem(meta: WorkItemMetadata, body: string): string {
  const lines = ["---"];
  lines.push(`id: ${meta.id}`);
  lines.push(`status: ${meta.status}`);
  lines.push(`title: ${meta.title}`);
  lines.push(`capLabel: ${meta.capLabel}`);
  lines.push(`prType: ${meta.prType}`);
  if (meta.startedAt) lines.push(`startedAt: ${meta.startedAt}`);
  if (meta.completedAt) lines.push(`completedAt: ${meta.completedAt}`);
  if (meta.issueUrl) lines.push(`issueUrl: ${meta.issueUrl}`);
  if (meta.issueNumber) lines.push(`issueNumber: ${meta.issueNumber}`);
  if (meta.prUrl) lines.push(`prUrl: ${meta.prUrl}`);
  if (meta.deliverableBranch) {
    lines.push(`deliverableBranch: ${meta.deliverableBranch}`);
  }
  if (meta.verification) lines.push(`verification: ${meta.verification}`);
  lines.push("---", "", body);
  return `${lines.join("\n")}\n`;
}

function listMarkdownFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
    .map((entry) => join(dir, entry.name))
    .sort();
}

function loadRawWorkFile(filePath: string): {
  fileName: string;
  body: string;
  meta: Partial<WorkItemMetadata>;
} {
  const raw = readFileSync(filePath, "utf8");
  const { meta, body } = parseFrontmatter(raw);
  return { fileName: basename(filePath), body, meta };
}

function buildWorkItem(args: {
  filePath: string;
  fileName: string;
  body: string;
  meta: Partial<WorkItemMetadata>;
  status: WorkItemStatus;
}): WorkItem {
  const id = args.meta.id ?? slugFromFilename(args.fileName);
  const capLabel = normalizeCapLabel(args.meta.capLabel);
  const title = args.meta.title ?? inferTitle(args.body, id);

  return {
    id,
    fileName: args.fileName,
    filePath: args.filePath,
    status: args.status,
    title,
    capLabel,
    prType: args.meta.prType ?? inferPrType(capLabel),
    body: args.body,
    startedAt: args.meta.startedAt,
  };
}

export function findNextReadyWorkItem(config: TargetRepoConfig): WorkItem | null {
  const files = listMarkdownFiles(config.agentWork.readyDir);
  const filePath = files[0];
  if (!filePath) return null;

  const raw = loadRawWorkFile(filePath);
  return buildWorkItem({
    ...raw,
    filePath,
    status: "ready",
  });
}

export function claimReadyWorkItem(
  config: TargetRepoConfig,
  dryRun?: boolean
): WorkItem | null {
  const readyItem = findNextReadyWorkItem(config);
  if (!readyItem) return null;

  const startedAt = new Date().toISOString();
  const metadata: WorkItemMetadata = {
    id: readyItem.id,
    status: "working",
    title: readyItem.title,
    capLabel: readyItem.capLabel,
    prType: readyItem.prType,
    startedAt,
  };

  const workingPath = join(config.agentWork.workingDir, readyItem.fileName);

  if (dryRun) {
    console.error(
      `[sdlc:work] dry-run: would move ${readyItem.fileName} ready → working with metadata`
    );
    return buildWorkItem({
      fileName: readyItem.fileName,
      filePath: workingPath,
      body: readyItem.body,
      meta: metadata,
      status: "working",
    });
  }

  ensureDir(config.agentWork.workingDir);
  writeFileSync(
    workingPath,
    serializeWorkItem(metadata, readyItem.body),
    "utf8"
  );
  unlinkSync(readyItem.filePath);

  return buildWorkItem({
    fileName: readyItem.fileName,
    filePath: workingPath,
    body: readyItem.body,
    meta: metadata,
    status: "working",
  });
}

export function completeWorkItem(args: {
  config: TargetRepoConfig;
  workItem: WorkItem;
  completion: WorkCompletion;
  dryRun?: boolean;
}): void {
  const completedAt = new Date().toISOString();
  const metadata: WorkItemMetadata = {
    id: args.workItem.id,
    status: "complete",
    title: args.workItem.title,
    capLabel: args.workItem.capLabel,
    prType: args.workItem.prType,
    startedAt: args.workItem.startedAt,
    completedAt,
    issueUrl: args.completion.issueUrl ?? undefined,
    issueNumber: args.completion.issueNumber ?? undefined,
    prUrl: args.completion.prUrl ?? undefined,
    deliverableBranch: args.completion.deliverableBranch ?? undefined,
    verification: args.completion.verification,
  };

  const completePath = join(
    args.config.agentWork.completeDir,
    args.workItem.fileName
  );

  if (args.dryRun) {
    console.error(
      `[sdlc:work] dry-run: would move ${args.workItem.fileName} working → complete`
    );
    return;
  }

  ensureDir(args.config.agentWork.completeDir);
  writeFileSync(
    completePath,
    serializeWorkItem(metadata, args.workItem.body),
    "utf8"
  );
  if (existsSync(args.workItem.filePath)) {
    unlinkSync(args.workItem.filePath);
  }
}

export function requeueWorkItem(args: {
  config: TargetRepoConfig;
  workItem: WorkItem;
  dryRun?: boolean;
}): void {
  const readyPath = join(
    args.config.agentWork.readyDir,
    args.workItem.fileName
  );
  const completePath = join(
    args.config.agentWork.completeDir,
    args.workItem.fileName
  );

  if (args.dryRun) {
    console.error(
      `[sdlc:work] dry-run: would move ${args.workItem.fileName} working → ready`
    );
    return;
  }

  const raw = existsSync(args.workItem.filePath)
    ? loadRawWorkFile(args.workItem.filePath)
    : {
        body: args.workItem.body,
        meta: {
          id: args.workItem.id,
          title: args.workItem.title,
          capLabel: args.workItem.capLabel,
          prType: args.workItem.prType,
        },
      };
  const capLabel = normalizeCapLabel(raw.meta.capLabel);
  const metadata: WorkItemMetadata = {
    id: raw.meta.id ?? args.workItem.id,
    status: "ready",
    title: raw.meta.title ?? args.workItem.title,
    capLabel,
    prType: raw.meta.prType ?? args.workItem.prType,
  };

  ensureDir(args.config.agentWork.readyDir);
  writeFileSync(readyPath, serializeWorkItem(metadata, raw.body), "utf8");
  if (existsSync(args.workItem.filePath)) {
    unlinkSync(args.workItem.filePath);
  }
  if (existsSync(completePath)) {
    const completeRaw = loadRawWorkFile(completePath);
    if ((completeRaw.meta.id ?? args.workItem.id) === metadata.id) {
      unlinkSync(completePath);
    }
  }
}

export function listWorkItems(config: TargetRepoConfig): WorkItem[] {
  const dirs: Array<{ dir: string; status: WorkItemStatus }> = [
    { dir: config.agentWork.readyDir, status: "ready" },
    { dir: config.agentWork.workingDir, status: "working" },
    { dir: config.agentWork.completeDir, status: "complete" },
  ];

  const items: WorkItem[] = [];
  for (const { dir, status } of dirs) {
    for (const filePath of listMarkdownFiles(dir)) {
      const raw = loadRawWorkFile(filePath);
      items.push(
        buildWorkItem({
          ...raw,
          filePath,
          status: raw.meta.status ?? status,
        })
      );
    }
  }

  return items;
}
