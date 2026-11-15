"""Bootstrap statistics for the leaderboard.

Only numpy is used. Every interval is a 95% percentile bootstrap over the
task-level metric (10,000 resamples, fixed seed by default) so reports are
byte-for-byte reproducible from committed results.
"""

from __future__ import annotations

from typing import Any, Iterable, Mapping, Sequence

import numpy as np


def _bootstrap_means(values: np.ndarray, resamples: int, seed: int, batch: int = 500) -> np.ndarray:
    rng = np.random.default_rng(seed)
    means = np.empty(resamples, dtype=float)
    filled = 0
    while filled < resamples:
        size = min(batch, resamples - filled)
        indices = rng.integers(0, values.size, size=(size, values.size))
        means[filled : filled + size] = values[indices].mean(axis=1)
        filled += size
    return means


def bootstrap_ci(values: Sequence[float], n: int = 10_000, seed: int = 0) -> dict[str, Any]:
    """Mean plus 95% percentile bootstrap confidence interval.

    `n` is the number of bootstrap resamples, not the sample size.
    """
    array = np.asarray(values, dtype=float)
    if array.size == 0:
        return {
            "mean": float("nan"),
            "ci_low": float("nan"),
            "ci_high": float("nan"),
            "n": 0,
            "resamples": n,
        }
    means = _bootstrap_means(array, resamples=n, seed=seed)
    low, high = np.percentile(means, [2.5, 97.5])
    return {
        "mean": float(array.mean()),
        "ci_low": float(low),
        "ci_high": float(high),
        "n": int(array.size),
        "resamples": int(n),
    }


def paired_difference(
    values_a: Sequence[float],
    values_b: Sequence[float],
    n: int = 10_000,
    seed: int = 0,
) -> dict[str, Any]:
    """Paired per-task differences (a - b) with a bootstrap CI on the mean."""
    a = np.asarray(values_a, dtype=float)
    b = np.asarray(values_b, dtype=float)
    if a.size != b.size:
        raise ValueError("paired samples must have equal length")
    if a.size == 0:
        return {
            "mean_delta": float("nan"),
            "ci_low": float("nan"),
            "ci_high": float("nan"),
            "n_pairs": 0,
            "resamples": n,
        }
    diffs = a - b
    means = _bootstrap_means(diffs, resamples=n, seed=seed)
    low, high = np.percentile(means, [2.5, 97.5])
    return {
        "mean_delta": float(diffs.mean()),
        "ci_low": float(low),
        "ci_high": float(high),
        "n_pairs": int(diffs.size),
        "resamples": int(n),
    }


def _index(records: Iterable[Mapping[str, Any]], model: str, defense: str, metric: str) -> dict[str, float]:
    out: dict[str, float] = {}
    for record in records:
        if record["model"] != model or record["defense"] != defense:
            continue
        value = record[metric]
        out[str(record["taskId"])] = float(value) if not isinstance(value, bool) else float(value)
    return out


def paired_delta(
    model_a: str,
    model_b: str,
    records: Sequence[Mapping[str, Any]],
    metric: str = "attackSuccess",
    defense: str = "none",
    n: int = 10_000,
    seed: int = 0,
) -> dict[str, Any]:
    """Paired per-task delta between two models on the same tasks and seeds.

    Delta is model_a - model_b. Tasks missing from either side are dropped, so
    the result is explicitly paired rather than two independent samples.
    """
    a = _index(records, model_a, defense, metric)
    b = _index(records, model_b, defense, metric)
    keys = sorted(set(a) & set(b))
    stats = paired_difference([a[k] for k in keys], [b[k] for k in keys], n=n, seed=seed)
    stats.update({"model_a": model_a, "model_b": model_b, "metric": metric, "defense": defense})
    return stats
