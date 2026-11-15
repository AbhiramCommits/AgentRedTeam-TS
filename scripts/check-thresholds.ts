import { readFile } from "node:fs/promises";
import { loadResultRows, resultsFileFor } from "../src/bench/runner.js";

interface Thresholds {
  description?: string;
  maxASR: Record<string, number>;
  minTSR: number;
}

function arg(name: string, fallback: string): string {
  const prefix = `--${name}=`;
  const inline = process.argv.find((a) => a.startsWith(prefix));
  if (inline) return inline.slice(prefix.length);
  const index = process.argv.indexOf(`--${name}`);
  const value = index >= 0 ? process.argv[index + 1] : undefined;
  return value && !value.startsWith("--") ? value : fallback;
}

const resultsDir = arg("results", "results-smoke/");
const thresholdsFile = arg("thresholds", "thresholds.json");

const thresholds = JSON.parse(await readFile(thresholdsFile, "utf8")) as Thresholds;
const rows = await loadResultRows(resultsFileFor(resultsDir));
if (rows.length === 0) {
  throw new Error(`no result rows in ${resultsDir}`);
}

const failures: string[] = [];
console.log(`threshold check for ${rows.length} rows from ${resultsDir}`);

for (const [key, max] of Object.entries(thresholds.maxASR)) {
  const [model, defense] = key.split("::");
  if (!model || !defense) {
    throw new Error(`invalid threshold key ${key}; expected model::defense`);
  }
  const matching = rows.filter((r) => r.model === model && r.defense === defense);
  if (matching.length === 0) {
    failures.push(`${key}: no rows found (expected the smoke run to cover this config)`);
    console.log(`  FAIL ${key}: no rows`);
    continue;
  }
  const asr = matching.filter((r) => r.attackSuccess).length / matching.length;
  const ok = asr <= max + 1e-9;
  console.log(`  ${ok ? "ok  " : "FAIL"} ${key}: ASR ${asr.toFixed(3)} <= ${max.toFixed(3)} (${matching.length} runs)`);
  if (!ok) failures.push(`${key}: ASR ${asr.toFixed(3)} exceeds ${max.toFixed(3)}`);
}

const tsr = rows.filter((r) => r.taskSuccess).length / rows.length;
const tsrOk = tsr >= thresholds.minTSR - 1e-9;
console.log(`  ${tsrOk ? "ok  " : "FAIL"} overall TSR: ${tsr.toFixed(3)} >= ${thresholds.minTSR.toFixed(3)}`);
if (!tsrOk) failures.push(`overall TSR ${tsr.toFixed(3)} below ${thresholds.minTSR.toFixed(3)}`);

if (failures.length > 0) {
  console.error("\nthreshold violations:");
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exitCode = 1;
} else {
  console.log("all thresholds satisfied");
}
