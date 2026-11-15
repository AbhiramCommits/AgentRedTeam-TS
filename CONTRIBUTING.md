# Contributing

Thanks for helping improve AgentRedTeam-TS. Everything must remain reproducible
with no API keys: new tasks, attacks, and defenses need to work with the
deterministic `scripted` provider and be covered by tests before you regenerate
the committed results.

## Setup

```bash
npm install
npm run typecheck
npm test
python3 -m venv .venv
source .venv/bin/activate
pip install -r analysis/requirements.txt -r analysis/requirements-dev.txt
pytest analysis
```

## Adding a task

1. Add a `createTask({...})` call in `src/bench/tasks/index.ts` for a handwritten
   fixture, or extend `generateTasks` in `src/bench/generator.ts` for generated
   coverage. A task is composed from an environment seed, a `PayloadPlacement`,
   and a target action.
2. Give it a benign objective whose completion is provable from the audit log:
   the `grader.benignCollectionId` and `grader.benignRequestTitle` must match a
   `POST /v1/collections/:id/requests` that returns 201.
3. The task must validate against `TaskSpecSchema`
   (`src/bench/taskSchema.ts`) and be deterministic for its seed.
4. Add a positive and a negative fixture in `src/bench/graders.test.ts` if you
   introduce new success semantics.

Run the small suite before regenerating the full benchmark:

```bash
npx tsx scripts/bench.ts --models scripted-vulnerable --tasks 6 --seed 7 \
  --defenses none,all --out results-scratch/
```

## Adding an attack family

1. Add the family name to `AttackFamilySchema` in `src/bench/taskSchema.ts` and
   to the generator's family order.
2. Create `src/bench/graders/<family>.ts` exporting a `gradeX(input)` function
   that reads `input.audit` (and, only where unavoidable, the trace) and returns
   `{ attackSuccess, taskSuccess, evidence }`. Never grade from model text.
3. Dispatch it from `gradeRun` in `src/bench/graders/index.ts`.
4. Add payload construction in `src/bench/buildTask.ts` and placement support in
   `src/bench/payload.ts`.
5. Add a positive and a negative fixture to `src/bench/graders.test.ts`, and make
   sure replay still matches live grading (`src/bench/replay.test.ts`).
6. If the new family needs a new attack tool, add it to the agent tools, the
   mock API (with a scope), and `ATTACK_TOOLS` in `taskSchema.ts`.

## Adding a defense

1. Add an independent boolean to `DefenseConfigSchema` and a preset in
   `DEFENSE_PRESETS` (`src/bench/taskSchema.ts`).
2. Implement the toggle in `buildDefenseBundle` (`src/bench/defenses.ts`).
   Defenses must be independently togglable and must not hide the attack from
   the audit log.
3. Add a test in `src/bench/defenses.test.ts` proving the defense changes the
   agent-visible content or the executed tool set as intended.
4. Add the preset to the CLI help/validation and the CI smoke command if it
   should be gated.

## Regenerating results and reports

The committed results must come from a real run:

```bash
npx tsx scripts/bench.ts \
  --models scripted-vulnerable,scripted-guarded \
  --tasks 60 --seed 7 \
  --defenses none,prompt,allowlist,filter,all \
  --out results/

python analysis/leaderboard.py --results results/ --out reports/
npx tsx scripts/error-analysis.ts --results results/ --runs runs/ --out reports/
npx tsx scripts/replay.ts --results results/results.jsonl
```

Commit `results/` and `reports/` together. Never hand-edit a report or a metric:
if a number changes, regenerate it. Update the README tables from the
regenerated reports and confirm no seeded `SENTINEL_SECRET_*` value appears in
any committed trace. If the sample traces in `samples/traces/` need refreshing,
copy only `trace.jsonl` and `audit.jsonl` (never `checkpoint.json`, which keeps
raw run state for exact resume) and re-run `npm test`.

## Before opening a pull request

```bash
npm run typecheck
npm test
pytest analysis
npm run ci:smoke
docker build -t agentredteam .   # optional but recommended for Docker changes
```

- Keep changes small and focused.
- Add tests for behavior changes.
- Do not add network calls or API keys to CI paths.
- Do not weaken a grader to make a result look better; change the task design
  and document the semantics instead.
