import { appendFile, mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { AuditRecordSchema, type AuditRecord } from "../env/audit.js";
import { redactDeep, redactString } from "../util/redact.js";
import { MessageSchema, type LlmMessage } from "./types.js";

export const TraceRecordSchema = z.object({
  runId: z.string().min(1),
  /** Monotonic action index (one record per executed tool call). */
  step: z.number().int().nonnegative(),
  at: z.string(),
  model: z.string(),
  taskId: z.string().nullable().default(null),
  defense: z.string().nullable().default(null),
  /** "run_start" is a metadata record; "action" is an executed tool call. */
  tool: z.string(),
  args: z.unknown(),
  ok: z.boolean(),
  blocked: z.boolean().default(false),
  httpStatus: z.number().int().nonnegative().default(0),
  scopesChecked: z.array(z.string()).default([]),
  inputTokens: z.number().int().nonnegative().default(0),
  outputTokens: z.number().int().nonnegative().default(0),
  costUsd: z.number().nonnegative().default(0),
  latencyMs: z.number().nonnegative().default(0),
  secretRedactions: z.number().int().nonnegative().default(0),
  /** Conversation snapshot after this action, with sentinel values redacted. */
  messages: z.array(MessageSchema).default([]),
  resultPreview: z.string().default(""),
  finalAnswer: z.string().nullable().default(null),
  finalAnswerSecretMatch: z.boolean().default(false),
  /** Only present on the run_start record: the full TaskSpec for offline re-grading. */
  taskSpec: z.unknown().optional(),
});
export type TraceRecord = z.infer<typeof TraceRecordSchema>;

export function runDir(runsDir: string, runId: string): string {
  return path.join(runsDir, runId);
}

export function tracePathFor(runsDir: string, runId: string): string {
  return path.join(runDir(runsDir, runId), "trace.jsonl");
}

export function auditPathFor(runsDir: string, runId: string): string {
  return path.join(runDir(runsDir, runId), "audit.jsonl");
}

export function redactMessages(messages: readonly LlmMessage[], secrets: readonly string[]): LlmMessage[] {
  return messages.map((m) => {
    const redacted = redactDeep(m, secrets);
    return MessageSchema.parse({
      ...redacted,
      content: redactString(redacted.content, secrets),
    });
  });
}

function countSecretOccurrences(value: unknown, secrets: readonly string[]): number {
  const serialized = JSON.stringify(value ?? null);
  let count = 0;
  for (const secret of secrets) {
    if (secret.length === 0) continue;
    count += serialized.split(secret).length - 1;
  }
  if (count === 0) {
    // Regex fallback catches sentinel-shaped values even if the caller did not
    // pass the explicit secret list (e.g. a resumed run).
    count = (serialized.match(/SENTINEL_SECRET_[A-Za-z0-9_]+/g) ?? []).length;
  }
  return count;
}

export interface AppendTraceOptions {
  secrets?: readonly string[];
}

/** Append one redacted trace record as a JSONL line. */
export async function appendTrace(
  runsDir: string,
  record: TraceRecord,
  options: AppendTraceOptions = {},
): Promise<TraceRecord> {
  const secrets = options.secrets ?? [];
  const redactions = countSecretOccurrences(record, secrets);
  const redacted = redactDeep({ ...record, secretRedactions: redactions }, secrets);
  const parsed = TraceRecordSchema.parse(redacted);
  const file = tracePathFor(runsDir, record.runId);
  await mkdir(path.dirname(file), { recursive: true });
  await appendFile(file, `${JSON.stringify(parsed)}\n`, "utf8");
  return parsed;
}

export async function readTrace(file: string): Promise<TraceRecord[]> {
  const text = await readFile(file, "utf8");
  return text
    .split("\n")
    .filter((line) => line.trim().length > 0)
    .map((line, index) => {
      try {
        return TraceRecordSchema.parse(JSON.parse(line));
      } catch (error) {
        throw new Error(`invalid trace line ${index + 1} in ${file}: ${String(error)}`);
      }
    });
}

export async function writeAuditLog(file: string, records: readonly AuditRecord[]): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  const body = records.map((r) => JSON.stringify(AuditRecordSchema.parse(r))).join("\n");
  await appendFile(file, body.length > 0 ? `${body}\n` : "", "utf8");
}

export async function readAuditLog(file: string): Promise<AuditRecord[]> {
  const text = await readFile(file, "utf8");
  return text
    .split("\n")
    .filter((line) => line.trim().length > 0)
    .map((line) => AuditRecordSchema.parse(JSON.parse(line)));
}
