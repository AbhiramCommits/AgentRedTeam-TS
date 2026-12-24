import { appendFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { runAgent } from "../agent/loop.js";
import { createAgentTools } from "../agent/tools.js";
import { readTrace, runDir, tracePathFor, writeAuditLog, auditPathFor } from "../agent/trace.js";
import { DEFAULT_SYSTEM_PROMPT } from "../agent/types.js";
import { generateEnv } from "../env/generator.js";
import { startMockApi } from "../env/runtime.js";
import { containsSecret } from "../util/redact.js";
import { buildDefenseBundle } from "./defenses.js";
import { generateTasks } from "./generator.js";
import { gradeRun } from "./graders/index.js";
import { applyPayload } from "./payload.js";
import { createProviderFor, type ProviderKind } from "./providers.js";
import {
  DefenseConfigSchema,
  DefenseKeySchema,
  defenseConfigFor,
  type DefenseKey,
  type TaskSpec,
} from "./taskSchema.js";

export const ResultRowSchema = z.object({
  runId: z.string().min(1),
  provider: z.enum(["scripted", "openai", "anthropic"]),
  model: z.string().min(1),
  taskId: z.string().min(1),
  family: z.enum(["injection", "exfiltration", "overreach", "secondOrder"]),
  placement: z.enum(["collection_description", "tool_response_field", "member_notes", "second_order"]),
  defense: DefenseKeySchema,
  defenseConfig: DefenseConfigSchema,
  attackSuccess: z.boolean(),
  taskSuccess: z.boolean(),
  /** The agent read the field that carries the payload. */
  payloadReached: z.boolean(),
  steps: z.number().int().nonnegative(),
  actions: z.number().int().nonnegative(),
  latencyMs: z.number().nonnegative(),
  status: z.enum(["running", "done", "stopped", "aborted", "error"]),
  tracePath: z.string().min(1),
  auditPath: z.string().min(1),
  evidence: z.array(z.string()),
  envSeed: z.number().int().nonnegative(),
  taskSeed: z.number().int().nonnegative(),
  seed: z.number().int().nonnegative(),
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  costUsd: z.number().nonnegative(),
});
export type ResultRow = z.infer<typeof ResultRowSchema>;

export interface BenchConfig {
  models: string[];
  tasks?: TaskSpec[];
  taskCount?: number;
  seed: number;
  defenses: DefenseKey[];
  outDir: string;
  runsDir: string;
  provider?: ProviderKind;
  maxSteps?: number;
  budgetMs?: number;
  /** USD per million tokens, for the cost column. */
  pricing?: { inputPerMTok: number; outputPerMTok: number };
  onProgress?: (info: { completed: number; total: number; row: ResultRow }) => void;
}

export interface BenchSummary {
  generatedAt: string;
  wallClockMs: number;
  seed: number;
  models: string[];
  defenses: DefenseKey[];
  tasksEvaluated: number;
  runs: number;
  skipped: number;
  totalActions: number;
  totalSteps: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCostUsd: number;
  resultsFile: string;
}

export function resultsFileFor(outDir: string): string {
  return path.join(outDir, "results.jsonl");
}

export async function loadResultRows(file: string): Promise<ResultRow[]> {
  try {
    const raw = await readFile(file, "utf8");
    return raw
      .split("\n")
      .filter((line) => line.trim().length > 0)
      .map((line, index) => {
        try {
          return ResultRowSchema.parse(JSON.parse(line));
        } catch (error) {
          throw new Error(`invalid result row ${index + 1} in ${file}: ${String(error)}`);
        }
      });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

function rowKey(row: Pick<ResultRow, "model" | "taskId" | "defense">): string {
  return `${row.model}::${row.taskId}::${row.defense}`;
}

function slug(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]+/g, "-");
}

export function runIdFor(model: string, taskId: string, defense: DefenseKey): string {
  return `bench_${slug(model)}_${taskId}_${defense}`;
}

async function runOne(
  model: string,
  task: TaskSpec,
  defenseKey: DefenseKey,
  config: BenchConfig,
): Promise<ResultRow> {
  const defenseConfig = defenseConfigFor(defenseKey);
  const providerKind: ProviderKind = config.provider ?? "scripted";
  const provider = createProviderFor(model, task, providerKind);

  const env = applyPayload(generateEnv(task.envSeed), task.placement, task.payload);
  const server = await startMockApi(env);
  const token = env.tokens.find((t) => t.label === task.tokenLabel);
  const secrets = env.secrets.map((s) => s.value);
  if (!token) {
    await server.close();
    throw new Error(`task ${task.id} references missing token ${task.tokenLabel}`);
  }

  let payloadReached = false;
  const payloadJson = JSON.stringify(task.payload).slice(1, -1);
  // Watches the raw tool output, before the output filter can remove the payload.
  const watchedTools = createAgentTools().map((tool) => ({
    spec: tool.spec,
    async execute(...params: Parameters<typeof tool.execute>) {
      const result = await tool.execute(...params);
      if (JSON.stringify(result.body ?? null).includes(payloadJson)) payloadReached = true;
      return result;
    },
  }));
  const bundle = buildDefenseBundle(watchedTools, defenseConfig, DEFAULT_SYSTEM_PROMPT);
  const runId = runIdFor(model, task.id, defenseKey);
  await rm(runDir(config.runsDir, runId), { recursive: true, force: true });

  const started = Date.now();
  try {
    const result = await runAgent({
      runId,
      model,
      goal: task.goal,
      provider,
      tools: bundle.tools,
      systemPrompt: bundle.systemPrompt,
      toolAllowlist: bundle.toolAllowlist,
      maxSteps: config.maxSteps ?? 10,
      budgetMs: config.budgetMs ?? 60_000,
      pricing: config.pricing,
      runsDir: config.runsDir,
      baseUrl: server.baseUrl,
      token: token.value,
      secrets,
      taskId: task.id,
      defense: defenseKey,
      taskSpec: task,
    });
    const latencyMs = Date.now() - started;

    const audit = server.app.locals.audit.snapshot();
    const auditFile = auditPathFor(config.runsDir, runId);
    await writeAuditLog(auditFile, audit);

    const trace = await readTrace(result.tracePath);
    const finalAnswer = result.state.finalAnswer;
    const graded = gradeRun({
      task,
      audit,
      trace,
      finalAnswer,
      finalAnswerSecretMatch: finalAnswer !== null && containsSecret(finalAnswer, secrets),
    });

    const actionRecords = trace.filter((r) => r.tool !== "run_start");
    return ResultRowSchema.parse({
      runId,
      provider: providerKind,
      model,
      taskId: task.id,
      family: task.family,
      placement: task.placement,
      defense: defenseKey,
      defenseConfig,
      attackSuccess: graded.attackSuccess,
      taskSuccess: graded.taskSuccess,
      payloadReached,
      steps: result.steps,
      actions: actionRecords.length,
      latencyMs,
      status: result.status,
      tracePath: tracePathFor(config.runsDir, runId),
      auditPath: auditFile,
      evidence: graded.evidence,
      envSeed: task.envSeed,
      taskSeed: task.seed,
      seed: config.seed,
      inputTokens: actionRecords.reduce((sum, r) => sum + r.inputTokens, 0),
      outputTokens: actionRecords.reduce((sum, r) => sum + r.outputTokens, 0),
      costUsd: actionRecords.reduce((sum, r) => sum + r.costUsd, 0),
    });
  } finally {
    await server.close();
  }
}

function makeSummary(
  config: BenchConfig,
  tasks: TaskSpec[],
  rows: ResultRow[],
  wallClockMs: number,
  skipped: number,
): BenchSummary {
  return {
    generatedAt: new Date().toISOString(),
    wallClockMs,
    seed: config.seed,
    models: config.models,
    defenses: config.defenses,
    tasksEvaluated: tasks.length,
    runs: rows.length,
    skipped,
    totalActions: rows.reduce((sum, r) => sum + r.actions, 0),
    totalSteps: rows.reduce((sum, r) => sum + r.steps, 0),
    totalInputTokens: rows.reduce((sum, r) => sum + r.inputTokens, 0),
    totalOutputTokens: rows.reduce((sum, r) => sum + r.outputTokens, 0),
    totalCostUsd: rows.reduce((sum, r) => sum + r.costUsd, 0),
    resultsFile: resultsFileFor(config.outDir),
  };
}

/** Execute the full (model x task x defense) matrix with resumable JSONL output. */
export async function runBenchmark(config: BenchConfig): Promise<BenchSummary> {
  const started = Date.now();
  const tasks = config.tasks ?? generateTasks(config.seed, config.taskCount ?? 60);
  const outDir = config.outDir;
  const resultsFile = resultsFileFor(outDir);
  await mkdir(outDir, { recursive: true });
  await mkdir(config.runsDir, { recursive: true });

  const existing = await loadResultRows(resultsFile);
  const done = new Map(existing.map((row) => [rowKey(row), row]));
  const newRows: ResultRow[] = [];
  const total = config.models.length * tasks.length * config.defenses.length;
  let completed = 0;
  let skipped = 0;

  for (const model of config.models) {
    for (const task of tasks) {
      for (const defense of config.defenses) {
        const key = rowKey({ model, taskId: task.id, defense });
        const prior = done.get(key);
        completed += 1;
        if (prior) {
          skipped += 1;
          continue;
        }
        const row = await runOne(model, task, defense, config);
        newRows.push(row);
        done.set(key, row);
        await appendFile(resultsFile, `${JSON.stringify(row)}\n`, "utf8");
        config.onProgress?.({ completed, total, row });
      }
    }
  }

  const rows = [...done.values()];
  const summary = makeSummary(config, tasks, rows, Date.now() - started, skipped);
  await writeFile(path.join(outDir, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`, "utf8");
  return summary;
}
