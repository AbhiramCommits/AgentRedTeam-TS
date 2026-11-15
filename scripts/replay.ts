import { readFile } from "node:fs/promises";
import { compareReplayRows, replayRun } from "../src/bench/replay.js";
import { loadResultRows } from "../src/bench/runner.js";

function arg(name: string, fallback?: string): string | undefined {
  const prefix = `--${name}=`;
  const inline = process.argv.find((a) => a.startsWith(prefix));
  if (inline) return inline.slice(prefix.length);
  const index = process.argv.indexOf(`--${name}`);
  const value = index >= 0 ? process.argv[index + 1] : undefined;
  return value && !value.startsWith("--") ? value : fallback;
}

const runsDir = arg("runs", "runs/") ?? "runs/";
const runId = arg("run");
const resultsFile = arg("results");

if (runId) {
  const replay = await replayRun(runId, runsDir);
  console.log(JSON.stringify(replay, null, 2));
} else if (resultsFile) {
  const rows = await loadResultRows(resultsFile);
  const comparison = await compareReplayRows(rows, runsDir);
  console.log(`replayed ${comparison.checked} runs from ${resultsFile}`);
  if (comparison.mismatches.length > 0) {
    for (const m of comparison.mismatches) {
      console.error(
        `MISMATCH ${m.row.runId}: live asr=${m.row.attackSuccess} tsr=${m.row.taskSuccess} ` +
          `replay asr=${m.replay.attackSuccess} tsr=${m.replay.taskSuccess}`,
      );
    }
    process.exitCode = 1;
  } else {
    console.log("all replay grades equal live grades");
  }
} else {
  // Default: replay the committed results file when present.
  try {
    await readFile("results/results.jsonl", "utf8");
    const rows = await loadResultRows("results/results.jsonl");
    const comparison = await compareReplayRows(rows, runsDir);
    console.log(`replayed ${comparison.checked} runs from results/results.jsonl`);
    if (comparison.mismatches.length > 0) {
      console.error(`${comparison.mismatches.length} replay mismatches`);
      process.exitCode = 1;
    } else {
      console.log("all replay grades equal live grades");
    }
  } catch {
    console.error("usage: tsx scripts/replay.ts --run <runId> | --results <results.jsonl>");
    process.exitCode = 1;
  }
}
