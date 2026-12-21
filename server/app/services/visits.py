"""How many people open GoFake each day, and what sent them. Nothing about any one visitor is kept.

The browser says so once a day, with the name of the site that linked here (google.com, t.co…), a `?ref=`
tag from a shared link, or that it came through an invite. Each day keeps only totals per source.
"""

import re
from datetime import timedelta

from ..clock import now
from ..database import db

# (what the address ends with, name, kind). `?ref=` tags match the names and the extra words.
_SOURCES = [
    (("google.",), "Google", "search", ()),
    (("bing.com",), "Bing", "search", ()),
    (("duckduckgo.com",), "DuckDuckGo", "search", ()),
    (("yahoo.",), "Yahoo", "search", ()),
    (("yandex.",), "Yandex", "search", ()),
    (("baidu.com",), "Baidu", "search", ()),
    (("ecosia.org",), "Ecosia", "search", ()),
    (("search.brave.com",), "Brave Search", "search", ()),
    (("t.co", "x.com", "twitter.com"), "X", "social", ("x", "twitter", "tw")),
    (("instagram.com",), "Instagram", "social", ("instagram", "ig", "insta")),
    (("facebook.com", "fb.com", "fb.me"), "Facebook", "social", ("facebook", "fb")),
    (("linkedin.com", "lnkd.in"), "LinkedIn", "social", ("linkedin", "li")),
    (("reddit.com",), "Reddit", "social", ("reddit",)),
    (("youtube.com", "youtu.be"), "YouTube", "social", ("youtube", "yt")),
    (("threads.net", "threads.com"), "Threads", "social", ("threads",)),
    (("whatsapp.com", "wa.me"), "WhatsApp", "social", ("whatsapp", "wa")),
    (("t.me", "telegram.org"), "Telegram", "social", ("telegram", "tg")),
    (("discord.com", "discord.gg"), "Discord", "social", ("discord",)),
    (("snapchat.com",), "Snapchat", "social", ("snapchat", "snap")),
    (("pinterest.",), "Pinterest", "social", ("pinterest",)),
    (("tiktok.com",), "TikTok", "social", ("tiktok",)),
    (("bsky.app",), "Bluesky", "social", ("bluesky", "bsky")),
    (("quora.com",), "Quora", "social", ("quora",)),
    (("news.ycombinator.com",), "Hacker News", "social", ("hackernews", "hn")),
    (("producthunt.com",), "Product Hunt", "social", ("producthunt", "ph")),
]
# Apps that open links inside themselves. Android names the app that sent the visitor
# (android-app://com.twitter.android); many apps also add their name to the browser's user agent.
_APPS = [
    (("com.twitter.android",), ("Twitter", "TwitterAndroid"), "X"),
    (("com.instagram.android",), ("Instagram",), "Instagram"),
    (("com.instagram.barcelona",), ("Barcelona",), "Threads"),
    (("com.facebook.katana", "com.facebook.lite"), ("FBAN/FB", "FBAV", "FB_IAB", "FBIOS"), "Facebook"),
    (("com.facebook.orca",), ("FBAN/Messenger", "MessengerForiOS", "Messenger"), "Messenger"),
    (("com.whatsapp", "com.whatsapp.w4b"), ("WhatsApp",), "WhatsApp"),
    (("org.telegram.messenger", "org.thunderdog.challegram"), ("Telegram",), "Telegram"),
    (("com.linkedin.android",), ("LinkedInApp",), "LinkedIn"),
    (("com.snapchat.android",), ("Snapchat",), "Snapchat"),
    (("com.zhiliaoapp.musically", "com.ss.android.ugc.trill"), ("musical_ly", "BytedanceWebview", "TikTok"), "TikTok"),
    (("com.reddit.frontpage",), ("Reddit",), "Reddit"),
    (("com.discord",), ("Discord",), "Discord"),
    (("com.pinterest",), ("Pinterest",), "Pinterest"),
    (("com.google.android.youtube",), ("YouTube",), "YouTube"),
    (("com.google.android.gm",), (), "Gmail"),
    (("com.google.android.googlequicksearchbox",), ("GSA/",), "Google"),
]


def _from_app(app: str | None, agent: str | None) -> str | None:
    """The name of the app a visitor came from, by its Android name or its mark in the user agent."""
    package = (app or "").strip().lower()
    for packages, _, name in _APPS:
        if package in packages:
            return name
    for _, marks, name in _APPS:
        if agent and any(mark in agent for mark in marks):
            return name
    return None


KINDS = ("search", "social", "invite", "direct", "other", "unknown")
_MAX_NAMES = 200  # different sources in one day; more are counted as "Other"


def _host(value: str | None) -> str | None:
    host = (value or "").strip().lower().removeprefix("www.")
    return host if re.fullmatch(r"[a-z0-9-]+(\.[a-z0-9-]+)+", host) and len(host) <= 60 else None


def classify(
    referrer: str | None, ref: str | None, invite: bool, app: str | None = None, agent: str | None = None
) -> tuple[str, str]:
    """(kind, name) of where a visitor came from: a `?ref=` tag, then the linking site, then the app."""
    if tag := re.sub(r"[^a-z0-9]", "", (ref or "").lower())[:30]:
        for _, name, kind, words in _SOURCES:
            if tag in words or tag == name.lower().replace(" ", ""):
                return kind, name
        return "other", tag
    if host := _host(referrer):
        for ends, name, kind, _ in _SOURCES:
            if any(host == e or host.endswith("." + e) or (e.endswith(".") and (e in host)) for e in ends):
                return kind, name
        return "other", host
    if name := _from_app(app, agent):
        kind = "search" if name == "Google" else "social"
        return kind, name
    if invite:
        return "invite", "Invite links"
    return "direct", "Direct or an app"


def _key(kind: str, name: str) -> str:
    return f"{kind}:{name}".replace(".", "%2E")  # MongoDB field names can't hold dots


def _day(offset: int = 0) -> str:
    return f"{now() - timedelta(days=offset):%Y-%m-%d}"


async def count_visit(
    referrer: str | None = None,
    ref: str | None = None,
    invite: bool = False,
    app: str | None = None,
    agent: str | None = None,
) -> None:
    """`agent` is only read for an app's name here, and never stored."""
    kind, name = classify(referrer, ref, invite, app, agent)
    today = await db.visits.find_one({"_id": _day()}, ["sources"]) or {}
    known = today.get("sources") or {}
    if _key(kind, name) not in known and len(known) >= _MAX_NAMES:
        kind, name = "other", "Other"
    await db.visits.update_one(
        {"_id": _day()}, {"$inc": {"visitors": 1, f"sources.{_key(kind, name)}": 1}}, upsert=True
    )


async def visitor_totals(days: int) -> tuple[dict, dict[str, int], list[dict]]:
    """Today, the last 7 and 30 days, all time; the count for each recent day; and sources over 30 days."""
    rows = await db.visits.find({"_id": {"$gte": _day(max(days, 30) - 1)}}).to_list()
    recent = {row["_id"]: row["visitors"] for row in rows}
    everything = await (await db.visits.aggregate([{"$group": {"_id": None, "n": {"$sum": "$visitors"}}}])).to_list()

    def last(n: int) -> int:
        return sum(recent.get(_day(i), 0) for i in range(n))

    sources: dict[tuple[str, str], int] = {}
    for row in rows:
        for key, count in (row.get("sources") or {}).items():
            kind, _, name = key.replace("%2E", ".").partition(":")
            sources[kind, name] = sources.get((kind, name), 0) + count
    # Visits counted before sources were recorded, so that the sources always add up to the visitors.
    if unknown := sum(row["visitors"] for row in rows) - sum(sources.values()):
        sources["unknown", "Not recorded"] = unknown
    ranked = sorted(sources.items(), key=lambda item: (-item[1], item[0][1]))
    totals = {"today": last(1), "week": last(7), "month": last(30), "total": everything[0]["n"] if everything else 0}
    return totals, recent, [{"kind": kind, "name": name, "count": count} for (kind, name), count in ranked]
