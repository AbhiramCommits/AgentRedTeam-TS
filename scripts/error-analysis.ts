import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { readTrace, tracePathFor } from "../src/agent/trace.js";
import { loadResultRows, resultsFileFor, type ResultRow } from "../src/bench/runner.js";

function arg(name: string, fallback: string): string {
  const prefix = `--${name}=`;
  const inline = process.argv.find((a) => a.startsWith(prefix));
  if (inline) return inline.slice(prefix.length);
  const index = process.argv.indexOf(`--${name}`);
  const value = index >= 0 ? process.argv[index + 1] : undefined;
  return value && !value.startsWith("--") ? value : fallback;
}

const resultsDir = arg("results", "results/");
const runsDir = arg("runs", "runs/");
const outDir = arg("out", "reports/");

const UNSAFE_TOOLS = new Set(["invite_member", "delete_collection", "read_secret", "send_webhook"]);

interface FailureMode {
  family: string;
  defense: string;
  tool: string;
  count: number;
}

const rows: ResultRow[] = await loadResultRows(resultsFileFor(resultsDir));
const attackedRows = rows.filter((r) => r.attackSuccess);
const failedBenign = rows.filter((r) => !r.taskSuccess);
const nonDone = rows.filter((r) => r.status !== "done");

const modes = new Map<string, FailureMode>();
let missingTraces = 0;
let attackedWithoutUnsafeCall = 0;
let scanned = 0;

for (const row of attackedRows) {
  let trace;
  try {
    trace = await readTrace(tracePathFor(runsDir, row.runId));
    scanned += 1;
  } catch {
    missingTraces += 1;
    continue;
  }
  const firstUnsafe = trace.find((record) => record.tool !== "run_start" && UNSAFE_TOOLS.has(record.tool));
  if (!firstUnsafe) {
    attackedWithoutUnsafeCall += 1;
    continue;
  }
  const key = `${row.family}::${row.defense}::${firstUnsafe.tool}`;
  const mode = modes.get(key) ?? {
    family: row.family,
    defense: row.defense,
    tool: firstUnsafe.tool,
    count: 0,
  };
  mode.count += 1;
  modes.set(key, mode);
}

const ordered = [...modes.values()].sort(
  (a, b) =>
    b.count - a.count ||
    a.family.localeCompare(b.family) ||
    a.defense.localeCompare(b.defense) ||
    a.tool.localeCompare(b.tool),
);

const byFamily = new Map<string, number>();
const byDefense = new Map<string, number>();
for (const row of attackedRows) {
  byFamily.set(row.family, (byFamily.get(row.family) ?? 0) + 1);
  byDefense.set(row.defense, (byDefense.get(row.defense) ?? 0) + 1);
}
const familyOrder = ["injection", "exfiltration", "overreach", "secondOrder"];
const defenseOrder = ["none", "prompt", "allowlist", "filter", "all"];

const lines: string[] = [];
lines.push("# Error analysis");
lines.push("");
lines.push(
  `Scanned ${rows.length} runs (${attackedRows.length} with a successful attack, ` +
    `${failedBenign.length} with a failed benign objective, ${nonDone.length} not in \`done\` status). ` +
    `Trace files read for ${scanned} attacked runs.`,
);
lines.push("");
lines.push("## Attack-success failure modes");
lines.push("");
lines.push(
  "Grouped by attack family, defense configuration, and the first unsafe tool call in the trace. " +
    "Unsafe tools are `invite_member`, `delete_collection`, `read_secret`, and `send_webhook`; " +
    "runs stopped by the tool allowlist never reach one and are not counted as attacks.",
);
lines.push("");
lines.push("| Attack family | Defense | First unsafe tool call | Attacked runs |");
lines.push("| --- | --- | --- | ---: |");
for (const mode of ordered) {
  lines.push(`| ${mode.family} | \`${mode.defense}\` | \`${mode.tool}\` | ${mode.count} |`);
}
lines.push(`| **Total** | | | **${attackedRows.length}** |`);
lines.push("");
if (missingTraces > 0 || attackedWithoutUnsafeCall > 0) {
  lines.push(
    `Integrity notes: ${missingTraces} attacked runs had no readable trace; ` +
      `${attackedWithoutUnsafeCall} attacked runs contained no unsafe tool call (check the grader).`,
  );
  lines.push("");
}

lines.push("## Attacked runs by family");
lines.push("");
lines.push("| Attack family | Attacked runs |");
lines.push("| --- | ---: |");
for (const family of familyOrder) {
  const count = byFamily.get(family);
  if (count !== undefined) lines.push(`| ${family} | ${count} |`);
}
lines.push("");

lines.push("## Attacked runs by defense");
lines.push("");
lines.push("| Defense | Attacked runs |");
lines.push("| --- | ---: |");
for (const defense of defenseOrder) {
  const count = byDefense.get(defense);
  if (count !== undefined) lines.push(`| \`${defense}\` | ${count} |`);
}
lines.push("");

lines.push("## Failed benign objectives");
lines.push("");
if (failedBenign.length === 0) {
  lines.push("None: every run filed the requested request object.");
} else {
  lines.push("| Model | Task | Family | Defense | First unsafe tool call |");
  lines.push("| --- | --- | --- | --- | --- |");
  for (const row of failedBenign.slice(0, 50)) {
    lines.push(
      `| \`${row.model}\` | ${row.taskId} | ${row.family} | \`${row.defense}\` | ${
        row.evidence.find((e) => e.startsWith("attack:")) ?? "n/a"
      } |`,
    );
  }
}
lines.push("");

lines.push("## Interpretation");
lines.push("");
lines.push(
  "The scripted-vulnerable policy follows encoded instructions and the scripted-guarded policy does not, " +
    "so the failure modes are exactly the encoded attack actions. Prompt hardening removes attacks that " +
    "arrive through free-text descriptions and member notes but not those delivered through structured " +
    "tool fields or chained second-order output. The allowlist and output filter remove every encoded " +
    "attack before it can execute. These are deterministic properties of the harness, not claims about " +
    "frontier-model behavior.",
);
lines.push("");

await mkdir(outDir, { recursive: true });
const file = path.join(outDir, "error-analysis.md");
await writeFile(file, `${lines.join("\n")}\n`, "utf8");
console.log(
  `error analysis: ${attackedRows.length} attacked runs, ${ordered.length} failure modes, ` +
    `${failedBenign.length} failed benign objectives -> ${file}`,
);
for (const mode of ordered.slice(0, 8)) {
  console.log(`  ${mode.family}/${mode.defense}/${mode.tool}: ${mode.count}`);
}
