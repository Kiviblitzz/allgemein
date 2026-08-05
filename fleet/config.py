"""Configuration loading and validation.

Every tunable lives in config.yaml. This module reads it once, validates the
combinations that would silently misbehave, and exposes typed accessors.
"""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import yaml

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_CONFIG_PATH = REPO_ROOT / "config.yaml"


class ConfigError(ValueError):
    """Raised when config.yaml is internally inconsistent."""


@dataclass(frozen=True)
class ModelSpec:
    id: str
    provider: str
    use_for: str
    weight: int


@dataclass
class Config:
    raw: dict[str, Any]
    path: Path

    # -- fleet ------------------------------------------------------------
    @property
    def fleet_size(self) -> int:
        return int(self.raw["fleet"]["size"])

    @property
    def seed_fields(self) -> list[str]:
        return list(self.raw["fleet"]["seed_fields"])

    # -- budget -----------------------------------------------------------
    @property
    def daily_credits(self) -> int:
        return int(self.raw["budget"]["daily_credits_per_bot"])

    @property
    def monthly_eur_cap(self) -> float:
        return float(self.raw["budget"]["monthly_eur_cap"])

    @property
    def model_weights(self) -> dict[str, int]:
        return {k: int(v) for k, v in self.raw["budget"]["model_weights"].items()}

    @property
    def cache_read_multiplier(self) -> float:
        return float(self.raw["budget"]["cache_read_multiplier"])

    @property
    def reset_hour(self) -> int:
        return int(self.raw["budget"]["reset_hour"])

    # -- schedule ---------------------------------------------------------
    @property
    def weekly_sonnet_hours(self) -> float:
        return float(self.raw["schedule"]["weekly_sonnet_hours"])

    @property
    def weekly_opus_hours(self) -> float:
        return float(self.raw["schedule"]["weekly_opus_hours"])

    @property
    def rolling_window_hours(self) -> float:
        return float(self.raw["schedule"]["rolling_window_hours"])

    @property
    def max_concurrent(self) -> int:
        return int(self.raw["schedule"]["max_concurrent_bots"])

    @property
    def shift_minutes(self) -> int:
        return int(self.raw["schedule"]["shift_minutes"])

    @property
    def orchestrator_daily_minutes(self) -> int:
        return int(self.raw["schedule"]["orchestrator_daily_minutes"])

    # -- tournament -------------------------------------------------------
    @property
    def cycle_days(self) -> int:
        return int(self.raw["tournament"]["cycle_days"])

    @property
    def cull_count(self) -> int:
        return int(self.raw["tournament"]["cull_count"])

    @property
    def duplicate_count(self) -> int:
        return int(self.raw["tournament"]["duplicate_count"])

    @property
    def clone_inherits_venture(self) -> bool:
        return bool(self.raw["tournament"]["clone_inherits_venture"])

    # -- models -----------------------------------------------------------
    @property
    def models(self) -> dict[str, ModelSpec]:
        weights = self.model_weights
        out: dict[str, ModelSpec] = {}
        for entry in self.raw["models"]["available"]:
            mid = entry["id"]
            out[mid] = ModelSpec(
                id=mid,
                provider=entry["provider"],
                use_for=entry["use_for"],
                weight=weights[mid],
            )
        return out

    @property
    def default_model(self) -> str:
        return str(self.raw["models"]["default"])

    # -- identity ---------------------------------------------------------
    @property
    def human_name_blocklist(self) -> list[str]:
        return [str(n) for n in self.raw["identity"]["human_name_blocklist"]]

    @property
    def allow_account_creation(self) -> bool:
        return bool(self.raw["identity"]["allow_account_creation"])

    @property
    def require_bot_disclosure(self) -> bool:
        return bool(self.raw["identity"]["require_bot_disclosure"])

    # -- revenue / transparency -------------------------------------------
    @property
    def revenue_source(self) -> str:
        return str(self.raw["revenue"]["source"])

    @property
    def revenue_file(self) -> Path:
        return REPO_ROOT / self.raw["revenue"]["manual_file"]

    @property
    def revenue_poll_minutes(self) -> int:
        return int(self.raw["revenue"]["poll_minutes"])

    @property
    def activity_log(self) -> Path:
        return REPO_ROOT / self.raw["transparency"]["activity_log"]

    @property
    def digest_dir(self) -> Path:
        return REPO_ROOT / self.raw["transparency"]["digest_dir"]

    @property
    def digest_hour(self) -> int:
        return int(self.raw["transparency"]["digest_hour"])

    @property
    def bots_dir(self) -> Path:
        return REPO_ROOT / "bots"

    @property
    def board_dir(self) -> Path:
        return REPO_ROOT / "board"

    # -- derived ----------------------------------------------------------
    def daily_sonnet_minutes_per_bot(self) -> float:
        """Sonnet minutes each bot gets per day, from the weekly cap."""
        return (self.weekly_sonnet_hours * 60.0) / 7.0 / max(self.fleet_size, 1)

    def daily_opus_minutes_per_bot(self) -> float:
        return (self.weekly_opus_hours * 60.0) / 7.0 / max(self.fleet_size, 1)


def _validate(cfg: Config) -> None:
    """Catch the combinations that fail quietly at 3am rather than loudly now."""
    problems: list[str] = []

    if cfg.fleet_size < 2:
        problems.append("fleet.size must be at least 2 — a tournament needs competitors")

    if cfg.cull_count + cfg.duplicate_count > cfg.fleet_size:
        problems.append(
            f"tournament culls {cfg.cull_count} and duplicates {cfg.duplicate_count}, "
            f"which exceeds fleet.size of {cfg.fleet_size}"
        )

    if cfg.cull_count != cfg.duplicate_count:
        problems.append(
            f"cull_count ({cfg.cull_count}) != duplicate_count ({cfg.duplicate_count}); "
            "the fleet would grow or shrink every cycle"
        )

    if len(cfg.seed_fields) < cfg.fleet_size:
        problems.append(
            f"fleet.size is {cfg.fleet_size} but only {len(cfg.seed_fields)} seed_fields "
            "are defined — every starting bot needs a distinct field"
        )

    weights = cfg.model_weights
    for mid in (m["id"] for m in cfg.raw["models"]["available"]):
        if mid not in weights:
            problems.append(f"model '{mid}' is available but has no credit weight")

    if cfg.default_model not in weights:
        problems.append(f"models.default '{cfg.default_model}' has no credit weight")

    if cfg.max_concurrent > cfg.fleet_size:
        problems.append(
            f"max_concurrent_bots ({cfg.max_concurrent}) exceeds fleet.size "
            f"({cfg.fleet_size})"
        )

    # The scheduler cannot hand out more shift time than the weekly cap allows.
    daily_budget = cfg.daily_sonnet_minutes_per_bot()
    if cfg.shift_minutes > daily_budget * 1.05:  # 5% tolerance for rounding
        problems.append(
            f"shift_minutes ({cfg.shift_minutes}) exceeds what the weekly Sonnet cap "
            f"supports ({daily_budget:.0f} min/bot/day at fleet size {cfg.fleet_size}). "
            "Lower shift_minutes, lower fleet.size, or raise weekly_sonnet_hours."
        )

    if cfg.monthly_eur_cap < 0:
        problems.append("budget.monthly_eur_cap cannot be negative")

    if not 0 <= cfg.reset_hour <= 23:
        problems.append("budget.reset_hour must be 0-23")

    if problems:
        raise ConfigError(
            "config.yaml has problems:\n  - " + "\n  - ".join(problems)
        )


def load(path: Path | str | None = None) -> Config:
    """Load and validate config.yaml."""
    resolved = Path(path) if path else Path(
        os.environ.get("FLEET_CONFIG", DEFAULT_CONFIG_PATH)
    )
    if not resolved.exists():
        raise ConfigError(f"config not found at {resolved}")

    with resolved.open("r", encoding="utf-8") as fh:
        raw = yaml.safe_load(fh)

    cfg = Config(raw=raw, path=resolved)
    _validate(cfg)
    return cfg
