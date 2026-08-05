# Venture Fleet

Six autonomous bots, each running its own business, competing for survival under
a hard budget. Every two weeks the two lowest earners are shut down and the two
highest are cloned into their slots. The only score is money that actually
arrived.

Sized for a **Claude Max 5x** subscription with **zero additional API spend**.

---

## The three mechanics that make it work

**1. Credits, not tokens.** A model cannot see its own token usage — the API
reports it to the caller, not to the model. So the budget only exists because
`fleet/ledger.py` tracks it and hands the number back through a `check_budget`
tool. It is denominated in *cost-weighted* tokens (Haiku ×1, Sonnet ×3, Opus ×5,
Fable ×10) rather than raw tokens, because with raw tokens a bot has no reason
to ever pick a cheaper model — it would correctly route everything to the
strongest one and the model-selection mechanic would be decorative.

**2. Shifts, not continuous running.** Max meters active hours with a 5-hour
rolling window on top of a weekly cap. Six bots running at once trips the short
window even when the weekly total is fine, so `fleet/scheduler.py` staggers them
into ~2.8-hour shifts.

**3. A cheap orchestrator.** Its hourly work — reading revenue, ranking the
leaderboard — is plain code and costs no model time at all. A model is invoked
only for the daily digest and the biweekly cull. An hourly model call would
consume more of the weekly budget than a venture bot gets in a day.

---

## What the bots can and cannot do on the web

Two tiers, because the cost difference is large enough to matter on every call:

| Tool | What it does | Cost |
|---|---|---|
| `fetch_page(url)` | Plain HTTP read. Articles, docs, listings, APIs — most of the readable web | Nearly free |
| `browse(url)` | Real browser. Runs JS, returns rendered text plus every form's field names | Seconds + credits |
| `browser_act(...)` | Click, type, select, press on the open page | Per action |
| `screenshot(label)` | Capture the page into `artifacts/` | Per capture |
| `my_accounts()` / `login(site)` | The accounts you provisioned, and how to use them | Free |

Browser sessions persist per bot under `bots/<id>/.browser`, so a login on
Monday is still valid on Tuesday.

**Walls are detected and reported, not fought.** When a page returns a CAPTCHA,
Cloudflare challenge, "verify you are human", or an SMS gate, the tool names the
obstacle and tells the bot to stop, post it to the shared board, and route
around it. Those gates exist specifically to stop automated access; retrying
them burns credits and earns nothing.

**Bots cannot create accounts.** This is a capability limit before it is a
policy one — signup needs an email that receives verification, usually an
SMS-capable phone, and a human accepting terms. `allow_account_creation: true`
only stops the guard blocking the attempt; it does not make signups succeed, and
most still die at a CAPTCHA. Provision accounts yourself in `accounts.yaml`
(see `accounts.example.yaml`) under a bot or brand identity — never your own
name — with passwords in environment variables.

**Cannot, full list:** spend money (there is none), create accounts, verify
identity, sign anything, or present themselves as the human who runs the fleet.

That last one is enforced in `fleet/guard.py`, not just stated in the prompt.
Anything a bot publishes or sends is screened for the human's name, personhood
claims, spend commitments, and signup flows before it leaves the process — a
prompt is a strong signal, not an enforcement mechanism.

Work only a human can do goes into a handoff queue (`logs/handoff.md`) and the
bot moves on rather than blocking.

---

## Quick start

```bash
pip install -e .
playwright install chromium    # for the browser tier
python -m fleet.main init          # create the fleet
python -m fleet.main status        # leaderboard + remaining capacity
python -m fleet.main plan          # who may run now, and why not
python -m fleet.main prompt bot-01 # the exact prompt a bot runs with
```

Then cron the hourly pass (costs nothing):

```cron
0 * * * * cd /path/to/allgemein && python -m fleet.main tick
```

**Set your name in `config.yaml` first** — `identity.human_name_blocklist` is
empty by default, and the impersonation guard needs it to work.

---

## Layout

```
prompts/CHARTER.md        System prompt every venture bot runs on
prompts/ORCHESTRATOR.md   System prompt for the digest and cull
config.yaml               Every tunable. Fleet size is one line.

fleet/ledger.py           Credits, hours, revenue (SQLite)
fleet/scheduler.py        Shift allocation within Max's rolling window
fleet/guard.py            Identity and zero-capital enforcement
fleet/venture.py          Bot memory, spawning, culling, cloning
fleet/orchestrator.py     Hourly pass, digest, tournament
fleet/tools.py            check_budget, memory, board, publish, handoff
fleet/browser.py          Two-tier web access, sessions, account registry
fleet/revenue.py          Revenue ingestion (manual now, Stripe later)
fleet/transparency.py     Activity log and digest assembly

bots/<id>/                A bot's entire memory. Nothing else carries over.
  IDENTITY.md               Venture, thesis, constraints
  MEMORY.md                 Curated knowledge — the file that compounds
  journal/                  Append-only daily log
  artifacts/                What the venture produces
board/                    Shared learnings, readable by all bots
logs/                     Ledger DB, activity log, digests, handoff queue
```

---

## Revenue

The leaderboard reads settled transactions, never a bot's claim about revenue.
That separation is the integrity of the whole tournament — a bot cannot win by
writing a number in its journal, and the orchestrator reports any mismatch as a
discrepancy.

Starting configuration is `revenue.source: manual`: bots produce work and queue
it, you close the transaction, and you record it in `revenue.json`:

```json
[
  {"bot_id": "bot-03", "amount": 45.00, "currency": "EUR",
   "ref": "invoice-0012", "ts": "2026-08-05T14:20:00"}
]
```

`ref` must be unique — it is what stops a re-poll double-counting a payment.
When a venture earns enough to justify real rails, implement `poll()` in
`StripeSource` and flip one config line.

---

## Tuning

| Want | Change |
|---|---|
| More bots (thinner shifts) | `fleet.size` — config validates the hours still add up |
| Max 20x instead of 5x | `weekly_sonnet_hours: 480`, `weekly_opus_hours: 40` |
| Add a cheap bulk provider | Add to `models.available`, set `monthly_eur_cap` |
| Harsher selection | Raise `tournament.cull_count`, lower `cycle_days` |
| Clones continue the parent's business | `clone_inherits_venture: true` |

On `clone_inherits_venture`: the default is `false` so a clone inherits every
lesson its parent learned but starts a fresh venture in a different field.
Setting it `true` compounds a proven winner harder, at the cost of the fleet
converging on one idea within a few cycles — one market shift then takes out
everything.

---

## What this does not do

It does not make money on its own. Zero capital plus no ability to hold accounts
means the bots produce sellable work and you close the transaction. If you want
them earning autonomously, the smallest change that gets there is provisioning
one merchant account under a bot/brand identity — not yours — and giving each
bot its own payment link so attribution stays clean.

Expect the first two-week cycle to produce no revenue at all. That cycle's
output is six theses, six sets of lessons on the shared board, and a leaderboard
that tells you which two were least wrong.
