"""Counting visitors, without keeping anything about them."""

from datetime import timedelta

from app.clock import now
from app.database import db
from app.services.visits import classify

from .conftest import sign_in


async def test_counts_visitors_per_day_and_shows_them_to_admins(visitor):
    for _ in range(3):
        assert (await visitor().post("/api/visit")).status_code == 204
    yesterday = f"{now() - timedelta(days=1):%Y-%m-%d}"
    long_ago = f"{now() - timedelta(days=90):%Y-%m-%d}"
    await db.visits.insert_many(
        [{"_id": yesterday, "visitors": 5}, {"_id": long_ago, "visitors": 100}]
    )  # no sources yet
    stored = await db.visits.find_one({"_id": f"{now():%Y-%m-%d}"})
    assert stored == {"_id": f"{now():%Y-%m-%d}", "visitors": 3, "sources": {"direct:Direct or an app": 3}}

    admin = await sign_in(visitor())
    data = (await admin.get("/api/admin/dashboard")).json()["data"]
    assert {k: v for k, v in data["visitors"].items() if k != "sources"} == {
        "today": 3,
        "week": 8,
        "month": 8,
        "total": 108,
    }
    assert [row["visitors"] for row in data["daily"][-2:]] == [5, 3]
    assert data["visitors"]["sources"] == [
        {"kind": "unknown", "name": "Not recorded", "count": 5},
        {"kind": "direct", "name": "Direct or an app", "count": 3},
    ]


def test_knows_where_visitors_come_from():
    assert classify("www.google.co.in", None, False) == ("search", "Google")
    assert classify("t.co", None, False) == ("social", "X")
    assert classify("l.instagram.com", None, False) == ("social", "Instagram")
    assert classify("m.facebook.com", None, False) == ("social", "Facebook")
    assert classify(None, "X", False) == ("social", "X")  # gofake.vercel.app/?ref=x
    assert classify("t.co", "insta", False) == ("social", "Instagram")  # the tag wins
    assert classify("someblog.example", None, True) == ("other", "someblog.example")
    assert classify(None, None, True) == ("invite", "Invite links")
    assert classify(None, None, False) == ("direct", "Direct or an app")
    assert classify("not a host", "!!!", False) == ("direct", "Direct or an app")


async def test_admins_see_sources_ranked(visitor):
    for body in (
        {"referrer": "t.co"},
        {"ref": "x"},
        {"referrer": "www.google.com"},
        {"referrer": "blog.example.com"},
        {"invite": True},
        {},
    ):
        assert (await visitor().post("/api/visit", json=body)).status_code == 204
    admin = await sign_in(visitor())
    sources = (await admin.get("/api/admin/dashboard")).json()["data"]["visitors"]["sources"]
    assert sources[0] == {"kind": "social", "name": "X", "count": 2}
    assert {s["name"]: s["kind"] for s in sources} == {
        "X": "social",
        "Google": "search",
        "blog.example.com": "other",
        "Invite links": "invite",
        "Direct or an app": "direct",
    }


def test_knows_the_app_that_opened_the_link():
    assert classify(None, None, False, app="com.twitter.android") == ("social", "X")
    assert classify(None, None, False, app="com.whatsapp") == ("social", "WhatsApp")
    instagram = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148 Instagram 350.0.0.30.110"
    assert classify(None, None, False, agent=instagram) == ("social", "Instagram")
    facebook = "Mozilla/5.0 (Linux; Android 14) Chrome/131.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/490.0.0.0;]"
    assert classify(None, None, False, agent=facebook) == ("social", "Facebook")
    assert classify(None, None, False, agent="Mozilla/5.0 (iPhone) LinkedInApp/9.30") == ("social", "LinkedIn")
    assert classify(None, None, False, agent="Mozilla/5.0 (Windows NT 10.0) Chrome/131.0") == (
        "direct",
        "Direct or an app",
    )
    assert classify("t.co", None, False, agent=instagram) == ("social", "X")  # the linking site wins
    assert classify(None, None, True, app="com.whatsapp") == ("social", "WhatsApp")


async def test_the_app_is_read_from_the_request_and_not_kept(visitor):
    agent = {"user-agent": "Mozilla/5.0 (iPhone) Mobile/15E148 Instagram 350.0"}
    assert (await visitor().post("/api/visit", json={}, headers=agent)).status_code == 204
    assert (await visitor().post("/api/visit", json={"app": "com.twitter.android"})).status_code == 204
    today = await db.visits.find_one({})
    assert today["sources"] == {"social:Instagram": 1, "social:X": 1}
    assert "Mozilla" not in str(today)
