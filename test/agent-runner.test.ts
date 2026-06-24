import test from "node:test";
import assert from "node:assert/strict";

import type { Run, RunResult } from "@cursor/sdk";

import { collectRunText } from "../src/agents/runner.js";

test("collectRunText waits for the run result without consuming the stream", async () => {
  let streamConsumed = false;
  const expected: RunResult = {
    id: "run-test",
    status: "finished",
    result: "done",
  };

  const run: Run = {
    id: expected.id,
    agentId: "agent-test",
    status: "running",
    supports: () => true,
    unsupportedReason: () => undefined,
    async *stream() {
      streamConsumed = true;
      throw new Error("stream should not be consumed");
    },
    conversation: async () => [],
    wait: async () => expected,
    cancel: async () => {},
    onDidChangeStatus: () => () => {},
  };

  const result = await collectRunText(run);

  assert.equal(streamConsumed, false);
  assert.equal(result, expected);
});
