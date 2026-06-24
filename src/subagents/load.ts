import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import type { AgentDefinition } from "@cursor/sdk";

import type { SdlcSubagents } from "../types.js";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const DEFAULTS_DIR = join(SCRIPT_DIR, "defaults");

const SUBAGENT_NAMES = ["plan", "build", "review", "validate", "fix"] as const;
type SubagentName = (typeof SUBAGENT_NAMES)[number];

/** Repo filenames checked for each SDLC sub-agent (first match wins). */
const REPO_AGENT_FILENAMES: Record<SubagentName, readonly string[]> = {
  plan: ["plan", "planner"],
  build: ["build"],
  review: ["review", "reviewer"],
  validate: ["validate", "verify"],
  fix: ["fix"],
};

interface AgentMarkdownFrontmatter {
  name?: string;
  description?: string;
  model?: string;
}

function parseAgentMarkdown(raw: string): {
  meta: AgentMarkdownFrontmatter;
  prompt: string;
} {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/m.exec(raw);
  if (!match) {
    return { meta: {}, prompt: raw.trim() };
  }

  const meta: AgentMarkdownFrontmatter = {};
  for (const line of match[1].split("\n")) {
    const idx = line.indexOf(":");
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim();
    const value = line.slice(idx + 1).trim();
    if (key === "name") meta.name = value;
    if (key === "description") meta.description = value;
    if (key === "model") meta.model = value;
  }

  return { meta, prompt: match[2].trim() };
}

function resolveAgentModel(model: string): AgentDefinition["model"] {
  if (model === "inherit") return "inherit";
  return { id: model };
}

function readAgentFile(path: string): AgentDefinition | null {
  try {
    const raw = readFileSync(path, "utf8");
    const { meta, prompt } = parseAgentMarkdown(raw);
    if (!prompt) return null;

    const name = meta.name ?? path.split("/").pop()?.replace(/\.md$/, "") ?? "agent";
    return {
      description:
        meta.description ??
        `${name} sub-agent for SDLC workflow tasks in the target repository.`,
      prompt,
      ...(meta.model ? { model: resolveAgentModel(meta.model) } : {}),
    };
  } catch {
    return null;
  }
}

export function hasRepoAgentFile(repoRoot: string, name: SubagentName): boolean {
  const agentsDir = join(repoRoot, ".cursor/agents");
  return REPO_AGENT_FILENAMES[name].some((stem) =>
    existsSync(join(agentsDir, `${stem}.md`))
  );
}

function loadFromRepo(repoRoot: string, name: SubagentName): AgentDefinition | null {
  for (const stem of REPO_AGENT_FILENAMES[name]) {
    const repoPath = join(repoRoot, ".cursor/agents", `${stem}.md`);
    const loaded = readAgentFile(repoPath);
    if (loaded) return loaded;
  }
  return null;
}

function loadDefault(name: SubagentName): AgentDefinition {
  const defaultPath = join(DEFAULTS_DIR, `${name}.md`);
  const loaded = readAgentFile(defaultPath);
  if (!loaded) {
    throw new Error(`Missing default sub-agent definition: ${defaultPath}`);
  }
  return loaded;
}

export function loadSdlcSubagents(repoRoot: string): SdlcSubagents {
  const result = {} as SdlcSubagents;

  for (const name of SUBAGENT_NAMES) {
    result[name] = loadFromRepo(repoRoot, name) ?? loadDefault(name);
  }

  return result;
}

/**
 * SDK custom subagents for phases that lack a repo `.cursor/agents/*.md` file.
 * Repo-defined agents are loaded via `settingSources: ["project"]` (local) or
 * the cloned repo (cloud); passing them again here duplicates `build` and can
 * crash the runtime with `Cannot read properties of undefined (reading 'map')`.
 */
export function subagentsForSdk(
  subagents: SdlcSubagents,
  repoRoot: string
): Record<string, AgentDefinition> | undefined {
  const result: Record<string, AgentDefinition> = {};

  for (const name of SUBAGENT_NAMES) {
    if (!hasRepoAgentFile(repoRoot, name)) {
      result[name] = subagents[name];
    }
  }

  return Object.keys(result).length > 0 ? result : undefined;
}
