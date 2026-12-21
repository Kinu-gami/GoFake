"""Finds and judges links, including ones written without a scheme.

Links are never made clickable in the feed, which removes most of the reason to post a bad one.
"""

import re
from typing import NamedTuple

_SCHEME_URL = re.compile(r"""\b(?:https?|ftp)://[^\s<>"']+""", re.I)
_BARE_URL = re.compile(
    r"(?<![@a-z0-9_.])(?:www\.)?(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.){1,10}"
    r"(?:com|net|org|info|biz|io|co|app|dev|xyz|top|shop|store|online|site|club|live|link|click|icu|vip|ru|cn"
    r"|tk|ml|ga|cf|gq|ly|gg|gl|ws|cc|zip|mov)"
    r"""(?:/[^\s<>"']*)?(?![a-z0-9_@])""",
    re.I,
)
_DANGEROUS_SCHEME = re.compile(r"\b(?:javascript|vbscript|data:text/html|file)\s{0,5}:", re.I)
_RISKY_FILE = re.compile(r"\.(?:exe|scr|apk|bat|cmd|msi|dmg|jar|vbs|ps1)\Z", re.I)

_SHORTENERS = set(
    "bit.ly tinyurl.com t.co goo.gl is.gd ow.ly buff.ly cutt.ly rb.gy shorturl.at tiny.cc "
    "rebrand.ly t.ly s.id v.gd adf.ly bl.ink".split()
)
_RISKY_TLDS = set("tk ml ga cf gq top icu click zip mov cam rest country kim work".split())
_TRUSTED = (
    "wikipedia.org youtube.com youtu.be spotify.com who.int nhs.uk samaritans.org findahelpline.com "
    "988lifeline.org github.com bbc.com bbc.co.uk nytimes.com theguardian.com"
).split()
# Names phishing pages borrow, and the domains that may legitimately use them.
_BRANDS = {
    "paypal": ["paypal.com"],
    "amazon": ["amazon.com", "amazon.co.uk", "amazon.in"],
    "apple": ["apple.com"],
    "icloud": ["icloud.com"],
    "microsoft": ["microsoft.com"],
    "netflix": ["netflix.com"],
    "instagram": ["instagram.com"],
    "facebook": ["facebook.com"],
    "whatsapp": ["whatsapp.com"],
    "coinbase": ["coinbase.com"],
    "binance": ["binance.com"],
    "metamask": ["metamask.io"],
    "google": ["google.com", "google.co.in", "google.co.uk"],
}


class Link(NamedTuple):
    scheme: str
    credentials: bool
    host: str
    port: str
    path: str


def _parse(raw: str) -> Link:
    """Reads an address the way browsers do, which accept backslashes and extra slashes."""
    scheme, _, rest = raw.partition("://")
    rest = rest.replace("\\", "/").lstrip("/")
    authority, path = re.fullmatch(r"([^/?#]*)([^?#]*).*", rest, re.S).groups()
    _, at, host_port = authority.rpartition("@")
    host, port = re.fullmatch(r"(\[[^\]]*\]|[^:]*):?(.*)", host_port, re.S).groups()
    return Link(scheme.lower(), bool(at), host.lower().rstrip("."), port, path)


def extract_links(text: str) -> list[Link]:
    found: dict[Link, None] = {}

    def add(raw: str) -> None:
        cleaned = raw.rstrip(".,!?;:)]}")
        found[_parse(cleaned if "://" in cleaned[:9] else f"http://{cleaned}")] = None

    def take(match: re.Match) -> str:
        add(match[0])
        return " "

    rest = _SCHEME_URL.sub(take, text)
    for match in _BARE_URL.finditer(rest):
        add(match[0])
    return list(found)


def _is_or_under(host: str, domain: str) -> bool:
    return host == domain or host.endswith(f".{domain}")


def classify_link(link: Link) -> str:
    """'trusted', 'unknown' or 'suspicious'."""
    host = link.host.removeprefix("www.")
    last = host.rsplit(".", 1)[-1]
    if (
        link.credentials  # https://paypal.com@evil.example
        or len(host) > 253
        or not re.fullmatch(r"[a-z0-9_-]+(?:\.[a-z0-9_-]+)*", host)  # IPv6, other alphabets, escapes
        or re.fullmatch(r"\d+|0x[0-9a-f]*", last)  # an IP address, in any of its spellings
        or "xn--" in host  # look-alike alphabets
        or link.port not in ("", "80", "443")
        or host in _SHORTENERS  # hides the real destination
        or last in _RISKY_TLDS
        or _RISKY_FILE.search(link.path)
    ):
        return "suspicious"
    for brand, domains in _BRANDS.items():
        if brand in host and not any(_is_or_under(host, d) for d in domains):
            return "suspicious"
    return "trusted" if any(_is_or_under(host, d) for d in _TRUSTED) else "unknown"


def has_dangerous_scheme(text: str) -> bool:
    return bool(_DANGEROUS_SCHEME.search(text))
