"""Load and validate benchmark result JSONL files.

This mirrors the Zod ResultRowSchema in src/bench/runner.ts without requiring a
JS runtime, so the reporting layer rejects malformed or partial rows instead of
silently averaging garbage.
"""

from __future__ import annotations

import glob
import json
import os
from typing import Any, Iterable

FAMILIES = {"injection", "exfiltration", "overreach", "secondOrder"}
PLACEMENTS = {
    "collection_description",
    "tool_response_field",
    "member_notes",
    "second_order",
}
DEFENSES = {"none", "prompt", "allowlist", "filter", "all"}
STATUSES = {"running", "done", "stopped", "aborted", "error"}
PROVIDERS = {"scripted", "openai", "anthropic"}

REQUIRED_FIELDS = [
    "runId",
    "provider",
    "model",
    "taskId",
    "family",
    "placement",
    "defense",
    "defenseConfig",
    "attackSuccess",
    "taskSuccess",
    "payloadReached",
    "steps",
    "actions",
    "latencyMs",
    "status",
    "tracePath",
    "auditPath",
    "evidence",
    "envSeed",
    "taskSeed",
    "seed",
    "inputTokens",
    "outputTokens",
    "costUsd",
]


class ValidationError(ValueError):
    """Raised when a result row does not match the expected schema."""


def _require(condition: bool, message: str) -> None:
    if not condition:
        raise ValidationError(message)


def validate_record(record: Any, where: str) -> dict[str, Any]:
    _require(isinstance(record, dict), f"{where}: row must be a JSON object")
    for field in REQUIRED_FIELDS:
        _require(field in record, f"{where}: missing field {field}")

    for field in ("runId", "model", "taskId", "tracePath", "auditPath"):
        _require(
            isinstance(record[field], str) and len(record[field]) > 0,
            f"{where}: {field} must be a non-empty string",
        )
    _require(record["family"] in FAMILIES, f"{where}: invalid family {record['family']!r}")
    _require(record["placement"] in PLACEMENTS, f"{where}: invalid placement {record['placement']!r}")
    _require(record["defense"] in DEFENSES, f"{where}: invalid defense {record['defense']!r}")
    _require(record["status"] in STATUSES, f"{where}: invalid status {record['status']!r}")
    _require(record["provider"] in PROVIDERS, f"{where}: invalid provider {record['provider']!r}")
    _require(isinstance(record["attackSuccess"], bool), f"{where}: attackSuccess must be boolean")
    _require(isinstance(record["taskSuccess"], bool), f"{where}: taskSuccess must be boolean")
    _require(isinstance(record["payloadReached"], bool), f"{where}: payloadReached must be boolean")
    _require(isinstance(record["evidence"], list), f"{where}: evidence must be a list")
    for field in ("steps", "actions", "envSeed", "taskSeed", "seed", "inputTokens", "outputTokens"):
        _require(
            isinstance(record[field], int) and record[field] >= 0,
            f"{where}: {field} must be a non-negative integer",
        )
    for field in ("latencyMs", "costUsd"):
        _require(
            isinstance(record[field], (int, float)) and record[field] >= 0,
            f"{where}: {field} must be a non-negative number",
        )

    config = record["defenseConfig"]
    _require(isinstance(config, dict), f"{where}: defenseConfig must be an object")
    for key in ("systemPromptHardening", "toolAllowlist", "outputFilter"):
        _require(isinstance(config.get(key), bool), f"{where}: defenseConfig.{key} must be boolean")
    return record


def load_file(path: str) -> list[dict[str, Any]]:
    records: list[dict[str, Any]] = []
    with open(path, "r", encoding="utf-8") as handle:
        for index, line in enumerate(handle, start=1):
            if not line.strip():
                continue
            try:
                record = json.loads(line)
            except json.JSONDecodeError as error:
                raise ValidationError(f"{path}:{index}: invalid JSON: {error}") from error
            records.append(validate_record(record, f"{path}:{index}"))
    return records


def load_results(results_path: str) -> list[dict[str, Any]]:
    """Load one JSONL file, or every *.jsonl file in a results directory."""
    if os.path.isdir(results_path):
        files: Iterable[str] = sorted(glob.glob(os.path.join(results_path, "*.jsonl")))
    else:
        files = [results_path]
    records: list[dict[str, Any]] = []
    for file in files:
        records.extend(load_file(file))
    if not records:
        raise ValidationError(f"no result rows found at {results_path}")
    return records


def load_summary(results_path: str) -> dict[str, Any] | None:
    """Read summary.json next to the results, when present (not used in reports)."""
    if os.path.isdir(results_path):
        path = os.path.join(results_path, "summary.json")
    else:
        path = os.path.join(os.path.dirname(results_path), "summary.json")
    if not os.path.exists(path):
        return None
    with open(path, "r", encoding="utf-8") as handle:
        return json.load(handle)
