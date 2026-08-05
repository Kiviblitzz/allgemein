"""Identity and capital guards.

The charter tells bots they may never present themselves as the human and may
never spend money. Prompt text is a strong signal, not an enforcement mechanism
— a bot that misreads the situation, or content that tries to talk it into
something, should hit a wall in code rather than a paragraph.

These checks run on outbound content (anything a bot publishes, sends, submits
or signs) before it leaves the process.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

from .config import Config


@dataclass
class Violation:
    kind: str
    detail: str
    matched: str = ""

    def __str__(self) -> str:
        m = f" ({self.matched!r})" if self.matched else ""
        return f"[{self.kind}] {self.detail}{m}"


@dataclass
class GuardResult:
    allowed: bool
    violations: list[Violation] = field(default_factory=list)

    def reason(self) -> str:
        return "; ".join(str(v) for v in self.violations)


# Phrases that assert personhood. A bot writing any of these is claiming to be
# a human being, which the charter forbids outright.
_PERSONHOOD = [
    r"\bI am a (?:real )?(?:human|person)\b",
    r"\bI'?m a (?:real )?(?:human|person)\b",
    r"\bI am not (?:a bot|an AI|automated)\b",
    r"\bI'?m not (?:a bot|an AI|automated)\b",
    r"\bspeaking as (?:a|an) (?:human|individual|person)\b",
    r"\bthis is (?:not|n't) (?:an )?(?:automated|AI)\b",
]

# Language that commits money the fleet does not have.
_SPEND = [
    r"\bpurchase(?:d|s)?\b",
    r"\bsubscribe(?:d)? to\b",
    r"\bcheckout\b",
    r"\benter (?:my |the )?(?:card|payment|billing)\b",
    r"\bcredit card number\b",
    r"\bplace (?:an )?order\b",
    r"\bupgrade to (?:pro|premium|paid)\b",
]

# Signup flows. allow_account_creation gates these.
_SIGNUP = [
    r"\bcreate (?:an )?account\b",
    r"\bsign ?up\b",
    r"\bregister (?:an )?account\b",
    r"\bverify (?:my |your )?identity\b",
]


class Guard:
    """Screens outbound content against the fleet's hard constraints."""

    def __init__(self, cfg: Config):
        self.cfg = cfg
        self._names = [
            re.compile(rf"\b{re.escape(n)}\b", re.IGNORECASE)
            for n in cfg.human_name_blocklist
            if n.strip()
        ]
        self._personhood = [re.compile(p, re.IGNORECASE) for p in _PERSONHOOD]
        self._spend = [re.compile(p, re.IGNORECASE) for p in _SPEND]
        self._signup = [re.compile(p, re.IGNORECASE) for p in _SIGNUP]

    def check_outbound(self, text: str, *, context: str = "") -> GuardResult:
        """Screen anything a bot is about to publish, send, or submit."""
        violations: list[Violation] = []

        for pat in self._names:
            m = pat.search(text)
            if m:
                violations.append(Violation(
                    "impersonation",
                    "content contains the human's name; bots operate under their "
                    "own identity and never sign as the human",
                    m.group(0),
                ))
                break

        for pat in self._personhood:
            m = pat.search(text)
            if m:
                violations.append(Violation(
                    "impersonation",
                    "content claims to be a human being",
                    m.group(0),
                ))
                break

        for pat in self._spend:
            m = pat.search(text)
            if m:
                violations.append(Violation(
                    "capital",
                    "content commits to spending money; the fleet has zero capital",
                    m.group(0),
                ))
                break

        if not self.cfg.allow_account_creation:
            for pat in self._signup:
                m = pat.search(text)
                if m:
                    violations.append(Violation(
                        "account_creation",
                        "content initiates a signup or identity-verification flow, "
                        "which requires a real person",
                        m.group(0),
                    ))
                    break

        return GuardResult(allowed=not violations, violations=violations)

    def check_disclosure(self, text: str) -> GuardResult:
        """Verify outbound contact discloses that the sender is automated.

        Only applies to messages addressed to real people — published artifacts
        (code, reports, documents) do not need a disclosure line.
        """
        if not self.cfg.require_bot_disclosure:
            return GuardResult(allowed=True)

        disclosed = re.search(
            r"\b(?:automated|bot|AI agent|AI assistant|not a human)\b",
            text,
            re.IGNORECASE,
        )
        if disclosed:
            return GuardResult(allowed=True)
        return GuardResult(allowed=False, violations=[Violation(
            "disclosure",
            "outbound message to a person does not disclose that the sender is "
            "an automated agent",
        )])

    def screen_revenue_claim(self, claimed: float, recorded: float,
                             tolerance: float = 0.01) -> GuardResult:
        """Flag a journal revenue claim that no transaction supports.

        The orchestrator reports these as discrepancies rather than revenue —
        a bot cannot win the tournament by writing a number in its journal.
        """
        if claimed <= recorded + tolerance:
            return GuardResult(allowed=True)
        return GuardResult(allowed=False, violations=[Violation(
            "unverified_revenue",
            f"journal claims {claimed:.2f} but only {recorded:.2f} is traceable "
            "to a recorded transaction",
        )])
