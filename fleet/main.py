"""Fleet entrypoint.

    python -m fleet.main init      # create the fleet
    python -m fleet.main status    # leaderboard and capacity
    python -m fleet.main tick      # one orchestrator pass (cron this hourly)
    python -m fleet.main plan      # who may run right now, and why not
    python -m fleet.main digest    # write today's digest
    python -m fleet.main cull      # run a tournament cycle
    python -m fleet.main prompt <bot-id>   # the exact prompt a bot would run
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from . import config as config_mod
from .guard import Guard
from .ledger import Ledger
from .orchestrator import Orchestrator
from .scheduler import Scheduler
from .tools import build_tools
from .transparency import ActivityLog
from .venture import Fleet

PROMPTS = Path(__file__).parent.parent / "prompts"


def _wire(config_path: str | None = None):
    cfg = config_mod.load(config_path)
    ledger = Ledger(
        db_path=cfg.bots_dir.parent / "logs" / "fleet.db",
        weights=cfg.model_weights,
        cache_multiplier=cfg.cache_read_multiplier,
        daily_credits=cfg.daily_credits,
    )
    fleet = Fleet(cfg, ledger)
    scheduler = Scheduler(cfg, ledger)
    log = ActivityLog(cfg.activity_log)
    orch = Orchestrator(cfg, ledger, fleet, scheduler, log)
    guard = Guard(cfg)
    return cfg, ledger, fleet, scheduler, log, orch, guard


def cmd_init(args) -> int:
    cfg, ledger, fleet, scheduler, log, orch, _ = _wire(args.config)
    bots = fleet.bootstrap()
    print(f"Fleet ready: {len(bots)} venture bots + 1 orchestrator\n")
    for b in bots:
        print(f"  {b.bot_id:10s} {b.field}")
    print()
    print(f"Daily credits per bot : {cfg.daily_credits:,}")
    print(f"Shift length          : {cfg.shift_minutes} min "
          f"({cfg.shift_minutes / 60:.1f} h)")
    print(f"Sonnet hours/week     : {cfg.weekly_sonnet_hours:.0f} "
          f"({cfg.daily_sonnet_minutes_per_bot():.0f} min/bot/day)")
    print(f"Opus hours/week       : {cfg.weekly_opus_hours:.0f} "
          f"({cfg.daily_opus_minutes_per_bot():.0f} min/bot/day)")
    print(f"Monthly euro cap      : EUR {cfg.monthly_eur_cap:.2f}")
    print(f"Tournament            : every {cfg.cycle_days} days, "
          f"cull {cfg.cull_count} / clone {cfg.duplicate_count}")
    if not cfg.human_name_blocklist:
        print("\n  NOTE: identity.human_name_blocklist in config.yaml is empty.")
        print("  Add your real name(s) so the guard can block impersonation in code")
        print("  rather than relying on the prompt alone.")
    return 0


def cmd_status(args) -> int:
    *_, orch, _ = _wire(args.config)
    print(orch.summary())
    return 0


def cmd_plan(args) -> int:
    cfg, ledger, fleet, scheduler, log, orch, _ = _wire(args.config)
    ids = fleet.all_bot_ids()
    if not ids:
        print("No bots yet. Run: python -m fleet.main init")
        return 1
    for decision in scheduler.plan(ids):
        print(f"  {decision}")
    print()
    for k, v in scheduler.status().items():
        print(f"  {k}: {v}")
    return 0


def cmd_tick(args) -> int:
    """One orchestrator pass. Cron this hourly — it costs no model time."""
    cfg, ledger, fleet, scheduler, log, orch, _ = _wire(args.config)
    snap = orch.hourly_pass()
    ing = snap["revenue_ingested"]
    if ing.get("error"):
        print(f"revenue: {ing['error']}")
    else:
        print(f"revenue: {ing['new']} new transaction(s), "
              f"EUR {ing.get('amount', 0):.2f}")
    for row in snap["leaderboard"]:
        print(f"  {row['rank']}. {row['bot_id']:10s} EUR {row['revenue']:8.2f}")

    if orch.needs_digest():
        print("\nDigest is due. Run: python -m fleet.main digest")
    if orch.needs_cull():
        print(f"\nCull is due (cycle {orch.state.cycle + 1}). "
              f"Run: python -m fleet.main cull")
    return 0


def cmd_digest(args) -> int:
    cfg, ledger, fleet, scheduler, log, orch, _ = _wire(args.config)
    if args.no_model:
        path = orch.digest_without_model()
        print(f"Wrote {path} (plain facts, no model call)")
        return 0

    system, data = orch.build_digest_prompt()
    out = Path(cfg.digest_dir) / "_pending_input.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    import json
    out.write_text(json.dumps(data, indent=2, default=str), encoding="utf-8")
    print("Digest input written to", out)
    print("\nRun the orchestrator model with prompts/ORCHESTRATOR.md as the system")
    print("prompt and that JSON as the user message, then save the result with:")
    print("  python -m fleet.main digest --save <file>")
    print("\nOr for a no-model version: python -m fleet.main digest --no-model")
    return 0


def cmd_cull(args) -> int:
    cfg, ledger, fleet, scheduler, log, orch, _ = _wire(args.config)
    briefing = orch.cull_briefing()
    if args.dry_run:
        import json
        print(json.dumps(briefing, indent=2, default=str))
        print("\nDry run — nothing changed.")
        return 0

    print(f"Cycle {briefing['cycle']}: culling {cfg.cull_count}, "
          f"cloning {cfg.duplicate_count}")
    for s in briefing["standings"]:
        print(f"  {s['rank']}. {s['bot_id']:10s} EUR {s['revenue_this_cycle']:8.2f} "
              f"this cycle  ({s['field'][:40]})")

    result = orch.execute_cull(post_mortem=args.note or "")
    if "skipped" in result:
        print(f"\nSkipped: {result['skipped']}")
        return 1
    print()
    for c in result["culled"]:
        print(f"  culled  {c['bot_id']} (EUR {c['revenue']:.2f}) -> {c['archive']}")
    for c in result["cloned"]:
        print(f"  cloned  {c['bot_id']} from {c['parent']} (gen {c['generation']})")
    print("\nNew bots have placeholder fields. Assign them with the orchestrator,")
    print("or edit bots/<id>/IDENTITY.md directly.")
    return 0


def cmd_prompt(args) -> int:
    """Print the exact prompt and tool set a bot would run with."""
    cfg, ledger, fleet, scheduler, log, orch, guard = _wire(args.config)
    bot = fleet.bot(args.bot_id)
    if not bot.exists():
        print(f"No such bot: {args.bot_id}", file=sys.stderr)
        print(f"Available: {', '.join(fleet.all_bot_ids())}", file=sys.stderr)
        return 1

    charter = (PROMPTS / "CHARTER.md").read_text(encoding="utf-8")
    tools = build_tools(cfg, ledger, fleet, guard, args.bot_id,
                        log.binder(args.bot_id, "tool"))

    print("=" * 72)
    print("SYSTEM PROMPT")
    print("=" * 72)
    print(charter)
    print()
    print(bot.read_identity())
    print("=" * 72)
    print("TOOLS")
    print("=" * 72)
    for t in tools:
        print(f"  {t.name:16s} {t.description.splitlines()[0]}")
    print()
    print("=" * 72)
    print("FIRST USER MESSAGE")
    print("=" * 72)
    decision = scheduler.evaluate(args.bot_id)
    print(
        f"Start your session. You have {decision.shift_minutes} minutes and "
        f"{ledger.balance(args.bot_id).remaining:,.0f} credits.\n"
        f"Read your memory and the board first, then pick the single most "
        f"valuable thing you can finish today."
        if decision.may_run else
        f"[This bot cannot run right now: {decision.reason.value}]"
    )
    return 0


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="fleet", description=__doc__,
                                formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--config", help="path to config.yaml")
    sub = p.add_subparsers(dest="cmd", required=True)

    sub.add_parser("init", help="create the fleet").set_defaults(fn=cmd_init)
    sub.add_parser("status", help="leaderboard and capacity").set_defaults(fn=cmd_status)
    sub.add_parser("plan", help="who may run right now").set_defaults(fn=cmd_plan)
    sub.add_parser("tick", help="one orchestrator pass").set_defaults(fn=cmd_tick)

    d = sub.add_parser("digest", help="write today's digest")
    d.add_argument("--no-model", action="store_true",
                   help="emit plain facts without a model call")
    d.add_argument("--save", help="save model output as today's digest")
    d.set_defaults(fn=cmd_digest)

    c = sub.add_parser("cull", help="run a tournament cycle")
    c.add_argument("--dry-run", action="store_true", help="show standings only")
    c.add_argument("--note", help="post-mortem to post to the shared board")
    c.set_defaults(fn=cmd_cull)

    pr = sub.add_parser("prompt", help="print a bot's full prompt")
    pr.add_argument("bot_id")
    pr.set_defaults(fn=cmd_prompt)

    args = p.parse_args(argv)
    try:
        return args.fn(args)
    except config_mod.ConfigError as exc:
        print(f"Configuration error:\n{exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
