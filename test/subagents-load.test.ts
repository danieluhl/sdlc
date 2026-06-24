import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import assert from "node:assert/strict";

import {
  hasRepoAgentFile,
  loadSdlcSubagents,
  subagentsForSdk,
} from "../src/subagents/load.js";

test("subagentsForSdk omits repo-defined agents to avoid duplicate registration", () => {
  const root = mkdtempSync(join(tmpdir(), "sdlc-subagents-"));
  const agentsDir = join(root, ".cursor/agents");
  mkdirSync(agentsDir, { recursive: true });
  writeFileSync(
    join(agentsDir, "build.md"),
    `---
name: build
description: repo build
model: composer-2.5
---

Build prompt.
`,
    "utf8"
  );
  writeFileSync(
    join(agentsDir, "planner.md"),
    `---
name: planner
description: repo planner
model: claude-opus-4-8
---

Plan prompt.
`,
    "utf8"
  );

  try {
    assert.equal(hasRepoAgentFile(root, "build"), true);
    assert.equal(hasRepoAgentFile(root, "plan"), true);
    assert.equal(hasRepoAgentFile(root, "review"), false);

    const defs = loadSdlcSubagents(root);
    assert.match(defs.build.prompt, /Build prompt/);
    assert.match(defs.plan.prompt, /Plan prompt/);

    const sdkAgents = subagentsForSdk(defs, root);
    assert.ok(sdkAgents);
    assert.equal("build" in sdkAgents, false);
    assert.equal("plan" in sdkAgents, false);
    assert.equal("review" in sdkAgents, true);
    assert.equal("validate" in sdkAgents, true);
    assert.equal("fix" in sdkAgents, true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
