"""Tools the venture bots call.

`check_budget` is the load-bearing one. A model cannot observe its own token
consumption — usage is reported to the caller, not to the model — so without
this tool the charter's budget section would be a story the bot tells itself.
This is what makes the balance real.

These are defined as plain functions plus JSON schemas so they can be wired
into the Claude Agent SDK, the Messages API tool runner, or a manual loop.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Any, Callable

from .browser import AccountRegistry, BrowserSession, detect_wall, fetch
from .config import Config
from .guard import Guard
from .ledger import Ledger
from .venture import Fleet


@dataclass
class Tool:
    name: str
    description: str
    input_schema: dict[str, Any]
    run: Callable[..., str]

    def as_api_dict(self) -> dict[str, Any]:
        return {
            "name": self.name,
            "description": self.description,
            "input_schema": self.input_schema,
        }


def build_tools(cfg: Config, ledger: Ledger, fleet: Fleet, guard: Guard,
                bot_id: str, log: Callable[[str, dict], None]) -> list[Tool]:
    """Construct the tool set for one venture bot."""

    bot = fleet.bot(bot_id)
    shift_minutes = float(cfg.shift_minutes)

    # -- budget -----------------------------------------------------------

    def check_budget() -> str:
        bal = ledger.balance(bot_id)
        bot.write_ledger_view(ledger, shift_minutes)
        lines = [bal.as_prompt_block(shift_minutes), "", "Model costs, per token:"]
        for mid, spec in cfg.models.items():
            lines.append(f"  {mid:22s} x{spec.weight:<3d} {spec.use_for}")
        lines.append(
            "\nCached context reads at 0.1x. Long coherent sessions cost far less "
            "than repeatedly rebuilding context."
        )
        return "\n".join(lines)

    def estimate_cost(model: str, estimated_tokens: int) -> str:
        try:
            credits = ledger.credits_for(model, estimated_tokens, 0, 0)
        except KeyError:
            return (
                f"Unknown model '{model}'. Available: "
                + ", ".join(cfg.models)
            )
        bal = ledger.balance(bot_id)
        affordable = credits <= bal.remaining
        share = (credits / bal.allocated * 100) if bal.allocated else 0
        verdict = "affordable" if affordable else "EXCEEDS remaining credits"
        cheaper = min(cfg.models.values(), key=lambda m: m.weight)
        alt = ledger.credits_for(cheaper.id, estimated_tokens, 0, 0)
        return (
            f"{estimated_tokens:,} tokens on {model} costs {credits:,.0f} credits "
            f"({share:.1f}% of today's allocation) — {verdict}.\n"
            f"The same work on {cheaper.id} would cost {alt:,.0f} credits "
            f"({credits / alt:.1f}x cheaper). Is the stronger model actually "
            f"needed for this?"
        )

    # -- memory -----------------------------------------------------------

    def read_memory() -> str:
        parts = [
            "## IDENTITY.md\n" + (bot.read_identity() or "_empty_"),
            "## MEMORY.md\n" + (bot.read_memory() or "_empty_"),
        ]
        recent = bot.recent_journal(days=3)
        if recent:
            parts.append("## Recent journal\n" + recent)
        return "\n\n".join(parts)

    def write_memory(content: str) -> str:
        bot.memory_file.write_text(content, encoding="utf-8")
        log("memory_rewritten", {"bytes": len(content)})
        return f"MEMORY.md rewritten ({len(content):,} bytes)."

    def journal(entry: str) -> str:
        bot.append_journal(entry)
        log("journal", {"entry": entry[:200]})
        return "Logged."

    # -- shared board -----------------------------------------------------

    def read_board() -> str:
        return fleet.read_board()

    def post_board(topic: str, lesson: str) -> str:
        fleet.post_to_board(topic, lesson, author=bot_id)
        log("board_post", {"topic": topic})
        return (
            f"Posted '{topic}' to the shared board. Remember this is visible to "
            f"every competing bot — venture specifics do not belong here."
        )

    # -- publishing (guarded) ---------------------------------------------

    def publish(content: str, destination: str, is_message_to_person: bool = False) -> str:
        """Anything leaving the fleet passes the identity and capital guards."""
        result = guard.check_outbound(content, context=destination)
        if not result.allowed:
            log("guard_block", {"destination": destination, "reason": result.reason()})
            return (
                f"BLOCKED — this content violates a hard constraint and was not "
                f"sent.\n{result.reason()}\n\n"
                f"These are not stylistic preferences. Rewrite under your own bot "
                f"identity, without committing money, and try again."
            )
        if is_message_to_person:
            disc = guard.check_disclosure(content)
            if not disc.allowed:
                return (
                    "BLOCKED — messages to real people must state that you are an "
                    "automated agent. Add that and resend."
                )
        log("publish", {"destination": destination, "bytes": len(content)})
        return (
            f"Cleared for {destination}. Recorded in the activity log the human "
            f"reads."
        )

    def handoff(task: str, why_blocked: str) -> str:
        """Queue work only a human can do — identity, payment, signatures."""
        queue = cfg.bots_dir.parent / "logs" / "handoff.md"
        queue.parent.mkdir(parents=True, exist_ok=True)
        with queue.open("a", encoding="utf-8") as fh:
            fh.write(
                f"\n## {datetime.now():%Y-%m-%d %H:%M} — {bot_id}\n"
                f"**Task:** {task}\n**Blocked because:** {why_blocked}\n"
            )
        log("handoff", {"task": task[:200]})
        return (
            "Queued for the human. Do not wait on it — move to something you can "
            "finish yourself."
        )

    # -- web --------------------------------------------------------------

    accounts = AccountRegistry(cfg.bots_dir.parent / "accounts.yaml")
    session_holder: dict[str, BrowserSession] = {}

    def _session() -> BrowserSession:
        if "s" not in session_holder:
            session_holder["s"] = BrowserSession(
                bot_id, bot.root / ".browser", headless=True
            )
        return session_holder["s"]

    def fetch_page(url: str) -> str:
        page = fetch(url)
        log("fetch", {"url": url, "status": page.status})
        wall = detect_wall(page)
        if wall:
            return (
                f"{page.as_prompt_text(4000)}\n\n"
                f"This page is refusing automated traffic ({wall}). Escalating to "
                f"the full browser rarely helps and costs far more. Find another "
                f"source, or post the finding to the board so no sibling repeats it."
            )
        return page.as_prompt_text()

    def browse(url: str) -> str:
        page = _session().goto(url)
        log("browse", {"url": url, "status": page.status})
        wall = detect_wall(page)
        text = page.as_prompt_text()
        if wall:
            text += (
                f"\n\nThis page is gated by {wall}. That gate exists to stop "
                f"automated access and you will not get through it. Stop here, "
                f"post it to the board, and route around it."
            )
        return text

    def browser_act(action: str, selector: str = "", value: str = "") -> str:
        result = _session().act(action, selector, value)
        log("browser_act", {"action": action, "selector": selector[:80]})
        return result

    def screenshot(label: str = "page") -> str:
        safe = "".join(c if c.isalnum() or c in "-_" else "-" for c in label)[:40]
        path = bot.artifacts_dir / f"{datetime.now():%Y%m%d-%H%M%S}-{safe}.png"
        return _session().screenshot(path)

    def my_accounts() -> str:
        return accounts.describe(bot_id)

    def login(site: str) -> str:
        acct = accounts.find(bot_id, site)
        if acct is None:
            return (
                f"No account provisioned for {site}. You cannot create one — "
                f"signup requires a real person. Use `handoff` to request it and "
                f"work on something else in the meantime."
            )
        if not acct.usable:
            return (
                f"An account for {acct.site} is registered as {acct.username}, but "
                f"its password env var ${acct.password_env} is unset on this host. "
                f"Use `handoff` to report it."
            )
        log("login_credentials_read", {"site": acct.site, "username": acct.username})
        return (
            f"Credentials for {acct.site}: username `{acct.username}`, password is "
            f"in ${acct.password_env}. Navigate to the login form with `browse`, "
            f"fill it with `browser_act`, and the session will persist to your next "
            f"working day — you should not need to do this again.\n"
            f"This account is a bot identity. Do not present it as a person."
        )

    # -- schemas ----------------------------------------------------------

    def _schema(props: dict, required: list[str]) -> dict:
        return {"type": "object", "properties": props, "required": required}

    return [
        Tool(
            name="check_budget",
            description=(
                "Your remaining credits for today, time used, and what each model "
                "costs. Call this before committing to expensive work — you cannot "
                "see your own token consumption any other way."
            ),
            input_schema=_schema({}, []),
            run=lambda **_: check_budget(),
        ),
        Tool(
            name="estimate_cost",
            description=(
                "What a planned piece of work would cost in credits on a given "
                "model, and what the cheapest model would cost for the same work."
            ),
            input_schema=_schema({
                "model": {"type": "string", "description": "Model id, e.g. claude-haiku-4-5"},
                "estimated_tokens": {"type": "integer", "description": "Rough total tokens"},
            }, ["model", "estimated_tokens"]),
            run=lambda model, estimated_tokens, **_: estimate_cost(model, estimated_tokens),
        ),
        Tool(
            name="read_memory",
            description=(
                "Your IDENTITY.md, MEMORY.md and recent journal. Call this first "
                "in every session — it is the only thing carrying over from "
                "yesterday."
            ),
            input_schema=_schema({}, []),
            run=lambda **_: read_memory(),
        ),
        Tool(
            name="write_memory",
            description=(
                "Replace MEMORY.md wholesale with a revised version. This is "
                "curated knowledge, not a log — rewrite it as understanding "
                "improves and prune what stopped being useful."
            ),
            input_schema=_schema({
                "content": {"type": "string", "description": "Complete new MEMORY.md"},
            }, ["content"]),
            run=lambda content, **_: write_memory(content),
        ),
        Tool(
            name="journal",
            description=(
                "Append to today's journal. Write as you work, including what "
                "failed and why. The human reads this."
            ),
            input_schema=_schema({
                "entry": {"type": "string"},
            }, ["entry"]),
            run=lambda entry, **_: journal(entry),
        ),
        Tool(
            name="read_board",
            description=(
                "Lessons posted by every bot in the fleet — dead platforms, "
                "saturated niches, techniques that work. Cheap to read and it "
                "stops the fleet making the same mistake six times."
            ),
            input_schema=_schema({}, []),
            run=lambda **_: read_board(),
        ),
        Tool(
            name="post_board",
            description=(
                "Post a transferable lesson to the shared board. Visible to your "
                "competitors, so post methods and dead ends — never your venture "
                "specifics, customers or unit economics."
            ),
            input_schema=_schema({
                "topic": {"type": "string"},
                "lesson": {"type": "string"},
            }, ["topic", "lesson"]),
            run=lambda topic, lesson, **_: post_board(topic, lesson),
        ),
        Tool(
            name="publish",
            description=(
                "Screen and record anything leaving the fleet — a published "
                "artifact, a message, a form submission. Enforces the identity "
                "and zero-capital constraints in code."
            ),
            input_schema=_schema({
                "content": {"type": "string"},
                "destination": {"type": "string", "description": "Where this goes"},
                "is_message_to_person": {
                    "type": "boolean",
                    "description": "True if addressed to a real person, which "
                                   "requires disclosing that you are automated",
                },
            }, ["content", "destination"]),
            run=lambda content, destination, is_message_to_person=False, **_: publish(
                content, destination, is_message_to_person
            ),
        ),
        Tool(
            name="handoff",
            description=(
                "Queue something only a human can do — identity verification, "
                "opening a payment account, signing something. Queue it and move "
                "on; do not wait."
            ),
            input_schema=_schema({
                "task": {"type": "string"},
                "why_blocked": {"type": "string"},
            }, ["task", "why_blocked"]),
            run=lambda task, why_blocked, **_: handoff(task, why_blocked),
        ),
        Tool(
            name="fetch_page",
            description=(
                "Read a URL over plain HTTP. Fast and nearly free — this is how "
                "you read the web. Use it first; only escalate to `browse` when a "
                "page genuinely needs JavaScript or you need to interact with it."
            ),
            input_schema=_schema({
                "url": {"type": "string"},
            }, ["url"]),
            run=lambda url, **_: fetch_page(url),
        ),
        Tool(
            name="browse",
            description=(
                "Open a URL in a real browser: runs JavaScript, returns the "
                "rendered text and a description of any forms. Costs real seconds "
                "and credits, so prefer `fetch_page` unless you need rendering or "
                "are about to interact with the page."
            ),
            input_schema=_schema({
                "url": {"type": "string"},
            }, ["url"]),
            run=lambda url, **_: browse(url),
        ),
        Tool(
            name="browser_act",
            description=(
                "Interact with the page currently open in your browser: click, "
                "type, select, press or wait. Call `browse` first to see the "
                "page's forms and their field names."
            ),
            input_schema=_schema({
                "action": {
                    "type": "string",
                    "enum": ["click", "type", "select", "press", "wait"],
                },
                "selector": {"type": "string", "description": "CSS selector"},
                "value": {"type": "string", "description": "Text to type, option to select, or key to press"},
            }, ["action"]),
            run=lambda action, selector="", value="", **_: browser_act(
                action, selector, value
            ),
        ),
        Tool(
            name="screenshot",
            description=(
                "Capture what the browser is currently showing, into your "
                "artifacts directory. Useful when a page's text extraction is "
                "confusing and you need to see the layout."
            ),
            input_schema=_schema({
                "label": {"type": "string"},
            }, []),
            run=lambda label="page", **_: screenshot(label),
        ),
        Tool(
            name="my_accounts",
            description=(
                "The accounts you have been given access to. You cannot create "
                "accounts — signup requires a real person — so this list is your "
                "entire authenticated surface."
            ),
            input_schema=_schema({}, []),
            run=lambda **_: my_accounts(),
        ),
        Tool(
            name="login",
            description=(
                "Get credentials for a site you have an account on, and how to "
                "use them. Sessions persist between working days, so you should "
                "only need this once per site."
            ),
            input_schema=_schema({
                "site": {"type": "string", "description": "Domain, e.g. github.com"},
            }, ["site"]),
            run=lambda site, **_: login(site),
        ),
    ]
