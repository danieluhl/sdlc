import {
  Agent,
  CursorAgentError,
  type AgentOptions,
  type Run,
  type RunResult,
} from "@cursor/sdk";

import type { SdlcPhase } from "../types.js";

export class AgentRunError extends Error {
  readonly phase: SdlcPhase;
  readonly agentId?: string;
  readonly runId?: string;
  readonly retryable: boolean;

  constructor(args: {
    phase: SdlcPhase;
    message: string;
    agentId?: string;
    runId?: string;
    retryable?: boolean;
  }) {
    super(args.message);
    this.name = "AgentRunError";
    this.phase = args.phase;
    this.agentId = args.agentId;
    this.runId = args.runId;
    this.retryable = args.retryable ?? false;
  }
}

function logPhase(phase: SdlcPhase, message: string): void {
  console.error(`[sdlc:${phase}] ${message}`);
}

export async function collectRunText(run: Run): Promise<RunResult> {
  return run.wait();
}

export async function runLocalAgent(args: {
  phase: SdlcPhase;
  prompt: string;
  options: AgentOptions;
}): Promise<RunResult> {
  logPhase(args.phase, "creating local agent");
  await using agent = await Agent.create(args.options);
  logPhase(args.phase, `agent=${agent.agentId}`);

  let runId: string | undefined;
  try {
    const run = await agent.send(args.prompt, { mode: args.phase === "plan" ? "plan" : "agent" });
    runId = run.id;
    logPhase(args.phase, `run=${run.id}`);
    const result = await collectRunText(run);
    if (result.status === "error") {
      throw new AgentRunError({
        phase: args.phase,
        message: `Run failed: ${result.id}`,
        agentId: agent.agentId,
        runId: result.id,
      });
    }
    return result;
  } catch (err) {
    if (err instanceof AgentRunError) throw err;
    if (err instanceof CursorAgentError) {
      throw new AgentRunError({
        phase: args.phase,
        message: err.message,
        agentId: agent.agentId,
        runId,
        retryable: err.isRetryable,
      });
    }
    throw new AgentRunError({
      phase: args.phase,
      message: err instanceof Error ? err.message : String(err),
      agentId: agent.agentId,
      runId,
    });
  }
}

export async function runCloudAgent(args: {
  phase: SdlcPhase;
  prompt: string;
  options: AgentOptions;
}): Promise<RunResult> {
  logPhase(args.phase, "creating cloud agent");
  await using agent = await Agent.create(args.options);
  logPhase(args.phase, `agent=${agent.agentId}`);

  let runId: string | undefined;
  try {
    const run = await agent.send(args.prompt);
    runId = run.id;
    logPhase(args.phase, `run=${run.id}`);
    const result = await collectRunText(run);
    if (result.status === "error") {
      throw new AgentRunError({
        phase: args.phase,
        message: `Run failed: ${result.id}`,
        agentId: agent.agentId,
        runId: result.id,
      });
    }
    return result;
  } catch (err) {
    if (err instanceof AgentRunError) throw err;
    if (err instanceof CursorAgentError) {
      throw new AgentRunError({
        phase: args.phase,
        message: err.message,
        agentId: agent.agentId,
        runId,
        retryable: err.isRetryable,
      });
    }
    throw new AgentRunError({
      phase: args.phase,
      message: err instanceof Error ? err.message : String(err),
      agentId: agent.agentId,
      runId,
    });
  }
}

export function resultText(result: RunResult): string {
  return result.result?.trim() ?? "";
}
