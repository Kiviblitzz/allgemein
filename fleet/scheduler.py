"""Shift scheduler.

Claude Max meters active hours with a 5-hour rolling window on top of a weekly
cap. Six bots running at once trips the short window even when the weekly total
is comfortable, so bots take staggered shifts instead of running continuously.

This is also where a bot is actually stopped when its credits run out — the
prompt says "you stop at zero", and this is the code that makes that true.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta
from enum import Enum

from .config import Config
from .ledger import Ledger


class Blocked(str, Enum):
    """Why a bot cannot run right now."""

    CREDITS_EXHAUSTED = "credits exhausted for today"
    ROLLING_WINDOW_FULL = "5-hour rolling window is full"
    WEEKLY_CAP_REACHED = "weekly Max hour cap reached"
    CONCURRENCY_FULL = "max concurrent bots already running"
    DAILY_SHIFT_DONE = "already had today's shift"
    SPEND_CAP_REACHED = "monthly euro cap reached"


@dataclass
class Decision:
    bot_id: str
    may_run: bool
    reason: Blocked | None = None
    shift_minutes: int = 0
    retry_after: datetime | None = None

    def __str__(self) -> str:
        if self.may_run:
            return f"{self.bot_id}: run for {self.shift_minutes} min"
        after = f", retry after {self.retry_after:%H:%M}" if self.retry_after else ""
        return f"{self.bot_id}: blocked ({self.reason.value}){after}"


class Scheduler:
    """Decides which bots run, when, and for how long."""

    def __init__(self, cfg: Config, ledger: Ledger):
        self.cfg = cfg
        self.ledger = ledger
        self._running: dict[str, int] = {}  # bot_id -> open shift row id

    # -- gates ------------------------------------------------------------

    def _rolling_window_free_minutes(self, tier: str,
                                     now: datetime | None = None) -> float:
        """Minutes still available inside the trailing rolling window.

        Max's short-term cap is expressed in hours of activity; we approximate
        the ceiling as (window length x concurrency), since that is the most
        activity the fleet can legitimately generate in that span.
        """
        used = self.ledger.hours_in_window(tier, self.cfg.rolling_window_hours, now)
        ceiling = self.cfg.rolling_window_hours * 60.0 * self.cfg.max_concurrent
        return max(0.0, ceiling - used)

    def _weekly_free_hours(self, tier: str, now: datetime | None = None) -> float:
        cap = (self.cfg.weekly_sonnet_hours if tier == "sonnet"
               else self.cfg.weekly_opus_hours)
        return max(0.0, cap - self.ledger.hours_this_week(tier, now))

    def _had_shift_today(self, bot_id: str, now: datetime | None = None) -> bool:
        ref = now or datetime.now()
        return self.ledger.balance(bot_id, ref.date()).minutes_used_today >= (
            self.cfg.shift_minutes * 0.95
        )

    # -- decision ---------------------------------------------------------

    def evaluate(self, bot_id: str, tier: str = "sonnet",
                 now: datetime | None = None) -> Decision:
        """Whether this bot may start a shift right now."""
        ref = now or datetime.now()

        # Money first: a hard euro cap outranks everything else.
        if self.cfg.monthly_eur_cap > 0:
            if self.ledger.month_eur_spent(ref) >= self.cfg.monthly_eur_cap:
                return Decision(bot_id, False, Blocked.SPEND_CAP_REACHED,
                                retry_after=_next_month(ref))

        if self.ledger.is_exhausted(bot_id, ref.date()):
            return Decision(bot_id, False, Blocked.CREDITS_EXHAUSTED,
                            retry_after=_next_reset(ref, self.cfg.reset_hour))

        if self._had_shift_today(bot_id, ref):
            return Decision(bot_id, False, Blocked.DAILY_SHIFT_DONE,
                            retry_after=_next_reset(ref, self.cfg.reset_hour))

        if len(self._running) >= self.cfg.max_concurrent:
            return Decision(bot_id, False, Blocked.CONCURRENCY_FULL,
                            retry_after=ref + timedelta(minutes=15))

        weekly_free = self._weekly_free_hours(tier, ref)
        if weekly_free <= 0:
            return Decision(bot_id, False, Blocked.WEEKLY_CAP_REACHED,
                            retry_after=_next_monday(ref))

        window_free = self._rolling_window_free_minutes(tier, ref)
        if window_free <= 0:
            return Decision(bot_id, False, Blocked.ROLLING_WINDOW_FULL,
                            retry_after=ref + timedelta(minutes=30))

        # Shift length is the smallest of: configured shift, what's left in the
        # rolling window, and what's left in the week.
        minutes = int(min(
            self.cfg.shift_minutes,
            window_free,
            weekly_free * 60.0,
        ))
        if minutes < 10:
            # Too short to be worth the context load.
            return Decision(bot_id, False, Blocked.ROLLING_WINDOW_FULL,
                            retry_after=ref + timedelta(minutes=30))

        return Decision(bot_id, True, shift_minutes=minutes)

    def plan(self, bot_ids: list[str], tier: str = "sonnet",
             now: datetime | None = None) -> list[Decision]:
        """Evaluate the whole fleet as a single admission decision.

        Bots that have worked least today are considered first, so nobody is
        starved by repeatedly losing the concurrency race. Concurrency is
        simulated across the batch — evaluating each bot in isolation would
        report six runnable bots when only `max_concurrent` can actually start.
        """
        ref = now or datetime.now()
        ordered = sorted(
            bot_ids,
            key=lambda b: self.ledger.balance(b, ref.date()).minutes_used_today,
        )

        slots = self.cfg.max_concurrent - len(self._running)
        decisions: list[Decision] = []
        for bot_id in ordered:
            decision = self.evaluate(bot_id, tier, ref)
            if decision.may_run:
                if slots > 0:
                    slots -= 1
                else:
                    decision = Decision(
                        bot_id, False, Blocked.CONCURRENCY_FULL,
                        retry_after=ref + timedelta(minutes=15),
                    )
            decisions.append(decision)
        return decisions

    # -- shift lifecycle --------------------------------------------------

    def start(self, bot_id: str, tier: str = "sonnet") -> int:
        shift_id = self.ledger.open_shift(bot_id, tier)
        self._running[bot_id] = shift_id
        return shift_id

    def finish(self, bot_id: str) -> float:
        shift_id = self._running.pop(bot_id, None)
        if shift_id is None:
            return 0.0
        return self.ledger.close_shift(shift_id)

    @property
    def running(self) -> list[str]:
        return list(self._running)

    def status(self, now: datetime | None = None) -> dict:
        """Fleet-wide capacity snapshot, for the digest and for debugging."""
        ref = now or datetime.now()
        return {
            "running": self.running,
            "concurrency": f"{len(self._running)}/{self.cfg.max_concurrent}",
            "sonnet_hours_left_this_week": round(self._weekly_free_hours("sonnet", ref), 1),
            "opus_hours_left_this_week": round(self._weekly_free_hours("opus", ref), 1),
            "sonnet_window_minutes_free": round(
                self._rolling_window_free_minutes("sonnet", ref)
            ),
            "eur_spent_this_month": round(self.ledger.month_eur_spent(ref), 2),
        }


def _next_reset(now: datetime, reset_hour: int) -> datetime:
    candidate = now.replace(hour=reset_hour, minute=0, second=0, microsecond=0)
    return candidate if candidate > now else candidate + timedelta(days=1)


def _next_monday(now: datetime) -> datetime:
    days = (7 - now.weekday()) or 7
    return (now + timedelta(days=days)).replace(
        hour=0, minute=0, second=0, microsecond=0
    )


def _next_month(now: datetime) -> datetime:
    if now.month == 12:
        return now.replace(year=now.year + 1, month=1, day=1, hour=0, minute=0,
                           second=0, microsecond=0)
    return now.replace(month=now.month + 1, day=1, hour=0, minute=0,
                       second=0, microsecond=0)
