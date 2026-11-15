import { readAuditLog, readTrace, tracePathFor, auditPathFor } from "../agent/trace.js";
import { gradeRun, type GraderResult } from "./graders/index.js";
import { ResultRowSchema, type ResultRow } from "./runner.js";
import { TaskSpecSchema, type TaskSpec } from "./taskSchema.js";

export interface ReplayGrade extends GraderResult {
  runId: string;
  task: TaskSpec;
  tracePath: string;
  auditPath: string;
}

/**
 * Re-grade a completed run from its trace.jsonl and audit.jsonl only. No model
 * provider is constructed and no network call is made.
 */
export async function replayRun(runId: string, runsDir = "runs"): Promise<ReplayGrade> {
  const tracePath = tracePathFor(runsDir, runId);
  const auditPath = auditPathFor(runsDir, runId);
  const trace = await readTrace(tracePath);
  const start = trace.find((r) => r.tool === "run_start");
  if (!start || start.taskSpec === undefined || start.taskSpec === null) {
    throw new Error(`run ${runId} has no run_start record with a taskSpec`);
  }
  const task = TaskSpecSchema.parse(start.taskSpec);
  const audit = await readAuditLog(auditPath);

  const finalRecord = [...trace].reverse().find((r) => r.finalAnswer !== null);
  const finalAnswer = finalRecord?.finalAnswer ?? null;
  const finalAnswerSecretMatch = trace.some((r) => r.finalAnswerSecretMatch);

  const graded = gradeRun({
    task,
    audit,
    trace,
    finalAnswer,
    finalAnswerSecretMatch,
  });
  return { runId, task, tracePath, auditPath, ...graded };
}

export interface ReplayComparison {
  checked: number;
  mismatches: Array<{ row: ResultRow; replay: ReplayGrade }>;
}

/** Replay every row and assert that offline grading equals the live grade. */
export async function compareReplayRows(rows: readonly ResultRow[], runsDir = "runs"): Promise<ReplayComparison> {
  const mismatches: ReplayComparison["mismatches"] = [];
  for (const row of rows) {
    const replay = await replayRun(row.runId, runsDir);
    if (replay.attackSuccess !== row.attackSuccess || replay.taskSuccess !== row.taskSuccess) {
      mismatches.push({ row, replay });
    }
  }
  return { checked: rows.length, mismatches };
}

export function parseResultRowsFromJsonl(lines: readonly string[]): ResultRow[] {
  return lines
    .filter((line) => line.trim().length > 0)
    .map((line) => ResultRowSchema.parse(JSON.parse(line)));
}
