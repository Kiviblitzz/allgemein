"""The credit ledger.

Bots cannot see their own token usage — the API reports it to the caller, not to
the model. So the budget mechanic only exists because this module tracks it and
hands the number back through a tool. Without enforcement here, a bot's stated
balance is a hallucination.

Credits are cost-weighted tokens: 1 credit = 1 Haiku token, and pricier models
debit proportionally more. That weighting is the whole reason a bot has any
reason to route cheap work to a cheap model.
"""

from __future__ import annotations

import sqlite3
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Iterator

SCHEMA = """
CREATE TABLE IF NOT EXISTS spend (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    bot_id        TEXT    NOT NULL,
    day           TEXT    NOT NULL,          -- ISO date, the allocation bucket
    ts            TEXT    NOT NULL,          -- ISO timestamp of the call
    model         TEXT    NOT NULL,
    input_tokens  INTEGER NOT NULL DEFAULT 0,
    cached_tokens INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0,
    credits       REAL    NOT NULL,
    eur           REAL    NOT NULL DEFAULT 0.0,
    note          TEXT
);
CREATE INDEX IF NOT EXISTS idx_spend_bot_day ON spend(bot_id, day);

CREATE TABLE IF NOT EXISTS hours (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    bot_id    TEXT NOT NULL,
    started   TEXT NOT NULL,
    ended     TEXT,
    tier      TEXT NOT NULL,                 -- 'sonnet' | 'opus' | 'haiku'
    minutes   REAL NOT NULL DEFAULT 0.0
);
CREATE INDEX IF NOT EXISTS idx_hours_bot ON hours(bot_id, started);

CREATE TABLE IF NOT EXISTS revenue (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    bot_id   TEXT NOT NULL,
    ts       TEXT NOT NULL,
    amount   REAL NOT NULL,
    currency TEXT NOT NULL DEFAULT 'EUR',
    source   TEXT NOT NULL,
    ref      TEXT,                           -- transaction id, for traceability
    UNIQUE(source, ref)
);
CREATE INDEX IF NOT EXISTS idx_revenue_bot ON revenue(bot_id, ts);

CREATE TABLE IF NOT EXISTS lifecycle (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    bot_id    TEXT NOT NULL,
    ts        TEXT NOT NULL,
    event     TEXT NOT NULL,                 -- 'spawned' | 'culled' | 'cloned'
    detail    TEXT
);

-- Slot ids are reused when a culled bot is replaced by a clone. Without a
-- reset marker the clone inherits the dead bot's spend for the day and starts
-- life unable to run. Spend and revenue history are kept for the audit trail;
-- balances simply count from the most recent reset.
CREATE TABLE IF NOT EXISTS resets (
    id     INTEGER PRIMARY KEY AUTOINCREMENT,
    bot_id TEXT NOT NULL,
    ts     TEXT NOT NULL,
    reason TEXT
);
CREATE INDEX IF NOT EXISTS idx_resets_bot ON resets(bot_id, ts);
"""

# Anthropic list prices per million tokens, for reporting the euro-equivalent
# in the digest. Under a Max subscription no money changes hands; this is the
# number that says what the fleet's compute would have cost on the API.
PRICE_PER_MTOK: dict[str, tuple[float, float]] = {
    "claude-haiku-4-5": (1.0, 5.0),
    "claude-sonnet-5": (3.0, 15.0),
    "claude-opus-5": (5.0, 25.0),
    "claude-fable-5": (10.0, 50.0),
}

CACHE_READ_PRICE_MULTIPLIER = 0.1


@dataclass(frozen=True)
class Balance:
    bot_id: str
    day: str
    allocated: int
    spent: float
    remaining: float
    pct_used: float
    calls_today: int
    minutes_used_today: float

    def as_prompt_block(self, minutes_allowed: float) -> str:
        """The text a bot sees when it calls check_budget()."""
        bar_width = 20
        filled = min(bar_width, int(self.pct_used / 100 * bar_width))
        bar = "#" * filled + "." * (bar_width - filled)
        return (
            f"Budget for {self.day}\n"
            f"  Credits  [{bar}] {self.remaining:,.0f} of {self.allocated:,} left "
            f"({self.pct_used:.0f}% used across {self.calls_today} calls)\n"
            f"  Time     {self.minutes_used_today:.0f} of {minutes_allowed:.0f} "
            f"minutes used\n"
            f"  At these credits you could still buy roughly:\n"
            f"    {self.remaining:,.0f} Haiku tokens, "
            f"{self.remaining / 3:,.0f} Sonnet, "
            f"{self.remaining / 5:,.0f} Opus\n"
            f"  When credits reach zero you stop until tomorrow."
        )


class Ledger:
    """SQLite-backed credit, hour and revenue accounting."""

    def __init__(self, db_path: Path, weights: dict[str, int],
                 cache_multiplier: float = 0.1, daily_credits: int = 1_500_000):
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self.weights = weights
        self.cache_multiplier = cache_multiplier
        self.daily_credits = daily_credits
        with self._conn() as conn:
            conn.executescript(SCHEMA)

    @contextmanager
    def _conn(self) -> Iterator[sqlite3.Connection]:
        conn = sqlite3.connect(self.db_path)
        conn.row_factory = sqlite3.Row
        try:
            yield conn
            conn.commit()
        finally:
            conn.close()

    # -- cost model -------------------------------------------------------

    def credits_for(self, model: str, input_tokens: int, cached_tokens: int,
                    output_tokens: int) -> float:
        """Cost-weighted token count for one API call.

        Cached input is charged at cache_multiplier, mirroring the real API
        discount — so a bot that reuses context genuinely stretches its day.
        """
        weight = self.weights.get(model)
        if weight is None:
            raise KeyError(f"no credit weight configured for model '{model}'")
        fresh = max(0, input_tokens - cached_tokens)
        return weight * (
            fresh + (cached_tokens * self.cache_multiplier) + output_tokens
        )

    def eur_for(self, model: str, input_tokens: int, cached_tokens: int,
                output_tokens: int) -> float:
        """List-price euro equivalent. Informational under a subscription."""
        prices = PRICE_PER_MTOK.get(model)
        if prices is None:
            return 0.0
        in_price, out_price = prices
        fresh = max(0, input_tokens - cached_tokens)
        return (
            fresh / 1e6 * in_price
            + cached_tokens / 1e6 * in_price * CACHE_READ_PRICE_MULTIPLIER
            + output_tokens / 1e6 * out_price
        )

    # -- spend ------------------------------------------------------------

    def record_call(self, bot_id: str, model: str, *, input_tokens: int = 0,
                    cached_tokens: int = 0, output_tokens: int = 0,
                    note: str | None = None, when: datetime | None = None) -> float:
        """Debit one API call. Returns credits charged."""
        ts = when or datetime.now()
        credits = self.credits_for(model, input_tokens, cached_tokens, output_tokens)
        eur = self.eur_for(model, input_tokens, cached_tokens, output_tokens)
        with self._conn() as conn:
            conn.execute(
                "INSERT INTO spend (bot_id, day, ts, model, input_tokens, "
                "cached_tokens, output_tokens, credits, eur, note) "
                "VALUES (?,?,?,?,?,?,?,?,?,?)",
                (bot_id, ts.date().isoformat(), ts.isoformat(), model,
                 input_tokens, cached_tokens, output_tokens, credits, eur, note),
            )
        return credits

    def reset_slot(self, bot_id: str, reason: str = "slot reused by clone",
                   when: datetime | None = None) -> None:
        """Mark a fresh start for a reused slot id.

        Called when a clone takes over a culled bot's id. Spend, hour and
        revenue rows are preserved for the audit trail — balances just stop
        counting anything before this marker, so the clone begins with its
        full allocation instead of the dead bot's exhausted one.
        """
        ts = when or datetime.now()
        with self._conn() as conn:
            conn.execute(
                "INSERT INTO resets (bot_id, ts, reason) VALUES (?,?,?)",
                (bot_id, ts.isoformat(), reason),
            )

    def _reset_at(self, bot_id: str) -> str | None:
        with self._conn() as conn:
            row = conn.execute(
                "SELECT MAX(ts) AS t FROM resets WHERE bot_id=?", (bot_id,)
            ).fetchone()
        return row["t"] if row and row["t"] else None

    def balance(self, bot_id: str, day: date | None = None) -> Balance:
        d = (day or date.today()).isoformat()
        floor = self._reset_at(bot_id) or ""
        with self._conn() as conn:
            row = conn.execute(
                "SELECT COALESCE(SUM(credits),0) AS spent, COUNT(*) AS calls "
                "FROM spend WHERE bot_id=? AND day=? AND ts >= ?",
                (bot_id, d, floor),
            ).fetchone()
            mins = conn.execute(
                "SELECT COALESCE(SUM(minutes),0) AS m FROM hours "
                "WHERE bot_id=? AND date(started)=? AND started >= ?",
                (bot_id, d, floor),
            ).fetchone()

        spent = float(row["spent"])
        remaining = max(0.0, self.daily_credits - spent)
        return Balance(
            bot_id=bot_id,
            day=d,
            allocated=self.daily_credits,
            spent=spent,
            remaining=remaining,
            pct_used=min(100.0, spent / self.daily_credits * 100) if self.daily_credits else 0.0,
            calls_today=int(row["calls"]),
            minutes_used_today=float(mins["m"]),
        )

    def is_exhausted(self, bot_id: str, day: date | None = None) -> bool:
        """True when the bot has no credits left today. The scheduler's stop gate."""
        return self.balance(bot_id, day).remaining <= 0

    def can_afford(self, bot_id: str, model: str, estimated_tokens: int) -> bool:
        """Whether a planned call fits in what's left. Checked before spawning."""
        weight = self.weights.get(model, 1)
        return self.balance(bot_id).remaining >= estimated_tokens * weight

    # -- hours (Max subscription accounting) ------------------------------

    def open_shift(self, bot_id: str, tier: str, when: datetime | None = None) -> int:
        ts = when or datetime.now()
        with self._conn() as conn:
            cur = conn.execute(
                "INSERT INTO hours (bot_id, started, tier) VALUES (?,?,?)",
                (bot_id, ts.isoformat(), tier),
            )
            return int(cur.lastrowid)

    def close_shift(self, shift_id: int, when: datetime | None = None) -> float:
        ts = when or datetime.now()
        with self._conn() as conn:
            row = conn.execute(
                "SELECT started FROM hours WHERE id=?", (shift_id,)
            ).fetchone()
            if row is None:
                return 0.0
            started = datetime.fromisoformat(row["started"])
            minutes = max(0.0, (ts - started).total_seconds() / 60.0)
            conn.execute(
                "UPDATE hours SET ended=?, minutes=? WHERE id=?",
                (ts.isoformat(), minutes, shift_id),
            )
        return minutes

    def hours_in_window(self, tier: str, hours: float,
                        now: datetime | None = None) -> float:
        """Minutes consumed on `tier` within the trailing rolling window.

        This is what keeps the fleet inside Max's 5-hour short-term cap.
        """
        ref = now or datetime.now()
        cutoff = (ref - timedelta(hours=hours)).isoformat()
        with self._conn() as conn:
            row = conn.execute(
                "SELECT COALESCE(SUM(minutes),0) AS m FROM hours "
                "WHERE tier=? AND started >= ?",
                (tier, cutoff),
            ).fetchone()
        return float(row["m"])

    def hours_this_week(self, tier: str, now: datetime | None = None) -> float:
        ref = now or datetime.now()
        monday = (ref - timedelta(days=ref.weekday())).replace(
            hour=0, minute=0, second=0, microsecond=0
        )
        with self._conn() as conn:
            row = conn.execute(
                "SELECT COALESCE(SUM(minutes),0) AS m FROM hours "
                "WHERE tier=? AND started >= ?",
                (tier, monday.isoformat()),
            ).fetchone()
        return float(row["m"]) / 60.0

    # -- revenue ----------------------------------------------------------

    def record_revenue(self, bot_id: str, amount: float, source: str,
                       ref: str | None = None, currency: str = "EUR",
                       when: datetime | None = None) -> bool:
        """Record earnings. Returns False if this transaction was already seen.

        `ref` is the payment-provider transaction id. Uniqueness on
        (source, ref) is what stops a re-poll from double-counting revenue and
        handing a bot an undeserved leaderboard position.
        """
        ts = when or datetime.now()
        try:
            with self._conn() as conn:
                conn.execute(
                    "INSERT INTO revenue (bot_id, ts, amount, currency, source, ref) "
                    "VALUES (?,?,?,?,?,?)",
                    (bot_id, ts.isoformat(), amount, currency, source, ref),
                )
            return True
        except sqlite3.IntegrityError:
            return False

    def revenue_total(self, bot_id: str, since: datetime | None = None) -> float:
        """Revenue this bot earned. A clone starts at zero — it inherits its
        parent's knowledge, never its earnings."""
        floor = max(
            filter(None, [self._reset_at(bot_id),
                          since.isoformat() if since else None]),
            default="",
        )
        with self._conn() as conn:
            row = conn.execute(
                "SELECT COALESCE(SUM(amount),0) AS t FROM revenue "
                "WHERE bot_id=? AND ts >= ?",
                (bot_id, floor),
            ).fetchone()
        return float(row["t"])

    def last_revenue_at(self, bot_id: str) -> datetime | None:
        """Most recent earning. Breaks leaderboard ties toward recency."""
        floor = self._reset_at(bot_id) or ""
        with self._conn() as conn:
            row = conn.execute(
                "SELECT MAX(ts) AS t FROM revenue WHERE bot_id=? AND ts >= ?",
                (bot_id, floor),
            ).fetchone()
        return datetime.fromisoformat(row["t"]) if row and row["t"] else None

    def leaderboard(self, bot_ids: list[str],
                    since: datetime | None = None) -> list[dict]:
        """Bots ranked by realised revenue, ties broken toward recent earners."""
        rows = []
        for bid in bot_ids:
            last = self.last_revenue_at(bid)
            rows.append({
                "bot_id": bid,
                "revenue": self.revenue_total(bid, since),
                "last_revenue_at": last,
                "credits_today": self.balance(bid).spent,
            })
        rows.sort(
            key=lambda r: (r["revenue"], r["last_revenue_at"] or datetime.min),
            reverse=True,
        )
        for i, r in enumerate(rows, 1):
            r["rank"] = i
        return rows

    # -- lifecycle --------------------------------------------------------

    def record_lifecycle(self, bot_id: str, event: str, detail: str = "") -> None:
        with self._conn() as conn:
            conn.execute(
                "INSERT INTO lifecycle (bot_id, ts, event, detail) VALUES (?,?,?,?)",
                (bot_id, datetime.now().isoformat(), event, detail),
            )

    def month_eur_spent(self, now: datetime | None = None) -> float:
        """List-price euros consumed this month, across the whole fleet."""
        ref = now or datetime.now()
        start = ref.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        with self._conn() as conn:
            row = conn.execute(
                "SELECT COALESCE(SUM(eur),0) AS e FROM spend WHERE ts >= ?",
                (start.isoformat(),),
            ).fetchone()
        return float(row["e"])
