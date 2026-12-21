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
    await db.visits.insert_many([{"_id": yesterday, "visitors": 5}, {"_id": long_ago, "visitors": 100}])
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
