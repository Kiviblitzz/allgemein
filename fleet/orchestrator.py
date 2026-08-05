"""The orchestrator.

Deliberately cheap. Its hourly job — reading revenue, ranking the leaderboard,
computing deltas — is deterministic code and costs no model time at all. A
model is invoked only for the two things that need judgment: the daily digest
and the biweekly cull rationale.

That distinction is what makes the whole design affordable on a Max 5x plan.
Running an hourly model call would consume more of the weekly hour budget than
a venture bot gets for an entire day.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from pathlib import Path

from .config import Config
from .ledger import Ledger
from .revenue import ingest
from .scheduler import Scheduler
from .transparency import (
    ActivityLog,
    fallback_digest,
    gather_digest_input,
    write_digest,
)
from .venture import Fleet

STATE_FILE = "orchestrator_state.json"


@dataclass
class OrchestratorState:
    last_cull: date | None = None
    last_digest: date | None = None
    cycle: int = 0

    @classmethod
    def load(cls, path: Path) -> "OrchestratorState":
        if not path.exists():
            return cls()
        raw = json.loads(path.read_text(encoding="utf-8"))
        return cls(
            last_cull=date.fromisoformat(raw["last_cull"]) if raw.get("last_cull") else None,
            last_digest=date.fromisoformat(raw["last_digest"]) if raw.get("last_digest") else None,
            cycle=raw.get("cycle", 0),
        )

    def save(self, path: Path) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps({
            "last_cull": self.last_cull.isoformat() if self.last_cull else None,
            "last_digest": self.last_digest.isoformat() if self.last_digest else None,
            "cycle": self.cycle,
        }, indent=2), encoding="utf-8")


class Orchestrator:
    def __init__(self, cfg: Config, ledger: Ledger, fleet: Fleet,
                 scheduler: Scheduler, log: ActivityLog):
        self.cfg = cfg
        self.ledger = ledger
        self.fleet = fleet
        self.scheduler = scheduler
        self.log = log
        self.state_path = cfg.bots_dir.parent / "logs" / STATE_FILE
        self.state = OrchestratorState.load(self.state_path)

    # -- hourly: no model call --------------------------------------------

    def hourly_pass(self, now: datetime | None = None) -> dict:
        """Read revenue, rank the fleet, log it. Pure code, zero model cost."""
        ref = now or datetime.now()
        ingested = ingest(self.cfg, self.ledger)
        ids = self.fleet.all_bot_ids()
        board = self.ledger.leaderboard(ids)

        snapshot = {
            "ts": ref.isoformat(timespec="seconds"),
            "leaderboard": [
                {
                    "rank": r["rank"],
                    "bot_id": r["bot_id"],
                    "revenue": round(r["revenue"], 2),
                    "credits_today": round(r["credits_today"]),
                }
                for r in board
            ],
            "revenue_ingested": ingested,
            "capacity": self.scheduler.status(ref),
        }
        self.log.write("orchestrator", "leaderboard", snapshot, when=ref)

        if ingested.get("new"):
            self.log.write("orchestrator", "revenue_recorded", {
                "transactions": ingested["new"],
                "amount": ingested["amount"],
            }, when=ref)

        return snapshot

    # -- daily: one model call --------------------------------------------

    def needs_digest(self, now: datetime | None = None) -> bool:
        ref = now or datetime.now()
        if ref.hour < self.cfg.digest_hour:
            return False
        return self.state.last_digest != ref.date()

    def build_digest_prompt(self, day: date | None = None) -> tuple[str, dict]:
        """The orchestrator's system prompt plus the day's facts."""
        data = gather_digest_input(self.cfg, self.ledger, self.fleet, self.log, day)
        system = (Path(__file__).parent.parent / "prompts" / "ORCHESTRATOR.md").read_text(
            encoding="utf-8"
        )
        return system, data

    def record_digest(self, text: str, day: date | None = None) -> Path:
        target = day or date.today()
        path = write_digest(self.cfg, text, target)
        self.state.last_digest = target
        self.state.save(self.state_path)
        self.log.write("orchestrator", "digest_written", {"path": str(path)})
        return path

    def digest_without_model(self, day: date | None = None) -> Path:
        """Emit the plain-facts digest when no model call is available."""
        data = gather_digest_input(self.cfg, self.ledger, self.fleet, self.log, day)
        return self.record_digest(fallback_digest(data), day)

    # -- biweekly: one model call -----------------------------------------

    def needs_cull(self, now: datetime | None = None) -> bool:
        ref = (now or datetime.now()).date()
        if self.state.last_cull is None:
            # First cycle starts counting from the earliest bot's spawn.
            self.state.last_cull = ref
            self.state.save(self.state_path)
            return False
        return (ref - self.state.last_cull).days >= self.cfg.cycle_days

    def cull_briefing(self) -> dict:
        """Facts for the cull decision. The ranking itself is not a judgment call."""
        ids = self.fleet.all_bot_ids()
        board = self.ledger.leaderboard(ids)
        cycle_start = datetime.combine(
            self.state.last_cull or date.today(), datetime.min.time()
        )
        out = []
        for r in board:
            bot = self.fleet.bot(r["bot_id"])
            out.append({
                "bot_id": r["bot_id"],
                "rank": r["rank"],
                "field": bot.field,
                "generation": bot.generation,
                "parent": bot.parent,
                "revenue_all_time": round(r["revenue"], 2),
                "revenue_this_cycle": round(
                    self.ledger.revenue_total(r["bot_id"], cycle_start), 2
                ),
                "memory": bot.read_memory()[:3000],
                "recent_journal": bot.recent_journal(days=5)[:4000],
            })
        return {
            "cycle": self.state.cycle + 1,
            "cycle_started": (self.state.last_cull or date.today()).isoformat(),
            "cull_count": self.cfg.cull_count,
            "duplicate_count": self.cfg.duplicate_count,
            "fields_in_play": [b["field"] for b in out],
            "standings": out,
        }

    def execute_cull(self, post_mortem: str = "",
                     new_identities: dict[str, dict] | None = None) -> dict:
        """Run the cycle. Ranking is mechanical; the write-up is the judgment.

        `new_identities` maps each reused slot id to {"field": ..., "thesis": ...}
        as decided by the orchestrator model. Without it the slot is spawned with
        a placeholder field for the model to fill on its next invocation.
        """
        result = self.fleet.cull_and_clone(board_note=post_mortem)
        if "skipped" in result:
            self.log.write("orchestrator", "cull_skipped", result)
            return result

        if new_identities:
            for bot_id, spec in new_identities.items():
                bot = self.fleet.bot(bot_id)
                if not bot.exists():
                    continue
                text = bot.read_identity()
                text = text.replace(
                    "_assigned by orchestrator at cull_", spec.get("field", "unassigned")
                ).replace(
                    "_to be set by the orchestrator_", spec.get("thesis", "")
                )
                bot.identity_file.write_text(text, encoding="utf-8")
                bot.field = spec.get("field", bot.field)
                bot.save_meta()

        self.state.last_cull = date.today()
        self.state.cycle += 1
        self.state.save(self.state_path)

        self.log.write("orchestrator", "cull_executed", {
            "cycle": self.state.cycle,
            "culled": result["culled"],
            "cloned": result["cloned"],
        })
        return result

    # -- convenience -------------------------------------------------------

    def next_cull_date(self) -> date | None:
        if self.state.last_cull is None:
            return None
        return self.state.last_cull + timedelta(days=self.cfg.cycle_days)

    def summary(self) -> str:
        ids = self.fleet.all_bot_ids()
        board = self.ledger.leaderboard(ids)
        cap = self.scheduler.status()
        lines = [
            f"Fleet: {len(ids)} bots. "
            f"Total revenue: EUR {sum(r['revenue'] for r in board):.2f}.",
            f"Sonnet hours left this week: {cap['sonnet_hours_left_this_week']}. "
            f"Opus: {cap['opus_hours_left_this_week']}.",
        ]
        nxt = self.next_cull_date()
        if nxt:
            lines.append(f"Next cull: {nxt.isoformat()}.")
        lines.append("")
        for r in board:
            lines.append(
                f"  {r['rank']}. {r['bot_id']:10s} EUR {r['revenue']:8.2f}  "
                f"{round(r['credits_today']):>9,} credits today"
            )
        return "\n".join(lines)
