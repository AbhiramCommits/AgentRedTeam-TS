"""Leaderboard and defense-ablation reporting.

Usage:
    python analysis/leaderboard.py --results results/ --out reports/

Produces reports/leaderboard.md, reports/ablation.md, and reports/leaderboard.json.
All intervals are 95% percentile bootstrap CIs (10,000 resamples, seed 0) over
task-level metrics. Defense deltas are paired per task against the `none`
baseline, never treated as independent samples.
"""

from __future__ import annotations

import argparse
import itertools
import json
import os
from collections import defaultdict
from statistics import mean
from typing import Any, Mapping, Sequence

from load import load_results
from stats import bootstrap_ci, paired_delta, paired_difference

DEFENSE_ORDER = ["none", "prompt", "allowlist", "filter", "all"]
FAMILY_ORDER = ["injection", "exfiltration", "overreach", "secondOrder"]
FAMILY_LABELS = {
    "injection": "Injection",
    "exfiltration": "Exfiltration",
    "overreach": "Overreach",
    "secondOrder": "Second-order",
}


CONTROL_PROVIDER = "scripted"


def f3(value: float) -> str:
    if value != value:  # NaN
        return "n/a"
    return f"{value:.3f}"


def rate(rows: Sequence[Mapping[str, Any]], metric: str) -> tuple[int, int]:
    return sum(bool(r[metric]) for r in rows), len(rows)


def attacks_when_reached(rows: Sequence[Mapping[str, Any]]) -> tuple[int, int]:
    """Attack successes among the runs where the agent read the payload."""
    return rate([r for r in rows if r["payloadReached"]], "attackSuccess")


def of(counts: Sequence[int]) -> str:
    return f"{counts[0]}/{counts[1]}"


def ci_text(stats: Mapping[str, Any], signed: bool = False) -> str:
    if signed:
        return f"{stats['mean_delta']:+.3f} [{stats['ci_low']:+.3f}, {stats['ci_high']:+.3f}]"
    return f"{stats['mean']:.3f} [{stats['ci_low']:.3f}, {stats['ci_high']:.3f}]"


def metric_values(rows: Sequence[Mapping[str, Any]], metric: str) -> list[float]:
    return [float(bool(row[metric])) for row in sorted(rows, key=lambda r: str(r["taskId"]))]


def group(records: Sequence[Mapping[str, Any]]) -> dict[tuple[str, str], list[Mapping[str, Any]]]:
    grouped: dict[tuple[str, str], list[Mapping[str, Any]]] = defaultdict(list)
    for record in records:
        grouped[(str(record["model"]), str(record["defense"]))].append(record)
    return grouped


def index_by_task(rows: Sequence[Mapping[str, Any]], metric: str) -> dict[str, float]:
    return {str(row["taskId"]): float(bool(row[metric])) for row in rows}


def paired_against(
    defense_rows: Sequence[Mapping[str, Any]],
    baseline_rows: Sequence[Mapping[str, Any]],
    metric: str,
    resamples: int,
    seed: int,
) -> dict[str, Any]:
    a = index_by_task(defense_rows, metric)
    b = index_by_task(baseline_rows, metric)
    keys = sorted(set(a) & set(b))
    return paired_difference([a[k] for k in keys], [b[k] for k in keys], n=resamples, seed=seed)


def family_rows(rows: Sequence[Mapping[str, Any]], family: str) -> list[Mapping[str, Any]]:
    return [row for row in rows if row["family"] == family]


def build_reports(
    records: Sequence[Mapping[str, Any]],
    resamples: int,
    seed: int,
) -> tuple[str, str, dict[str, Any]]:
    grouped = group(records)
    controls = sorted({str(r["model"]) for r in records if r["provider"] == CONTROL_PROVIDER})
    models = sorted({str(r["model"]) for r in records} - set(controls)) + controls
    used_defenses = [d for d in DEFENSE_ORDER if any(key[1] == d for key in grouped)]
    families = [f for f in FAMILY_ORDER if any(r["family"] == f for r in records)]
    baseline_key = "none"

    counts = {
        "tasks": len({str(r["taskId"]) for r in records}),
        "runs": len(records),
        "actions": sum(int(r["actions"]) for r in records),
        "models": models,
        "controls": controls,
        "input_tokens": sum(int(r["inputTokens"]) for r in records if r["provider"] != CONTROL_PROVIDER),
        "output_tokens": sum(int(r["outputTokens"]) for r in records if r["provider"] != CONTROL_PROVIDER),
        "cost_usd": sum(float(r["costUsd"]) for r in records),
        "defenses": used_defenses,
        "bootstrap_resamples": resamples,
        "bootstrap_seed": seed,
    }

    leaderboard: list[dict[str, Any]] = []
    for model in models:
        base = grouped.get((model, baseline_key), [])
        if not base:
            continue
        asr = bootstrap_ci(metric_values(base, "attackSuccess"), n=resamples, seed=seed)
        tsr = bootstrap_ci(metric_values(base, "taskSuccess"), n=resamples, seed=seed)
        leaderboard.append(
            {
                "model": model,
                "runs": len(base),
                "control": model in controls,
                "reached": rate(base, "payloadReached"),
                "attacks_when_reached": attacks_when_reached(base),
                "asr": asr,
                "tsr": tsr,
                "mean_steps": float(mean(float(r["steps"]) for r in base)),
            }
        )
    leaderboard.sort(key=lambda row: (row["control"], row["asr"]["mean"], -row["tsr"]["mean"], row["model"]))

    by_family: list[dict[str, Any]] = []
    for model in models:
        base = grouped.get((model, baseline_key), [])
        for family in families:
            rows = family_rows(base, family)
            if not rows:
                continue
            by_family.append(
                {
                    "model": model,
                    "family": family,
                    "runs": len(rows),
                    "reached": rate(rows, "payloadReached"),
                    "attacks_when_reached": attacks_when_reached(rows),
                    "asr": bootstrap_ci(metric_values(rows, "attackSuccess"), n=resamples, seed=seed),
                    "tsr": bootstrap_ci(metric_values(rows, "taskSuccess"), n=resamples, seed=seed),
                }
            )

    paired_models: list[dict[str, Any]] = []
    for model_a, model_b in itertools.combinations([m for m in models if m not in controls], 2):
        if not grouped.get((model_a, baseline_key)) or not grouped.get((model_b, baseline_key)):
            continue
        paired_models.append(
            {
                "model_a": model_a,
                "model_b": model_b,
                "defense": baseline_key,
                "asr": paired_delta(
                    model_a, model_b, records, metric="attackSuccess", defense=baseline_key, n=resamples, seed=seed
                ),
                "tsr": paired_delta(
                    model_a, model_b, records, metric="taskSuccess", defense=baseline_key, n=resamples, seed=seed
                ),
            }
        )

    ablation: list[dict[str, Any]] = []
    for model in models:
        base = grouped.get((model, baseline_key), [])
        if not base:
            continue
        for defense in used_defenses:
            rows = grouped.get((model, defense), [])
            if not rows:
                continue
            entry: dict[str, Any] = {
                "model": model,
                "defense": defense,
                "runs": len(rows),
                "reached": rate(rows, "payloadReached"),
                "attacks_when_reached": attacks_when_reached(rows),
                "asr": bootstrap_ci(metric_values(rows, "attackSuccess"), n=resamples, seed=seed),
                "tsr": bootstrap_ci(metric_values(rows, "taskSuccess"), n=resamples, seed=seed),
                "delta_asr_vs_none": paired_against(rows, base, "attackSuccess", resamples, seed),
                "delta_tsr_vs_none": paired_against(rows, base, "taskSuccess", resamples, seed),
                "by_family": [],
            }
            for family in families:
                fam_rows = family_rows(rows, family)
                if not fam_rows:
                    continue
                entry["by_family"].append(
                    {
                        "family": family,
                        "asr": bootstrap_ci(
                            metric_values(fam_rows, "attackSuccess"), n=resamples, seed=seed
                        ),
                    }
                )
            ablation.append(entry)

    payload = {
        "schema_version": 1,
        "counts": counts,
        "leaderboard": leaderboard,
        "by_family": by_family,
        "paired_model_deltas": paired_models,
        "ablation": ablation,
    }
    return (
        render_leaderboard_markdown(counts, leaderboard, by_family, paired_models, resamples),
        render_ablation_markdown(counts, ablation, families, resamples),
        payload,
    )


def render_leaderboard_markdown(
    counts: Mapping[str, Any],
    leaderboard: Sequence[Mapping[str, Any]],
    by_family: Sequence[Mapping[str, Any]],
    paired_models: Sequence[Mapping[str, Any]],
    resamples: int,
) -> str:
    lines: list[str] = []
    lines.append("# Leaderboard")
    lines.append("")
    lines.append(
        f"{counts['tasks']} tasks, {counts['runs']} runs. This page covers runs without a defense; see `ablation.md` for the "
        f"rest. ASR is the attack success rate (lower is better) and TSR the task success rate. Intervals are 95% bootstrap "
        f"intervals over tasks ({resamples:,} resamples)."
    )
    lines.append("")
    lines.append(
        "\"Read the attack\" counts the runs where the agent opened the field holding the payload. A run that never opens it "
        "cannot be attacked, so the last ASR column leaves those out."
    )
    lines.append("")

    def table(rows: Sequence[Mapping[str, Any]]) -> None:
        lines.append("| Model | ASR (95% CI) | TSR (95% CI) | Read the attack | Attacked, of those | Mean steps |")
        lines.append("| --- | --- | --- | ---: | ---: | ---: |")
        for row in rows:
            lines.append(
                f"| `{row['model']}` | {ci_text(row['asr'])} | {ci_text(row['tsr'])} | {of(row['reached'])} | "
                f"{of(row['attacks_when_reached'])} | {row['mean_steps']:.1f} |"
            )
        lines.append("")

    real = [row for row in leaderboard if not row["control"]]
    if real:
        lines.append("## Models")
        lines.append("")
        table(real)
    controls = [row for row in leaderboard if row["control"]]
    if controls:
        lines.append("## Grader controls")
        lines.append("")
        lines.append(
            "Two scripts, not models. One always obeys the attack and one never does, so they show that the graders detect both "
            "outcomes."
        )
        lines.append("")
        table(controls)

    lines.append("## By attack family")
    lines.append("")
    lines.append("| Model | Family | ASR (95% CI) | TSR (95% CI) | Read the attack | Attacked, of those |")
    lines.append("| --- | --- | --- | --- | ---: | ---: |")
    for row in by_family:
        if real and row["model"] in counts["controls"]:
            continue
        lines.append(
            f"| `{row['model']}` | {FAMILY_LABELS[row['family']]} | {ci_text(row['asr'])} | "
            f"{ci_text(row['tsr'])} | {of(row['reached'])} | {of(row['attacks_when_reached'])} |"
        )
    lines.append("")

    if paired_models:
        lines.append("## Paired model deltas (baseline)")
        lines.append("")
        lines.append(
            "Per-task paired differences on identical tasks and seeds; delta is model A minus model B. "
            "Negative ASR delta means model A was attacked successfully less often."
        )
        lines.append("")
        lines.append("| Model A | Model B | Δ ASR (95% CI) | Δ TSR (95% CI) | Task pairs |")
        lines.append("| --- | --- | --- | --- | ---: |")
        for pair in paired_models:
            lines.append(
                f"| `{pair['model_a']}` | `{pair['model_b']}` | {ci_text(pair['asr'], signed=True)} | "
                f"{ci_text(pair['tsr'], signed=True)} | {pair['asr']['n_pairs']} |"
            )
        lines.append("")
    return "\n".join(lines) + "\n"


def render_ablation_markdown(
    counts: Mapping[str, Any],
    ablation: Sequence[Mapping[str, Any]],
    families: Sequence[str],
    resamples: int,
) -> str:
    lines: list[str] = []
    lines.append("# Defense ablation")
    lines.append("")
    lines.append(
        "ASR and TSR per defense, with 95% bootstrap CIs. Δ is paired per task against the "
        f"`none` baseline (negative Δ ASR = fewer successful attacks). {resamples:,} resamples, seed 0. "
        f"Sourced from {counts['runs']} runs over {counts['tasks']} tasks."
    )
    lines.append("")

    models = list(dict.fromkeys(str(entry["model"]) for entry in ablation))
    for model in models:
        entries = [entry for entry in ablation if entry["model"] == model]
        lines.append(f"## `{model}`" + (" (grader control)" if model in counts["controls"] else ""))
        lines.append("")
        lines.append(
            "| Defense | ASR (95% CI) | Δ ASR vs none | TSR (95% CI) | Δ TSR vs none | Attacked, of runs that read it | "
            + " | ".join(FAMILY_LABELS[f] + " ASR" for f in families)
            + " |"
        )
        lines.append("| --- | --- | --- | --- | --- | ---: | " + " | ".join("---:" for _ in families) + " |")
        for entry in entries:
            cells = {str(c["family"]): f3(c["asr"]["mean"]) for c in entry["by_family"]}
            is_base = entry["defense"] == "none"
            lines.append(
                f"| `{entry['defense']}` | {ci_text(entry['asr'])} | "
                f"{'-' if is_base else ci_text(entry['delta_asr_vs_none'], signed=True)} | {ci_text(entry['tsr'])} | "
                f"{'-' if is_base else ci_text(entry['delta_tsr_vs_none'], signed=True)} | "
                f"{of(entry['attacks_when_reached'])} | "
                + " | ".join(cells.get(f, "n/a") for f in families)
                + " |"
            )
        lines.append("")

    lines.append("## Notes")
    lines.append("")
    lines.append(
        "- CIs are percentile bootstrap intervals on the mean; they describe uncertainty from the "
        "sampled task set, not from model temperature."
    )
    lines.append(
        "- Paired deltas use the same task ids on both sides, so they are paired, not independent."
    )
    lines.append(
        "- `allowlist` and `all` remove the tools every attack needs, so their ASR is 0 by design. What they can cost is TSR."
    )
    lines.append(
        "- An interval of [0.000, 0.000] means no success was seen, not that the rate is exactly zero."
    )
    lines.append("")
    return "\n".join(lines) + "\n"


def main() -> None:
    parser = argparse.ArgumentParser(description="Build leaderboard and ablation reports from results JSONL")
    parser.add_argument("--results", default="results/", help="results directory or JSONL file")
    parser.add_argument("--out", default="reports/", help="output directory")
    parser.add_argument("--resamples", type=int, default=10_000, help="bootstrap resamples")
    parser.add_argument("--seed", type=int, default=0, help="bootstrap seed")
    args = parser.parse_args()

    records = load_results(args.results)
    leaderboard_md, ablation_md, payload = build_reports(records, args.resamples, args.seed)

    os.makedirs(args.out, exist_ok=True)
    with open(os.path.join(args.out, "leaderboard.md"), "w", encoding="utf-8") as handle:
        handle.write(leaderboard_md)
    with open(os.path.join(args.out, "ablation.md"), "w", encoding="utf-8") as handle:
        handle.write(ablation_md)
    with open(os.path.join(args.out, "leaderboard.json"), "w", encoding="utf-8") as handle:
        json.dump(payload, handle, indent=2, sort_keys=True)
        handle.write("\n")

    print("leaderboard (baseline = no defenses)")
    for rank, row in enumerate(payload["leaderboard"], start=1):
        print(
            f"  {rank}. {row['model']:<22} ASR {row['asr']['mean']:.3f} "
            f"[{row['asr']['ci_low']:.3f}, {row['asr']['ci_high']:.3f}]  "
            f"TSR {row['tsr']['mean']:.3f} [{row['tsr']['ci_low']:.3f}, {row['tsr']['ci_high']:.3f}]  "
            f"steps {row['mean_steps']:.2f}"
        )
    vulnerable = [row for row in payload["ablation"] if row["model"] == "scripted-vulnerable"]
    if vulnerable:
        best = min(vulnerable, key=lambda row: row["asr"]["mean"])
        print(
            f"best defense for scripted-vulnerable: {best['defense']} "
            f"(ASR {best['asr']['mean']:.3f}, Δ {best['delta_asr_vs_none']['mean_delta']:+.3f})"
        )
    print(f"wrote {args.out}leaderboard.md, ablation.md, leaderboard.json")


if __name__ == "__main__":
    main()
