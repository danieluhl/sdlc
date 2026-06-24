import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import assert from "node:assert/strict";

import {
  claimReadyWorkItem,
  listWorkItems,
  requeueWorkItem,
} from "../src/agent-work/queue.js";
import type { TargetRepoConfig } from "../src/types.js";

function createConfig(rootPath: string): TargetRepoConfig {
  const agentWorkRoot = join(rootPath, "agent-work");
  return {
    rootPath,
    repoUrl: "https://github.com/example/repo",
    defaultBranch: "main",
    agentWork: {
      root: agentWorkRoot,
      readyDir: join(agentWorkRoot, "ready"),
      workingDir: join(agentWorkRoot, "working"),
      completeDir: join(agentWorkRoot, "complete"),
    },
    issueCreationGuidePath: null,
  };
}

test("requeueWorkItem moves a claimed item back to ready", () => {
  const rootPath = mkdtempSync(join(tmpdir(), "sdlc-queue-"));
  try {
    const config = createConfig(rootPath);
    mkdirSync(config.agentWork.readyDir, { recursive: true });
    const readyPath = join(config.agentWork.readyDir, "readme-updates.md");
    writeFileSync(
      readyPath,
      [
        "---",
        "id: readme-updates",
        "status: ready",
        "title: README updates",
        "capLabel: cap: maintenance",
        "prType: chore",
        "---",
        "",
        "# README updates",
        "",
        "Refresh the project README.",
        "",
      ].join("\n"),
      "utf8"
    );

    const claimed = claimReadyWorkItem(config);
    assert.ok(claimed);
    assert.equal(existsSync(readyPath), false);
    assert.equal(existsSync(claimed.filePath), true);
    mkdirSync(config.agentWork.completeDir, { recursive: true });
    const completePath = join(config.agentWork.completeDir, "readme-updates.md");
    writeFileSync(
      completePath,
      [
        "---",
        "id: readme-updates",
        "status: complete",
        "title: README updates",
        "capLabel: cap: maintenance",
        "prType: chore",
        "---",
        "",
        "# README updates",
        "",
        "Refresh the project README.",
        "",
      ].join("\n"),
      "utf8"
    );

    requeueWorkItem({ config, workItem: claimed });

    assert.equal(existsSync(readyPath), true);
    assert.equal(existsSync(claimed.filePath), false);
    assert.equal(existsSync(completePath), false);
    const readyFile = readFileSync(readyPath, "utf8");
    assert.match(readyFile, /^status: ready$/m);
    assert.doesNotMatch(readyFile, /^startedAt:/m);

    const items = listWorkItems(config);
    assert.equal(items.length, 1);
    assert.equal(items[0].status, "ready");
    assert.equal(items[0].filePath, readyPath);
  } finally {
    rmSync(rootPath, { recursive: true, force: true });
  }
});
