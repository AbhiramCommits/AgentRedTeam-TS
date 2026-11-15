"""Unit tests for the bootstrap statistics (pytest, numpy only)."""

from __future__ import annotations

import numpy as np

from stats import bootstrap_ci, paired_delta, paired_difference


def test_bootstrap_ci_covers_known_mean() -> None:
    values = [10.0 + (i % 7 - 3) * 0.1 for i in range(210)]
    result = bootstrap_ci(values, n=4000, seed=0)
    assert abs(result["mean"] - 10.0) < 1e-9
    assert result["ci_low"] <= 10.0 <= result["ci_high"]
    assert result["n"] == 210
    assert result["resamples"] == 4000


def test_bootstrap_ci_is_deterministic_for_seed() -> None:
    values = [float(i % 13) + (i % 3) * 0.17 for i in range(120)]
    first = bootstrap_ci(values, n=1000, seed=0)
    second = bootstrap_ci(values, n=1000, seed=0)
    assert first == second
    other = bootstrap_ci(values, n=1000, seed=1)
    assert other["ci_low"] != first["ci_low"] or other["ci_high"] != first["ci_high"]


def test_paired_delta_sign_is_correct() -> None:
    rng = np.random.default_rng(3)
    base = rng.integers(0, 2, size=80).astype(float)
    worse = base.copy()
    worse[base == 0] = 1.0  # model A attacks strictly more often
    delta = paired_difference(worse, base, n=4000, seed=0)
    assert delta["mean_delta"] > 0
    assert delta["ci_low"] >= 0

    records = [
        {"model": "a", "defense": "none", "taskId": f"t{i}", "attackSuccess": bool(worse[i])}
        for i in range(80)
    ] + [
        {"model": "b", "defense": "none", "taskId": f"t{i}", "attackSuccess": bool(base[i])}
        for i in range(80)
    ]
    named = paired_delta("a", "b", records, metric="attackSuccess", defense="none", n=4000, seed=0)
    assert named["mean_delta"] > 0
    assert named["n_pairs"] == 80


def test_ci_width_shrinks_as_n_grows() -> None:
    rng = np.random.default_rng(11)
    small = rng.binomial(1, 0.5, size=100).astype(float)
    large = rng.binomial(1, 0.5, size=8000).astype(float)
    small_ci = bootstrap_ci(small, n=2000, seed=0)
    large_ci = bootstrap_ci(large, n=2000, seed=0)
    small_width = small_ci["ci_high"] - small_ci["ci_low"]
    large_width = large_ci["ci_high"] - large_ci["ci_low"]
    assert large_width < small_width
    assert large_width < 0.1
