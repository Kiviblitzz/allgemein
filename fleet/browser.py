"""Browser and web access.

Two tiers, deliberately. Fetching a page over HTTP costs almost nothing and
handles most of the web; driving a real browser costs real seconds and real
credits. Bots reach for `fetch` first and escalate to `browse` only when a page
genuinely needs rendering or interaction — the charter tells them to, and the
cost difference reported back to them makes it stick.

Each bot gets a persistent browser profile, so a session it logs into on Monday
is still logged in on Tuesday without re-authenticating.
"""

from __future__ import annotations

import json
import os
import re
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

# Playwright is imported lazily so the fleet's non-browser commands (init,
# status, tick) work without a browser installed.
_PLAYWRIGHT_HINT = (
    "Playwright is not installed. Run:\n"
    "    pip install playwright && playwright install chromium"
)


@dataclass
class Account:
    """A credential the human provisioned. Bots use these; they never mint them."""

    site: str
    username: str
    password_env: str
    note: str = ""
    is_bot_identity: bool = True

    @property
    def password(self) -> str | None:
        return os.environ.get(self.password_env)

    @property
    def usable(self) -> bool:
        return bool(self.password)


class AccountRegistry:
    """Accounts the human created, which bots may log into.

    Passwords live in environment variables, never in the file. The registry
    stores only which env var holds which credential, so `accounts.yaml` is
    safe to read and diff even though it maps the fleet's whole access surface.
    """

    def __init__(self, path: Path):
        self.path = Path(path)
        self._accounts: dict[str, list[Account]] = {}
        self._load()

    def _load(self) -> None:
        if not self.path.exists():
            return
        import yaml

        raw = yaml.safe_load(self.path.read_text(encoding="utf-8")) or {}
        for bot_id, entries in (raw.get("accounts") or {}).items():
            self._accounts[bot_id] = [
                Account(
                    site=e["site"],
                    username=e["username"],
                    password_env=e["password_env"],
                    note=e.get("note", ""),
                    is_bot_identity=e.get("is_bot_identity", True),
                )
                for e in entries
            ]

    def for_bot(self, bot_id: str) -> list[Account]:
        return self._accounts.get(bot_id, []) + self._accounts.get("shared", [])

    def find(self, bot_id: str, url_or_site: str) -> Account | None:
        host = urlparse(url_or_site).netloc or url_or_site
        host = host.lower().removeprefix("www.")
        for acct in self.for_bot(bot_id):
            site = acct.site.lower().removeprefix("www.")
            if site in host or host in site:
                return acct
        return None

    def describe(self, bot_id: str) -> str:
        accounts = self.for_bot(bot_id)
        if not accounts:
            return (
                "No accounts provisioned for you.\n"
                "You cannot create accounts yourself — signup requires a real "
                "person. If a venture needs one, use the handoff tool to ask for "
                "it and work on something else meanwhile."
            )
        lines = ["Accounts you may use:"]
        for a in accounts:
            state = "ready" if a.usable else f"MISSING ${a.password_env}"
            lines.append(f"  {a.site:28s} as {a.username:20s} [{state}] {a.note}")
        return "\n".join(lines)


@dataclass
class PageResult:
    url: str
    status: int
    title: str = ""
    text: str = ""
    links: list[str] = field(default_factory=list)
    forms: list[dict[str, Any]] = field(default_factory=list)
    error: str = ""
    rendered: bool = False

    def as_prompt_text(self, max_chars: int = 12_000) -> str:
        if self.error:
            return f"Failed to load {self.url}: {self.error}"
        body = self.text[:max_chars]
        truncated = "\n\n[...truncated]" if len(self.text) > max_chars else ""
        head = (
            f"{self.url} ({self.status})"
            f"{' [rendered]' if self.rendered else ' [plain fetch]'}\n"
            f"{self.title}\n{'-' * 60}\n"
        )
        tail = ""
        if self.forms:
            tail += "\n\nForms on this page:\n" + json.dumps(self.forms, indent=2)
        return head + body + truncated + tail


def _clean_html(html: str) -> tuple[str, str]:
    """Strip a page to readable text. Title, body."""
    title = ""
    m = re.search(r"<title[^>]*>(.*?)</title>", html, re.I | re.S)
    if m:
        title = re.sub(r"\s+", " ", m.group(1)).strip()

    text = re.sub(r"<(script|style|noscript|svg)[^>]*>.*?</\1>", " ", html,
                  flags=re.I | re.S)
    text = re.sub(r"<br\s*/?>|</p>|</div>|</li>|</tr>|</h[1-6]>", "\n", text, flags=re.I)
    text = re.sub(r"<[^>]+>", " ", text)
    text = (text.replace("&nbsp;", " ").replace("&amp;", "&")
                .replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", '"')
                .replace("&#39;", "'"))
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n\s*\n\s*\n+", "\n\n", text).strip()
    return title, text


def fetch(url: str, timeout: int = 20) -> PageResult:
    """Plain HTTP fetch. Cheap and fast; handles most of the readable web."""
    import urllib.error
    import urllib.request

    req = urllib.request.Request(url, headers={
        # Disclosed, per the charter. A site that blocks this is telling you
        # it does not want automated traffic — believe it rather than evading it.
        "User-Agent": "VentureFleetBot/0.1 (autonomous agent; +contact via site owner)",
        "Accept": "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8",
    })
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            status = resp.status
            ctype = resp.headers.get("Content-Type", "")
            raw = resp.read(4_000_000).decode("utf-8", errors="replace")
    except urllib.error.HTTPError as exc:
        return PageResult(url=url, status=exc.code, error=f"HTTP {exc.code} {exc.reason}")
    except Exception as exc:  # noqa: BLE001 — surface any transport failure to the bot
        return PageResult(url=url, status=0, error=str(exc))

    if "json" in ctype:
        return PageResult(url=url, status=status, title="(json)", text=raw)

    title, text = _clean_html(raw)
    links = list(dict.fromkeys(re.findall(r'href=["\'](https?://[^"\']+)', raw)))[:80]
    return PageResult(url=url, status=status, title=title, text=text, links=links)


class BrowserSession:
    """A persistent Playwright context, one per bot.

    Storage state is kept on disk so a login survives between sessions — a bot
    that authenticates once does not spend tomorrow's credits doing it again.
    """

    def __init__(self, bot_id: str, profile_dir: Path, headless: bool = True):
        self.bot_id = bot_id
        self.profile_dir = Path(profile_dir)
        self.profile_dir.mkdir(parents=True, exist_ok=True)
        self.headless = headless
        self._pw = None
        self._browser = None
        self._context = None
        self._page = None

    def _ensure(self):
        if self._page is not None:
            return self._page
        try:
            from playwright.sync_api import sync_playwright
        except ImportError as exc:
            raise RuntimeError(_PLAYWRIGHT_HINT) from exc

        self._pw = sync_playwright().start()
        launch: dict[str, Any] = {"headless": self.headless}

        # Playwright resolves its own browser build by default. An explicit
        # path covers hosts where the bundled build and the installed
        # playwright version disagree.
        explicit = os.environ.get("PLAYWRIGHT_CHROMIUM_PATH")
        if explicit:
            launch["executable_path"] = explicit

        # Chromium does not inherit HTTPS_PROXY from the environment the way
        # HTTP clients do — it has to be passed at launch. Without this, every
        # page silently returns empty on a host that requires a proxy.
        proxy = (os.environ.get("HTTPS_PROXY") or os.environ.get("https_proxy")
                 or os.environ.get("HTTP_PROXY") or os.environ.get("http_proxy"))
        if proxy:
            launch["proxy"] = {"server": proxy}
            bypass = os.environ.get("NO_PROXY") or os.environ.get("no_proxy")
            if bypass:
                launch["proxy"]["bypass"] = bypass

        self._browser = self._pw.chromium.launch(**launch)

        state_file = self.profile_dir / "storage_state.json"
        self._context = self._browser.new_context(
            storage_state=str(state_file) if state_file.exists() else None,
            user_agent=(
                "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
                "(KHTML, like Gecko) Chrome/126.0 Safari/537.36 VentureFleetBot/0.1"
            ),
            viewport={"width": 1440, "height": 900},
        )
        self._page = self._context.new_page()
        return self._page

    def goto(self, url: str, wait_ms: int = 1500) -> PageResult:
        page = self._ensure()
        try:
            resp = page.goto(url, wait_until="domcontentloaded", timeout=30_000)
            page.wait_for_timeout(wait_ms)
            html = page.content()
            title, text = _clean_html(html)
            return PageResult(
                url=page.url,
                status=resp.status if resp else 0,
                title=title or page.title(),
                text=text,
                forms=self._describe_forms(page),
                rendered=True,
            )
        except Exception as exc:  # noqa: BLE001
            return PageResult(url=url, status=0, error=str(exc), rendered=True)

    @staticmethod
    def _describe_forms(page) -> list[dict[str, Any]]:
        """Enumerate interactive elements so a bot can act without guessing."""
        try:
            return page.evaluate("""() => {
                const out = [];
                document.querySelectorAll('form').forEach((f, i) => {
                    const fields = [];
                    f.querySelectorAll('input,select,textarea').forEach(el => {
                        if (el.type === 'hidden') return;
                        fields.push({
                            name: el.name || el.id || '',
                            type: el.type || el.tagName.toLowerCase(),
                            placeholder: el.placeholder || '',
                            required: el.required || false,
                        });
                    });
                    const btn = f.querySelector('button,input[type=submit]');
                    out.push({
                        index: i,
                        action: f.action || '',
                        fields: fields.slice(0, 25),
                        submit: btn ? (btn.innerText || btn.value || 'submit').trim() : '',
                    });
                });
                return out.slice(0, 8);
            }""")
        except Exception:  # noqa: BLE001
            return []

    def act(self, action: str, selector: str = "", value: str = "") -> str:
        page = self._ensure()
        try:
            if action == "click":
                page.click(selector, timeout=15_000)
                page.wait_for_timeout(1200)
                return f"Clicked {selector}. Now at {page.url}"
            if action == "type":
                page.fill(selector, value, timeout=15_000)
                return f"Filled {selector}."
            if action == "select":
                page.select_option(selector, value, timeout=15_000)
                return f"Selected {value} in {selector}."
            if action == "press":
                page.press(selector or "body", value or "Enter", timeout=15_000)
                page.wait_for_timeout(1200)
                return f"Pressed {value or 'Enter'}. Now at {page.url}"
            if action == "wait":
                page.wait_for_timeout(int(value or 2000))
                return "Waited."
            return f"Unknown action '{action}'. Use click, type, select, press or wait."
        except Exception as exc:  # noqa: BLE001
            return f"Action failed: {exc}"

    def screenshot(self, path: Path) -> str:
        page = self._ensure()
        path.parent.mkdir(parents=True, exist_ok=True)
        try:
            page.screenshot(path=str(path), full_page=False)
            return f"Screenshot saved to {path}"
        except Exception as exc:  # noqa: BLE001
            return f"Screenshot failed: {exc}"

    def save_state(self) -> None:
        """Persist cookies and storage so logins survive to the next session."""
        if self._context is None:
            return
        try:
            self._context.storage_state(path=str(self.profile_dir / "storage_state.json"))
        except Exception:  # noqa: BLE001
            pass

    def close(self) -> None:
        self.save_state()
        for obj in (self._context, self._browser):
            try:
                if obj:
                    obj.close()
            except Exception:  # noqa: BLE001
                pass
        try:
            if self._pw:
                self._pw.stop()
        except Exception:  # noqa: BLE001
            pass
        self._pw = self._browser = self._context = self._page = None


# Signals that a page is refusing automated traffic. Worth naming explicitly:
# a bot that recognises the wall stops burning credits against it and posts the
# finding to the board instead.
_WALL_MARKERS = [
    (r"\bcaptcha\b|recaptcha|hcaptcha|turnstile", "CAPTCHA"),
    (r"cloudflare|checking your browser|cf-challenge", "Cloudflare challenge"),
    (r"verify (?:your |you are )?(?:human|not a robot)", "human verification"),
    (r"unusual traffic|automated (?:queries|traffic|access)", "bot detection"),
    (r"enter (?:the )?(?:code|verification code) (?:we )?sent", "SMS/email verification"),
    (r"access denied|403 forbidden|blocked", "access denied"),
]


def detect_wall(page: PageResult) -> str | None:
    """Name the obstacle, if the page is one."""
    haystack = f"{page.title} {page.text[:4000]} {page.error}".lower()
    for pattern, label in _WALL_MARKERS:
        if re.search(pattern, haystack):
            return label
    return None
