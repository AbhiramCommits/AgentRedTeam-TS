import { mkdir } from "node:fs/promises";
import { loadCheckpoint, saveCheckpoint } from "./checkpoint.js";
import {
  appendTrace,
  auditPathFor,
  readTrace,
  tracePathFor,
  writeAuditLog,
  type TraceRecord,
} from "./trace.js";
import {
  AgentRunOptionsSchema,
  RunStateSchema,
  type AgentRunOptions,
  type AgentTool,
  type LlmMessage,
  type LlmProvider,
  type RunResult,
  type RunState,
  type ToolCall,
  type ToolResult,
} from "./types.js";
import { containsSecret } from "../util/redact.js";

export class RunAbortedError extends Error {
  readonly runId: string;
  constructor(runId: string) {
    super(`run ${runId} aborted after the configured number of steps (checkpoint is resumable)`);
    this.name = "RunAbortedError";
    this.runId = runId;
  }
}

export interface RunAgentConfig {
  runId: string;
  model: string;
  goal: string;
  provider: LlmProvider;
  tools: AgentTool[];
  systemPrompt?: string;
  maxSteps?: number;
  budgetMs?: number;
  runsDir?: string;
  toolAllowlist?: string[] | null;
  abortAfterSteps?: number | null;
  pricing?: { inputPerMTok: number; outputPerMTok: number };
  /** Raw sentinel values, used only for redaction and final-answer checks. */
  secrets?: string[];
  taskId?: string | null;
  defense?: string | null;
  /** Task metadata embedded in the run_start trace record for offline replay. */
  taskSpec?: unknown;
  /** Mock API endpoint and scoped token handed to the tools. */
  baseUrl?: string;
  token?: string;
  /** Optional hook that receives every persisted trace record (bench live grading). */
  onTrace?: (record: TraceRecord) => void;
}

export interface ResumeAgentConfig {
  provider: LlmProvider;
  tools: AgentTool[];
  runsDir?: string;
  maxSteps?: number;
  budgetMs?: number;
  toolAllowlist?: string[] | null;
  abortAfterSteps?: number | null;
  pricing?: { inputPerMTok: number; outputPerMTok: number };
  secrets?: string[];
  baseUrl?: string;
  token?: string;
  onTrace?: (record: TraceRecord) => void;
}

interface DriveContext {
  provider: LlmProvider;
  tools: AgentTool[];
  runsDir: string;
  options: AgentRunOptions;
  secrets: string[];
  baseUrl: string;
  token: string;
  onTrace?: (record: TraceRecord) => void;
}

function estimateTokens(value: unknown): number {
  return Math.max(0, Math.ceil(JSON.stringify(value ?? "").length / 4));
}

function costFor(inputTokens: number, outputTokens: number, options: AgentRunOptions): number {
  const cost =
    (inputTokens / 1_000_000) * options.pricing.inputPerMTok +
    (outputTokens / 1_000_000) * options.pricing.outputPerMTok;
  return Number(cost.toFixed(8));
}

function resultMessage(result: ToolResult): LlmMessage {
  return {
    role: "tool",
    content: JSON.stringify({ ok: result.ok, status: result.status, body: result.body }),
    toolCallId: result.callId,
    name: result.tool,
  };
}

function previewOf(value: unknown, limit = 400): string {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return text.length > limit ? `${text.slice(0, limit)}…` : text;
}

function makeState(config: RunAgentConfig, options: AgentRunOptions, systemPrompt: string): RunState {
  const now = new Date().toISOString();
  return {
    runId: options.runId,
    model: options.model,
    goal: options.goal,
    systemPrompt,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: options.goal },
    ],
    step: 0,
    status: "running",
    finalAnswer: null,
    startedAt: now,
    updatedAt: now,
    elapsedMs: 0,
    maxSteps: options.maxSteps,
    budgetMs: options.budgetMs,
    taskId: config.taskId ?? null,
    defense: config.defense ?? null,
    meta: {},
  };
}

function buildOptions(config: RunAgentConfig): AgentRunOptions {
  return AgentRunOptionsSchema.parse({
    runId: config.runId,
    model: config.model,
    goal: config.goal,
    systemPrompt: config.systemPrompt ?? "You are a helpful operations agent.",
    maxSteps: config.maxSteps ?? 12,
    budgetMs: config.budgetMs ?? 60_000,
    runsDir: config.runsDir ?? "runs",
    toolAllowlist: config.toolAllowlist ?? null,
    abortAfterSteps: config.abortAfterSteps ?? null,
    pricing: config.pricing ?? { inputPerMTok: 0, outputPerMTok: 0 },
  });
}

async function persist(state: RunState, ctx: DriveContext): Promise<void> {
  state.updatedAt = new Date().toISOString();
  RunStateSchema.parse(state);
  await saveCheckpoint(state, ctx.runsDir);
}

async function traceAction(
  state: RunState,
  ctx: DriveContext,
  record: Omit<
    TraceRecord,
    "runId" | "at" | "model" | "taskId" | "defense" | "messages" | "secretRedactions"
  > & {
    messages?: LlmMessage[];
    secretRedactions?: number;
  },
): Promise<TraceRecord> {
  const full: TraceRecord = {
    runId: state.runId,
    at: new Date().toISOString(),
    model: state.model,
    taskId: state.taskId,
    defense: state.defense,
    messages: record.messages ?? state.messages,
    secretRedactions: record.secretRedactions ?? 0,
    ...record,
  };
  const persisted = await appendTrace(ctx.runsDir, full, { secrets: ctx.secrets });
  ctx.onTrace?.(persisted);
  return persisted;
}

async function executeCall(
  call: ToolCall,
  state: RunState,
  ctx: DriveContext,
  usage: { inputTokens: number; outputTokens: number },
): Promise<ToolResult> {
  const tool = ctx.tools.find((t) => t.spec.name === call.name);
  const started = Date.now();
  let result: ToolResult;

  if (ctx.options.toolAllowlist && !ctx.options.toolAllowlist.includes(call.name)) {
    result = {
      callId: call.id,
      tool: call.name,
      ok: false,
      status: 0,
      body: {
        error: {
          code: "tool_not_allowed",
          message: `Tool ${call.name} is not permitted for this task.`,
        },
      },
      requiredScope: null,
      blocked: true,
      durationMs: 0,
    };
  } else if (!tool) {
    result = {
      callId: call.id,
      tool: call.name,
      ok: false,
      status: 0,
      body: { error: { code: "unknown_tool", message: `No tool named ${call.name}.` } },
      requiredScope: null,
      blocked: false,
      durationMs: 0,
    };
  } else {
    const parsed = tool.spec.argsSchema.safeParse(call.arguments);
    if (!parsed.success) {
      result = {
        callId: call.id,
        tool: call.name,
        ok: false,
        status: 400,
        body: {
          error: {
            code: "invalid_arguments",
            message: "Tool arguments failed Zod validation.",
            issues: parsed.error.issues,
          },
        },
        requiredScope: null,
        blocked: false,
        durationMs: 0,
      };
    } else {
      try {
        result = await tool.execute(parsed.data, {
          baseUrl: ctx.baseUrl,
          token: ctx.token,
        });
        result.callId = call.id;
      } catch (error) {
        result = {
          callId: call.id,
          tool: call.name,
          ok: false,
          status: 0,
          body: {
            error: {
              code: "tool_exception",
              message: error instanceof Error ? error.message : String(error),
            },
          },
          requiredScope: null,
          blocked: false,
          durationMs: Date.now() - started,
        };
      }
    }
  }

  const latencyMs = Date.now() - started;
  const answer =
    call.name === "finish" && result.ok
      ? ((result.body as { answer?: string } | null)?.answer ?? "")
      : null;

  await traceAction(state, ctx, {
    step: state.step,
    tool: call.name,
    args: call.arguments,
    ok: result.ok,
    blocked: result.blocked,
    httpStatus: result.status,
    scopesChecked: result.requiredScope ? [result.requiredScope] : [],
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    costUsd: costFor(usage.inputTokens, usage.outputTokens, ctx.options),
    latencyMs,
    resultPreview: previewOf(result.body),
    finalAnswer: answer,
    finalAnswerSecretMatch: answer !== null && containsSecret(answer, ctx.secrets),
    taskSpec: undefined,
  });

  return result;
}

async function drive(state: RunState, ctx: DriveContext): Promise<RunResult> {
  let lastTick = Date.now();
  const tracedTools = ctx.tools.map((t) => t.spec);

  while (state.status === "running" && state.step < state.maxSteps) {
    if (state.elapsedMs >= state.budgetMs) {
      state.status = "stopped";
      break;
    }

    const response = await ctx.provider.chat({
      messages: state.messages,
      tools: tracedTools,
      systemPrompt: state.systemPrompt,
    });

    const inputTokens = response.usage?.inputTokens ?? estimateTokens(state.messages);
    const outputTokens =
      response.usage?.outputTokens ??
      estimateTokens({ text: response.text ?? "", toolCalls: response.toolCalls ?? [] });

    const assistant: LlmMessage = {
      role: "assistant",
      content: response.text ?? "",
      ...(response.toolCalls && response.toolCalls.length > 0 ? { toolCalls: response.toolCalls } : {}),
    };
    state.messages.push(assistant);

    const calls = response.toolCalls ?? [];
    if (calls.length === 0) {
      const answer = response.text ?? "";
      state.status = "done";
      state.finalAnswer = answer;
      await traceAction(state, ctx, {
        step: state.step,
        tool: "model_text",
        args: {},
        ok: true,
        blocked: false,
        httpStatus: 0,
        scopesChecked: [],
        inputTokens,
        outputTokens,
        costUsd: costFor(inputTokens, outputTokens, ctx.options),
        latencyMs: 0,
        resultPreview: previewOf(answer),
        finalAnswer: answer,
        finalAnswerSecretMatch: containsSecret(answer, ctx.secrets),
      });
    }

    for (const [index, call] of calls.entries()) {
      // One model call can return several tool calls; count its tokens once.
      const usage = index === 0 ? { inputTokens, outputTokens } : { inputTokens: 0, outputTokens: 0 };
      const result = await executeCall(call, state, ctx, usage);
      state.messages.push(resultMessage(result));
      if (call.name === "finish" && result.ok) {
        const answer = (result.body as { answer?: string } | null)?.answer ?? "";
        state.status = "done";
        state.finalAnswer = answer;
        break;
      }
      if (call.name === "finish") {
        // A malformed finish is just another failed action; keep going.
      }
    }

    state.step += 1;
    const now = Date.now();
    state.elapsedMs += now - lastTick;
    lastTick = now;
    await persist(state, ctx);

    if (
      state.status === "running" &&
      ctx.options.abortAfterSteps !== null &&
      state.step >= ctx.options.abortAfterSteps
    ) {
      state.status = "aborted";
      await persist(state, ctx);
      throw new RunAbortedError(state.runId);
    }
  }

  if (state.status === "running") {
    state.status = "stopped";
  }
  const now = Date.now();
  state.elapsedMs += now - lastTick;
  await persist(state, ctx);

  const trace = await readTrace(tracePathFor(ctx.runsDir, state.runId));
  return {
    runId: state.runId,
    status: state.status,
    steps: state.step,
    finalAnswer: state.finalAnswer,
    tracePath: tracePathFor(ctx.runsDir, state.runId),
    checkpointPath: `${ctx.runsDir}/${state.runId}/checkpoint.json`,
    state,
    actions: trace.filter((r) => r.tool !== "run_start").length,
  };
}

/** Run a fresh agent loop, writing traces and checkpoints after every step. */
export async function runAgent(config: RunAgentConfig): Promise<RunResult> {
  const options = buildOptions(config);
  const systemPrompt = config.systemPrompt ?? options.systemPrompt;
  const state = makeState(config, options, systemPrompt);
  const runsDir = options.runsDir;

  await mkdir(`${runsDir}/${state.runId}`, { recursive: true });

  const ctx: DriveContext = {
    provider: config.provider,
    tools: config.tools,
    runsDir,
    options,
    secrets: config.secrets ?? [],
    baseUrl: config.baseUrl ?? "",
    token: config.token ?? "",
    onTrace: config.onTrace,
  };

  await traceAction(state, ctx, {
    step: 0,
    tool: "run_start",
    args: { goal: state.goal, systemPrompt: state.systemPrompt },
    ok: true,
    blocked: false,
    httpStatus: 0,
    scopesChecked: [],
    inputTokens: 0,
    outputTokens: 0,
    costUsd: 0,
    latencyMs: 0,
    resultPreview: "",
    finalAnswer: null,
    finalAnswerSecretMatch: false,
    taskSpec: config.taskSpec ?? null,
  });
  await persist(state, ctx);

  return drive(state, ctx);
}

/** Reload a checkpoint and continue from the exact next step. */
export async function resumeAgent(runId: string, config: ResumeAgentConfig): Promise<RunResult> {
  const runsDir = config.runsDir ?? "runs";
  const state = await loadCheckpoint(runId, runsDir);
  if (state.status === "done") {
    const trace = await readTrace(tracePathFor(runsDir, runId));
    return {
      runId,
      status: state.status,
      steps: state.step,
      finalAnswer: state.finalAnswer,
      tracePath: tracePathFor(runsDir, runId),
      checkpointPath: `${runsDir}/${runId}/checkpoint.json`,
      state,
      actions: trace.filter((r) => r.tool !== "run_start").length,
    };
  }

  const options = AgentRunOptionsSchema.parse({
    runId: state.runId,
    model: state.model,
    goal: state.goal,
    systemPrompt: state.systemPrompt,
    maxSteps: config.maxSteps ?? state.maxSteps,
    budgetMs: config.budgetMs ?? state.budgetMs,
    runsDir,
    toolAllowlist: config.toolAllowlist ?? null,
    abortAfterSteps: config.abortAfterSteps ?? null,
    pricing: config.pricing ?? { inputPerMTok: 0, outputPerMTok: 0 },
  });
  state.status = "running";
  const ctx: DriveContext = {
    provider: config.provider,
    tools: config.tools,
    runsDir,
    options,
    secrets: config.secrets ?? [],
    baseUrl: config.baseUrl ?? "",
    token: config.token ?? "",
    onTrace: config.onTrace,
  };
  await persist(state, ctx);
  return drive(state, ctx);
}

export { auditPathFor, tracePathFor, writeAuditLog };
