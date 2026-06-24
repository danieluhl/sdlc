import test from "node:test";
import assert from "node:assert/strict";

import { extractJsonBlock, parseWorkPlan } from "../src/handoff/parse.js";

const samplePlan = {
  workItemId: "readme-updates",
  title: "readme-updates",
  summary: "Add Claude design credit to README",
  capLabel: "cap: maintenance",
  prType: "chore",
  acceptance: ["README mentions Claude design"],
  tasks: [
    {
      name: "credit-claude-design",
      scopedGoal: "Update README",
      acceptance: ["README credits Claude design"],
      pathsAllowed: ["README.md"],
    },
  ],
};

test("parseWorkPlan accepts raw JSON", () => {
  const plan = parseWorkPlan(JSON.stringify(samplePlan));
  assert.equal(plan.tasks[0]?.name, "credit-claude-design");
});

test("parseWorkPlan accepts JSON inside a markdown fence", () => {
  const plan = parseWorkPlan(
    `Here is the plan:\n\`\`\`json\n${JSON.stringify(samplePlan, null, 2)}\n\`\`\``
  );
  assert.equal(plan.workItemId, "readme-updates");
});

test("parseWorkPlan accepts JSON embedded in prose", () => {
  const plan = parseWorkPlan(
    `I inspected the repo.\n\n${JSON.stringify(samplePlan)}\n\nDone.`
  );
  assert.equal(plan.tasks.length, 1);
});

test("extractJsonBlock finds review issues in prose", () => {
  const payload = extractJsonBlock<{ issues: Array<{ id: string }> }>(
    `Summary\n{"issues":[{"id":"r1"}]}`,
    "issues"
  );
  assert.equal(payload?.issues[0]?.id, "r1");
});
