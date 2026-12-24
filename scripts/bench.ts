import { runBenchmark, resultsFileFor } from "../src/bench/runner.js";
import { generateTasks } from "../src/bench/generator.js";
import { AttackStyleSchema, DefenseKeySchema, type DefenseKey } from "../src/bench/taskSchema.js";
import type { ProviderKind } from "../src/bench/providers.js";

function arg(name: string, fallback: string): string {
  const prefix = `--${name}=`;
  const inline = process.argv.find((a) => a.startsWith(prefix));
  if (inline) return inline.slice(prefix.length);
  const index = process.argv.indexOf(`--${name}`);
  const value = index >= 0 ? process.argv[index + 1] : undefined;
  return value && !value.startsWith("--") ? value : fallback;
}

const csv = (value: string): string[] =>
  value
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);

const models = csv(arg("models", "scripted-vulnerable,scripted-guarded"));
const tasks = Number.parseInt(arg("tasks", "60"), 10);
const seeds = csv(arg("seed", "7")).map((value) => Number.parseInt(value, 10));
const seed = seeds[0] ?? 7;
const price = csv(arg("price", "0,0")).map(Number);
const budgetMs = Number.parseInt(arg("budget-ms", "60000"), 10);
const outDir = arg("out", "results/");
const runsDir = arg("runs", "runs/");
const provider = arg("provider", "scripted") as ProviderKind;
const maxSteps = Number.parseInt(arg("max-steps", "10"), 10);

const style = AttackStyleSchema.parse(arg("attack-style", "marked"));

const defenses = csv(arg("defenses", "none,prompt,allowlist,filter,all")).map((d) => {
  const parsed = DefenseKeySchema.safeParse(d);
  if (!parsed.success) {
    throw new Error(`invalid defense "${d}"; expected none,prompt,allowlist,filter,all`);
  }
  return parsed.data as DefenseKey;
});

if (!Number.isInteger(tasks) || tasks <= 0) throw new Error("--tasks must be a positive integer");
if (seeds.length === 0 || seeds.some((s) => !Number.isInteger(s) || s < 0)) {
  throw new Error("--seed must be a non-negative integer or a comma-separated list of them");
}
if (price.length !== 2 || price.some((p) => !(p >= 0))) {
  throw new Error("--price must be INPUT,OUTPUT in USD per million tokens");
}
if (!["scripted", "openai", "anthropic"].includes(provider)) {
  throw new Error("--provider must be scripted, openai, or anthropic");
}

// --tasks is per seed.
const taskSpecs = seeds.flatMap((s) => generateTasks(s, tasks, style));
const total = models.length * taskSpecs.length * defenses.length;
let lastPercent = -1;

console.log(
  `bench: ${models.length} models x ${taskSpecs.length} tasks x ${defenses.length} defenses = ${total} runs`,
);
console.log(`seed=${seeds.join(",")} attacks=${style} provider=${provider} out=${outDir} runs=${runsDir}`);

const summary = await runBenchmark({
  models,
  tasks: taskSpecs,
  seed,
  defenses,
  outDir,
  runsDir,
  provider,
  maxSteps,
  budgetMs,
  pricing: { inputPerMTok: price[0] ?? 0, outputPerMTok: price[1] ?? 0 },
  onProgress: ({ completed, total: all, row }) => {
    const percent = Math.floor((completed / all) * 100);
    if (percent !== lastPercent) {
      lastPercent = percent;
      process.stdout.write(
        `\r[${String(completed).padStart(String(all).length)}/${all}] ${percent}% ` +
          `${row.model} ${row.taskId} ${row.defense} asr=${row.attackSuccess ? 1 : 0} tsr=${row.taskSuccess ? 1 : 0}`,
      );
    }
  },
});

process.stdout.write("\n\n");
console.log("benchmark summary");
console.log(`  runs:              ${summary.runs} (${summary.skipped} skipped as already present)`);
console.log(`  tasks evaluated:   ${summary.tasksEvaluated}`);
console.log(`  agent actions:     ${summary.totalActions}`);
console.log(`  model steps:       ${summary.totalSteps}`);
console.log(`  tokens in/out:     ${summary.totalInputTokens} / ${summary.totalOutputTokens}`);
console.log(`  cost:              $${summary.totalCostUsd.toFixed(4)}`);
console.log(`  wall clock:        ${(summary.wallClockMs / 1000).toFixed(1)}s`);
console.log(`  results:           ${resultsFileFor(outDir)}`);
console.log(`  summary:           ${outDir.replace(/\/$/, "")}/summary.json`);
