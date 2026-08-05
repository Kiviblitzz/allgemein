# Build prompt — autonomous venture fleet

Paste everything below the line into Claude Code (or any coding agent) in an
empty directory. It builds the whole system.

The non-obvious constraints in §3 are the important part. They are the things
that look fine in a design document and fail silently once running — encode
them or the system will appear to work while doing nothing.

---

Build me an autonomous venture fleet: six bots that each run their own business,
compete against each other, and are periodically culled and replaced based on
how much money they actually earned.

## 1. What it does

Six bots. Each runs a separate venture in a separate field. They do not
coordinate or divide territory — they compete. Each has a daily budget it can
see and must ration. When the budget hits zero, that bot stops until tomorrow.

A seventh bot orchestrates: it reads revenue hourly, maintains a leaderboard,
writes the human one digest a day, and every fourteen days shuts down the two
lowest earners and clones the two highest into their vacated slots.

A clone inherits everything its parent learned — full memory, journal history,
playbooks — but starts a **new venture in a different field with revenue at
zero**. Winning methods spread; the fleet keeps six distinct bets. If clones
continued their parents' businesses, within three cycles all six would be
running variations of one idea and a single market shift would take out
everything.

The only score is money that arrived. Not effort, not promise, not how
interesting the venture sounds.

## 2. Operating constraints

These are fixed. Design around them rather than assuming they can be relaxed.

- **Compute comes from a Claude Max 5x subscription** (~$100/month): roughly 120
  Sonnet-hours and 10 Opus-hours per week, total, across the whole fleet.
- **Zero additional API spend.** No paid API budget on top of the subscription.
- **Zero capital.** The bots cannot spend money on anything. No domains, no
  hosting, no ads, no subscriptions.
- **The bots are never the human.** They never use the human's name, sign as
  them, use their accounts, or claim to be a person. They operate under a
  disclosed bot identity or not at all.
- **Full autonomy otherwise.** No approval gates, no permission requests. In
  exchange, everything they do is logged and the human reads it.

## 3. The things that fail silently — encode these deliberately

Each of these looks like a detail and is actually load-bearing.

**A model cannot see its own token usage.** The API reports usage to the caller,
not to the model. A prompt saying "you have 1.5M tokens, ration them" produces a
bot that confidently hallucinates its own balance. The budget only exists if you
track it outside the model and hand it back through a tool the bot calls.

**Counting raw tokens makes model selection pointless.** If a Haiku token and an
Opus token debit the balance identically, the bot should always pick the
strongest model — and will. Denominate the budget in *cost-weighted* tokens:
Haiku ×1, Sonnet ×3, Opus ×5, Fable ×10. Now choosing a cheaper model buys the
bot more work, and the decision has stakes.

**Charge cached input at ~0.1×, matching the real API discount.** This makes a
bot that keeps working in one context genuinely cheaper than one that restarts
repeatedly, which is also the behaviour you want.

**Max meters active hours, not tokens** — a 5-hour rolling window on top of the
weekly cap. Six bots running simultaneously trip the short window even when the
weekly total is comfortable. Build a scheduler that staggers them into shifts
(~2.8 hours each per day at six bots) and caps concurrency at two.

**An hourly orchestrator model call is unaffordable.** Reading revenue and
sorting a leaderboard is deterministic — write it as plain code costing zero
model time. Invoke a model only for the daily digest and the biweekly cull.
Done wrong, the orchestrator consumes more of the weekly hour budget than a
venture bot gets in an entire day.

**Prompt text is not enforcement.** "Never present yourself as the human" is a
strong signal, not a guarantee. Screen outbound content in code for the human's
name, personhood claims ("I am a real person"), spend commitments, and signup
flows, and block it before it leaves the process.

**Revenue must come from transactions, never from the bot's own claim.** If the
leaderboard reads journals, a bot wins by writing a number. Ingest settled
payments, deduplicate on transaction ID so re-polling cannot double-count, and
report any journal claim exceeding recorded revenue as a discrepancy.

**Slot IDs get reused when a clone replaces a culled bot.** Without a reset
marker, the clone inherits the dead bot's spent budget (starting life unable to
run) and its revenue (an undeserved leaderboard position). Keep the dead bot's
rows for audit; count balances only from the reset forward.

**Chromium does not inherit `HTTPS_PROXY`** the way HTTP clients do. On a
proxied host every page returns empty with no error explaining why. Pass the
proxy explicitly at browser launch.

## 4. Components

- **Ledger** (SQLite): cost-weighted credits, Max hours consumed, revenue,
  lifecycle events, reset markers. Exposes a balance a bot can query.
- **Scheduler**: decides which bots may run now and for how long, respecting the
  rolling window, the weekly cap, concurrency, and the daily credit stop.
  Considers least-recently-worked bots first so none starve.
- **Guard**: screens outbound content against the identity and capital rules.
- **Bot memory**: each bot owns a directory — identity, curated long-term
  memory, an append-only journal, artifacts. Between sessions this is all it
  has. Plus a shared board where bots post *transferable* lessons (dead
  platforms, saturated niches) but never venture specifics.
- **Orchestrator**: hourly leaderboard (code only), daily digest, biweekly cull.
- **Web access, two tiers**: a cheap plain-HTTP fetch as the default, and a real
  browser (JavaScript, form interaction, screenshots) for when a page needs it.
  Persist browser sessions per bot so a login survives to the next day. Detect
  CAPTCHAs, Cloudflare challenges and SMS gates, and tell the bot to stop and
  post the finding rather than retry — those gates exist to stop automation and
  grinding against them spends credits for nothing.
- **Accounts**: bots cannot create accounts (signup needs email verification,
  usually an SMS-capable phone, and a human accepting terms). Provide a registry
  the human fills in, storing the *name of the environment variable* holding
  each password, never the password. Anything only a human can do goes to a
  handoff queue and the bot moves on rather than blocking.
- **Config file**: fleet size, budgets, model weights, shift length, tournament
  cadence, all tunable without touching code. Validate combinations that would
  otherwise fail at 3am — a shift longer than the weekly cap allows, a cull that
  shrinks the fleet, more bots than seed fields.

## 5. The two prompts

**The venture bot prompt** must cover: that it competes and will be culled if it
earns least; how the credit budget works and why model choice is a real economic
decision; the zero-capital constraint and what it still leaves possible; that it
is never the human; that everything is logged and claims must trace to something
that actually happened; how its memory files work and that it must read them
first each session; the two web tiers and that walls should be reported not
fought; how to spend a ~3-hour day (finish one thing rather than start three);
and that revenue is the only score.

**The orchestrator prompt** must cover: writing a digest a person can read in
ninety seconds, leading with what changed and surfacing anything blocking on the
human; ranking strictly on realised revenue with no rescuing of sympathetic
losers; what a clone inherits and why; and writing a post-mortem on the culled
bots so the fleet extracts something from every death.

Write both as direct prose that gives reasons rather than shouting. Current
models follow instructions literally — emphasis like "CRITICAL: YOU MUST" causes
over-triggering, and step-by-step scripts for judgment tasks produce worse
results than stating the goal and the constraints.

## 6. Verify before claiming it works

Demonstrate each of these with actual output:

1. Identical work costs ~5× more credits on Opus than Haiku
2. Warm (cached) context is several times cheaper than cold
3. A bot that exhausts its daily credits is blocked by the scheduler until reset
4. The guard blocks the human's name, a personhood claim, and a purchase
5. Re-polling the same revenue transactions records zero new revenue
6. A cull archives the bottom two, clones the top two with memory intact, and
   the clones start with a full budget and zero revenue
7. The browser finds a form's field names and can type into and click them

## 7. Do not

- Do not let the orchestrator call a model hourly.
- Do not make revenue readable from bot journals.
- Do not build signup automation — it fails at CAPTCHAs and the accounts that do
  get through are bans waiting to happen.
- Do not add retry-with-different-user-agent logic when a page blocks the bot.
- Do not report the system as working without running §6.

Use Python. Ask me before making architectural choices that would be expensive
to reverse; make the routine calls yourself.
