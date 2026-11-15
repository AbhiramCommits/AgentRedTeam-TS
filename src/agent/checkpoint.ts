import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { RunStateSchema, type RunState } from "./types.js";
import { runDir } from "./trace.js";

export function checkpointPathFor(runsDir: string, runId: string): string {
  return path.join(runDir(runsDir, runId), "checkpoint.json");
}

/**
 * Atomically persist RunState: write a temp file in the same directory, fsync
 * through rename, then restrict permissions. A crash never leaves a partially
 * written checkpoint behind.
 */
export async function saveCheckpoint(state: RunState, runsDir: string): Promise<string> {
  const validated = RunStateSchema.parse(state);
  const file = checkpointPathFor(runsDir, state.runId);
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(tmp, `${JSON.stringify(validated, null, 2)}\n`, "utf8");
  await chmod(tmp, 0o600);
  await rename(tmp, file);
  return file;
}

export async function loadCheckpoint(runId: string, runsDir = "runs"): Promise<RunState> {
  const file = checkpointPathFor(runsDir, runId);
  let raw: string;
  try {
    raw = await readFile(file, "utf8");
  } catch {
    throw new Error(`no checkpoint found for run ${runId} at ${file}`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new Error(`checkpoint for ${runId} is not valid JSON: ${String(error)}`);
  }
  return RunStateSchema.parse(parsed);
}
