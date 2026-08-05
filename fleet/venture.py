"""Venture bot lifecycle and memory.

A bot's memory *is* its directory. Between sessions it has nothing else, so
these files are the only thing that carries forward — and the only thing a
clone inherits at the cull.
"""

from __future__ import annotations

import json
import shutil
from dataclasses import dataclass
from datetime import date, datetime
from pathlib import Path

from .config import Config
from .ledger import Ledger

IDENTITY_TEMPLATE = """# Identity — {bot_id}

## Field
{field}

## Thesis
{thesis}

## Standing constraints
- Zero capital. You cannot spend money on anything.
- You are never the human. Own identity, disclosed as automated, always.
- Roughly {shift_minutes} minutes of working time per day.
- {credits:,} credits per day. Weighted by model: Haiku x1, Sonnet x3, Opus x5.

## Inherited knowledge
{inheritance}

## Created
{created}
"""

MEMORY_SEED = """# Memory — {bot_id}

Curated long-term knowledge. Rewrite this as understanding improves rather than
appending forever — if it grows past what you can read quickly, prune it.

## What works
_Nothing proven yet._

## What failed and why
_Nothing yet._

## Open questions
- What does the market in this field actually pay for?
- Who buys, and where do they already look?
- What can be delivered with zero capital and roughly three hours a day?
"""


@dataclass
class Bot:
    bot_id: str
    root: Path
    field: str
    generation: int = 1
    parent: str | None = None

    @property
    def identity_file(self) -> Path:
        return self.root / "IDENTITY.md"

    @property
    def memory_file(self) -> Path:
        return self.root / "MEMORY.md"

    @property
    def journal_dir(self) -> Path:
        return self.root / "journal"

    @property
    def artifacts_dir(self) -> Path:
        return self.root / "artifacts"

    @property
    def ledger_view(self) -> Path:
        return self.root / "ledger.json"

    @property
    def meta_file(self) -> Path:
        return self.root / ".meta.json"

    def exists(self) -> bool:
        return self.identity_file.exists()

    def read_identity(self) -> str:
        return self.identity_file.read_text(encoding="utf-8") if self.identity_file.exists() else ""

    def read_memory(self) -> str:
        return self.memory_file.read_text(encoding="utf-8") if self.memory_file.exists() else ""

    def journal_today(self) -> str:
        f = self.journal_dir / f"{date.today().isoformat()}.md"
        return f.read_text(encoding="utf-8") if f.exists() else ""

    def append_journal(self, text: str, when: datetime | None = None) -> None:
        ts = when or datetime.now()
        self.journal_dir.mkdir(parents=True, exist_ok=True)
        f = self.journal_dir / f"{ts.date().isoformat()}.md"
        with f.open("a", encoding="utf-8") as fh:
            fh.write(f"\n**{ts:%H:%M}** {text}\n")

    def recent_journal(self, days: int = 3) -> str:
        if not self.journal_dir.exists():
            return ""
        files = sorted(self.journal_dir.glob("*.md"), reverse=True)[:days]
        return "\n\n".join(
            f"### {f.stem}\n{f.read_text(encoding='utf-8')}" for f in reversed(files)
        )

    def write_ledger_view(self, ledger: Ledger, shift_minutes: float) -> None:
        """Materialise the bot's balance so it can also read it as a file."""
        bal = ledger.balance(self.bot_id)
        self.ledger_view.write_text(
            json.dumps({
                "bot_id": self.bot_id,
                "day": bal.day,
                "credits_allocated": bal.allocated,
                "credits_spent": round(bal.spent),
                "credits_remaining": round(bal.remaining),
                "pct_used": round(bal.pct_used, 1),
                "calls_today": bal.calls_today,
                "minutes_used_today": round(bal.minutes_used_today, 1),
                "minutes_allowed_today": round(shift_minutes, 1),
                "revenue_total": round(ledger.revenue_total(self.bot_id), 2),
            }, indent=2),
            encoding="utf-8",
        )

    def load_meta(self) -> dict:
        if self.meta_file.exists():
            return json.loads(self.meta_file.read_text(encoding="utf-8"))
        return {}

    def save_meta(self) -> None:
        self.meta_file.write_text(
            json.dumps({
                "bot_id": self.bot_id,
                "field": self.field,
                "generation": self.generation,
                "parent": self.parent,
            }, indent=2),
            encoding="utf-8",
        )


class Fleet:
    """Creates, loads, culls and clones venture bots."""

    def __init__(self, cfg: Config, ledger: Ledger):
        self.cfg = cfg
        self.ledger = ledger
        self.cfg.bots_dir.mkdir(parents=True, exist_ok=True)
        self.cfg.board_dir.mkdir(parents=True, exist_ok=True)

    def bot(self, bot_id: str) -> Bot:
        root = self.cfg.bots_dir / bot_id
        meta = {}
        meta_file = root / ".meta.json"
        if meta_file.exists():
            meta = json.loads(meta_file.read_text(encoding="utf-8"))
        return Bot(
            bot_id=bot_id,
            root=root,
            field=meta.get("field", ""),
            generation=meta.get("generation", 1),
            parent=meta.get("parent"),
        )

    def all_bot_ids(self) -> list[str]:
        return sorted(
            p.name for p in self.cfg.bots_dir.iterdir()
            if p.is_dir() and (p / "IDENTITY.md").exists()
        )

    def spawn(self, bot_id: str, field: str, thesis: str = "",
              inheritance: str = "", generation: int = 1,
              parent: str | None = None) -> Bot:
        """Create a new bot's directory and seed files."""
        bot = Bot(
            bot_id=bot_id,
            root=self.cfg.bots_dir / bot_id,
            field=field,
            generation=generation,
            parent=parent,
        )
        bot.root.mkdir(parents=True, exist_ok=True)
        bot.journal_dir.mkdir(exist_ok=True)
        bot.artifacts_dir.mkdir(exist_ok=True)

        bot.identity_file.write_text(
            IDENTITY_TEMPLATE.format(
                bot_id=bot_id,
                field=field,
                thesis=thesis or "To be determined in the first session.",
                shift_minutes=self.cfg.shift_minutes,
                credits=self.cfg.daily_credits,
                inheritance=inheritance or "_None — this is a first-generation bot._",
                created=datetime.now().isoformat(timespec="seconds"),
            ),
            encoding="utf-8",
        )
        if not bot.memory_file.exists():
            bot.memory_file.write_text(
                MEMORY_SEED.format(bot_id=bot_id), encoding="utf-8"
            )
        bot.save_meta()
        self.ledger.record_lifecycle(bot_id, "spawned", f"field={field}")
        return bot

    def bootstrap(self) -> list[Bot]:
        """Create the starting fleet if it does not exist yet."""
        existing = self.all_bot_ids()
        if len(existing) >= self.cfg.fleet_size:
            return [self.bot(b) for b in existing]

        bots = [self.bot(b) for b in existing]
        for i in range(len(existing), self.cfg.fleet_size):
            bots.append(self.spawn(
                bot_id=f"bot-{i + 1:02d}",
                field=self.cfg.seed_fields[i],
            ))
        return bots

    def cull_and_clone(self, board_note: str = "") -> dict:
        """Run one tournament cycle: kill the bottom N, clone the top N.

        A clone inherits the winner's full memory, journal history and
        playbooks — every lesson the parent learned — but starts a fresh
        venture in a different field with revenue at zero. Winning *methods*
        spread; the fleet keeps N distinct bets.
        """
        ids = self.all_bot_ids()
        board = self.ledger.leaderboard(ids)
        n = self.cfg.cull_count

        if len(board) < n * 2:
            return {"skipped": "fleet too small to cull and clone"}

        winners = board[:self.cfg.duplicate_count]
        losers = board[-n:]

        archive_dir = self.cfg.bots_dir / "_archive"
        archive_dir.mkdir(exist_ok=True)
        stamp = datetime.now().strftime("%Y%m%d")

        results = {"culled": [], "cloned": [], "board": board}

        for loser, winner in zip(losers, winners):
            dead_id = loser["bot_id"]
            dead = self.bot(dead_id)
            parent = self.bot(winner["bot_id"])

            # Archive rather than delete — the post-mortem is worth keeping.
            dest = archive_dir / f"{dead_id}-{stamp}"
            if dest.exists():
                shutil.rmtree(dest)
            shutil.move(str(dead.root), str(dest))
            self.ledger.record_lifecycle(
                dead_id, "culled",
                f"revenue={loser['revenue']:.2f} archived_to={dest.name}",
            )
            results["culled"].append({
                "bot_id": dead_id,
                "revenue": loser["revenue"],
                "archive": str(dest),
            })

            # Reuse the slot. The clone is a different bot wearing the same id,
            # so its credits, hours and revenue all start from here — otherwise
            # it would inherit the dead bot's exhausted budget and its earnings.
            self.ledger.reset_slot(
                dead_id, reason=f"clone of {parent.bot_id} takes over slot"
            )

            inheritance = (
                f"Inherited from {parent.bot_id} (generation {parent.generation}, "
                f"EUR {winner['revenue']:.2f} earned). You start with everything "
                f"it learned and none of what it built: its memory and playbooks "
                f"are yours, its venture, customers and revenue are not. Your "
                f"revenue starts at zero."
            )
            clone = self.spawn(
                bot_id=dead_id,
                field="_assigned by orchestrator at cull_",
                thesis="_to be set by the orchestrator_",
                inheritance=inheritance,
                generation=parent.generation + 1,
                parent=parent.bot_id,
            )
            # Full knowledge transfer.
            if parent.memory_file.exists():
                shutil.copy2(parent.memory_file, clone.memory_file)
            if parent.journal_dir.exists():
                inherited = clone.root / "inherited_journal"
                if inherited.exists():
                    shutil.rmtree(inherited)
                shutil.copytree(parent.journal_dir, inherited)

            if self.cfg.clone_inherits_venture and parent.artifacts_dir.exists():
                shutil.copytree(
                    parent.artifacts_dir, clone.artifacts_dir, dirs_exist_ok=True
                )

            self.ledger.record_lifecycle(
                dead_id, "cloned", f"from={parent.bot_id} gen={clone.generation}"
            )
            results["cloned"].append({
                "bot_id": dead_id,
                "parent": parent.bot_id,
                "generation": clone.generation,
            })

        if board_note:
            self.post_to_board("cull-post-mortem", board_note)

        return results

    # -- shared board -----------------------------------------------------

    def post_to_board(self, topic: str, text: str, author: str = "orchestrator") -> Path:
        """Post a transferable lesson. Venture specifics do not belong here."""
        self.cfg.board_dir.mkdir(parents=True, exist_ok=True)
        stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
        safe = "".join(c if c.isalnum() or c in "-_" else "-" for c in topic)[:60]
        path = self.cfg.board_dir / f"{stamp}-{safe}.md"
        path.write_text(
            f"# {topic}\n\n_posted by {author} at "
            f"{datetime.now():%Y-%m-%d %H:%M}_\n\n{text}\n",
            encoding="utf-8",
        )
        return path

    def read_board(self, limit: int = 20) -> str:
        if not self.cfg.board_dir.exists():
            return "_board is empty_"
        posts = sorted(self.cfg.board_dir.glob("*.md"), reverse=True)[:limit]
        if not posts:
            return "_board is empty_"
        return "\n\n---\n\n".join(p.read_text(encoding="utf-8") for p in posts)
