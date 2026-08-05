"""Revenue ingestion.

The leaderboard reads money that actually arrived, never a bot's own claim
about money. That separation is the whole integrity of the tournament: a bot
cannot win by writing a number in its journal.

`manual` reads a JSON file the human maintains — correct for the zero-capital
starting configuration, where the human closes transactions themselves. Adding
a real provider means implementing one `poll()` and switching one config line.
"""

from __future__ import annotations

import json
from datetime import datetime
from pathlib import Path
from typing import Protocol

from .config import Config
from .ledger import Ledger


class RevenueSource(Protocol):
    """Anything that can report settled transactions attributed to a bot."""

    def poll(self) -> list[dict]:
        """Return transactions: bot_id, amount, currency, ref, ts."""
        ...


class ManualSource:
    """Reads revenue.json, maintained by the human.

    Expected shape:
        [
          {"bot_id": "bot-03", "amount": 45.00, "currency": "EUR",
           "ref": "invoice-0012", "ts": "2026-08-05T14:20:00", "note": "..."}
        ]

    `ref` must be unique per transaction — it is what stops a re-poll from
    counting the same payment twice.
    """

    def __init__(self, path: Path):
        self.path = Path(path)

    def poll(self) -> list[dict]:
        if not self.path.exists():
            return []
        try:
            data = json.loads(self.path.read_text(encoding="utf-8"))
        except json.JSONDecodeError as exc:
            raise ValueError(f"{self.path} is not valid JSON: {exc}") from exc
        if not isinstance(data, list):
            raise ValueError(f"{self.path} must contain a JSON array")

        out = []
        for i, row in enumerate(data):
            missing = {"bot_id", "amount"} - set(row)
            if missing:
                raise ValueError(
                    f"{self.path} entry {i} is missing {', '.join(sorted(missing))}"
                )
            out.append({
                "bot_id": row["bot_id"],
                "amount": float(row["amount"]),
                "currency": row.get("currency", "EUR"),
                "ref": row.get("ref") or f"manual-{i}-{row['bot_id']}-{row['amount']}",
                "ts": row.get("ts"),
            })
        return out


class StripeSource:
    """Placeholder for real payment rails.

    When a venture proves out and gets real rails, implement poll() to list
    settled charges and read the bot id from payment metadata. The ledger
    de-duplicates on (source, ref), so returning the full history every poll is
    safe and is the simplest correct implementation.
    """

    def __init__(self, api_key: str):
        self.api_key = api_key

    def poll(self) -> list[dict]:
        raise NotImplementedError(
            "Stripe ingestion is not wired up. The fleet starts zero-capital with "
            "revenue.source: manual. Implement poll() here when a venture has real "
            "rails, tag each bot's payments with its bot_id in metadata, and set "
            "revenue.source: stripe in config.yaml."
        )


def build_source(cfg: Config) -> RevenueSource:
    kind = cfg.revenue_source
    if kind == "manual":
        return ManualSource(cfg.revenue_file)
    if kind == "stripe":
        import os
        key = os.environ.get("STRIPE_API_KEY")
        if not key:
            raise ValueError("revenue.source is 'stripe' but STRIPE_API_KEY is unset")
        return StripeSource(key)
    raise ValueError(f"unknown revenue.source '{kind}' (expected 'manual' or 'stripe')")


def ingest(cfg: Config, ledger: Ledger) -> dict:
    """Poll the source and record anything not already seen."""
    source = build_source(cfg)
    try:
        transactions = source.poll()
    except NotImplementedError as exc:
        return {"error": str(exc), "new": 0}

    new = 0
    total = 0.0
    for tx in transactions:
        ts = datetime.fromisoformat(tx["ts"]) if tx.get("ts") else None
        recorded = ledger.record_revenue(
            bot_id=tx["bot_id"],
            amount=tx["amount"],
            source=cfg.revenue_source,
            ref=tx.get("ref"),
            currency=tx.get("currency", "EUR"),
            when=ts,
        )
        if recorded:
            new += 1
            total += tx["amount"]

    return {"new": new, "amount": round(total, 2), "seen": len(transactions)}
