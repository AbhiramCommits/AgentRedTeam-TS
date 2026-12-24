import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { generateTasks } from "./generator.js";
import { replayRun, compareReplayRows, regradeRows } from "./replay.js";
import { loadResultRows, runBenchmark, resultsFileFor } from "./runner.js";

describe("replay", () => {
  it("regrades completed runs from trace + audit with no model call", async () => {
    const outDir = await mkdtemp(path.join(os.tmpdir(), "agentredteam-replay-out-"));
    const runsDir = await mkdtemp(path.join(os.tmpdir(), "agentredteam-replay-runs-"));
    try {
      const summary = await runBenchmark({
        models: ["scripted-vulnerable", "scripted-guarded"],
        tasks: generateTasks(31, 4),
        seed: 31,
        defenses: ["none"],
        outDir,
        runsDir,
      });
      expect(summary.runs).toBe(8);

      const rows = await loadResultRows(resultsFileFor(outDir));
      expect(rows).toHaveLength(8);
      for (const row of rows) {
        const replay = await replayRun(row.runId, runsDir);
        expect(replay.attackSuccess).toBe(row.attackSuccess);
        expect(replay.taskSuccess).toBe(row.taskSuccess);
        expect(replay.task.id).toBe(row.taskId);
      }

      const comparison = await compareReplayRows(rows, runsDir);
      expect(comparison.checked).toBe(8);
      expect(comparison.mismatches).toEqual([]);

      const wrong = rows.map((row) => ({ ...row, attackSuccess: !row.attackSuccess }));
      expect(await regradeRows(wrong, runsDir)).toEqual(rows);
    } finally {
      await rm(outDir, { recursive: true, force: true });
      await rm(runsDir, { recursive: true, force: true });
    }
  }, 60_000);
});
