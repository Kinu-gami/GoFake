import re
from datetime import datetime, timedelta

import pytest
from bson import ObjectId

from app.clock import now
from app.database import db
from app.routes.admin import router

from .conftest import create_admin, post, sign_in

ID = "507f1f77bcf86cd799439011"
PROTECTED = [
    ("GET", "/dashboard"),
    ("GET", "/analytics"),
    ("GET", "/moderation"),
    ("PATCH", "/moderation"),
    ("GET", "/messages"),
    ("PATCH", f"/messages/{ID}/status"),
    ("GET", f"/messages/{ID}/photo"),
    ("GET", "/reports"),
    ("PATCH", f"/reports/{ID}"),
    ("GET", "/fakes"),
    ("GET", "/fakes/reports"),
    ("PATCH", f"/fakes/{ID}"),
    ("PATCH", f"/fakes/reports/{ID}"),
    ("GET", "/ads"),
    ("POST", "/ads"),
    ("PATCH", f"/ads/{ID}"),
    ("DELETE", f"/ads/{ID}"),
    ("PATCH", "/ads/settings"),
    ("GET", "/audit-logs"),
    ("GET", "/network"),
    ("GET", "/auth/me"),
    ("POST", "/auth/logout"),
    ("POST", "/auth/two-step/setup"),
    ("POST", "/auth/two-step/enable"),
    ("POST", "/auth/two-step/disable"),
]


def ad(**changes) -> dict:
    return {"title": "Calm tea", "destinationUrl": "https://tea.example", "placement": "feed", **changes}


# --- Sign-in and roles --------------------------------------------------------


def test_the_list_above_is_complete():
    """A new admin route must be added to it, so none can be left open by accident."""
    routes = {(m, re.sub(r"\{\w+\}", ID, r.path).removeprefix("/api/admin")) for r in router.routes for m in r.methods}
    assert routes == {*PROTECTED, ("POST", "/auth/login")}


@pytest.mark.parametrize(("method", "path"), PROTECTED)
async def test_needs_a_sign_in(visitor, method, path):
    for cookies in ({}, {"relief_admin": "a" * 43}):
        response = await visitor(cookies=cookies).request(method, f"/api/admin{path}", json={})
        assert response.status_code == 401, response.text


async def test_signs_in_and_out(visitor):
    me, credentials = visitor(), await create_admin()
    response = await me.post("/api/admin/auth/login", json=credentials)
    assert response.json()["data"].items() >= {"email": credentials["email"], "role": "admin"}.items()
    cookie = response.headers["set-cookie"]
    assert "HttpOnly" in cookie and "samesite=strict" in cookie.lower() and "Path=/api/admin" in cookie
    assert response.headers["cache-control"] == "no-store"
    assert (await me.get("/api/admin/auth/me")).status_code == 200
    copied = visitor(cookies={"relief_admin": me.cookies["relief_admin"]})
    assert (await copied.get("/api/admin/auth/me")).status_code == 200
    assert (await me.post("/api/admin/auth/logout")).status_code == 204
    assert (await copied.get("/api/admin/auth/me")).status_code == 401  # a copied cookie is dead too


async def test_wrong_password_and_unknown_email_look_the_same(visitor):
    email = (await create_admin())["email"]
    answers = []
    for address in (email, "no@example.test"):
        response = await visitor().post("/api/admin/auth/login", json={"email": address, "password": "wrong"})
        assert response.status_code == 401
        answers.append(response.json()["error"]["message"])
    assert answers[0] == answers[1]
    operators = {"email": {"$gt": ""}, "password": {"$gt": ""}}
    assert (await visitor().post("/api/admin/auth/login", json=operators)).status_code == 400


async def test_passwords_are_argon2id(visitor):
    await create_admin()
    assert (await db.admins.find_one())["passwordHash"].startswith("$argon2id$")


async def test_moderators_cannot_reach_ads_or_the_audit_log(visitor):
    moderator = await sign_in(visitor(), "moderator")
    assert (await moderator.get("/api/admin/messages")).status_code == 200
    for method, path in (("GET", "/ads"), ("POST", "/ads"), ("GET", "/audit-logs"), ("GET", "/network")):
        assert (await moderator.request(method, f"/api/admin{path}", json=ad())).status_code == 403


# --- Messages, reports and statistics -----------------------------------------


async def test_moderating_messages(visitor):
    await post(visitor(), 201, content="Plain and fine (really).")
    await post(visitor(), 202, content="I wrote about it on my-new-blog.com")
    admin = await sign_in(visitor())

    async def found(**query):
        return (await admin.get("/api/admin/messages", params=query)).json()

    async def change(message_id, status, expect):
        response = await admin.patch(f"/api/admin/messages/{message_id}/status", json={"status": status})
        assert response.status_code == expect, response.text
        return response.json()

    assert (await found())["meta"]["total"] == 2
    assert len((await found(q="(really)"))["data"]) == 1  # a search is text, not a pattern
    assert (await found(q=".*"))["data"] == []
    assert len((await found(category="unknown_link"))["data"]) == 1
    [pending] = (await found(status="PENDING_REVIEW"))["data"]
    assert len((await found(q=pending["id"]))["data"]) == 1

    approved = (await change(pending["id"], "APPROVED", 200))["data"]
    assert approved["status"] == "APPROVED" and approved["reviewedByAdmin"] is True
    assert len((await visitor().get("/api/messages")).json()["data"]) == 2

    stats = (await admin.get("/api/admin/analytics")).json()["data"]
    assert stats["falsePositives"].items() >= {"count": 1, "reviewed": 1, "rate": 1}.items()
    assert stats["decisions"] == {"approved": 1, "pending": 1, "rejected": 0}
    assert len(stats["daily"]) == 14

    await change(pending["id"], "REMOVED", 200)
    assert (await visitor().get(f"/api/messages/{pending['id']}")).status_code == 404
    assert len((await visitor().get("/api/messages")).json()["data"]) == 1  # at once, despite the cache
    removed = await db.messages.find_one({"_id": ObjectId(pending["id"])})
    assert isinstance(removed["expiresAt"], datetime)
    await change(pending["id"], "REMOVED", 409)
    await change(pending["id"], "PENDING_REVIEW", 400)
    await change(ID, "APPROVED", 404)

    trail = (await admin.get("/api/admin/audit-logs")).json()["data"]
    assert [entry["action"] for entry in trail] == ["message.status", "message.status", "auth.login"]


async def test_acting_on_a_message_closes_its_reports(visitor):
    message = (await post(visitor(), 201)).json()["data"]["message"]["id"]
    for reason in ("harassment", "spam"):
        await visitor().post(f"/api/messages/{message}/report", json={"reason": reason})
    admin = await sign_in(visitor())
    listed = await admin.get("/api/admin/reports", params={"status": "OPEN"})
    reports = listed.json()["data"]
    assert len(reports) == 2 and reports[0]["message"]["content"] == "A quiet morning, finally."
    assert "Hash" not in listed.text
    decision = {"status": "RESOLVED", "messageStatus": "REMOVED"}
    closed = await admin.patch(f"/api/admin/reports/{reports[0]['id']}", json=decision)
    assert closed.json()["data"]["closed"] == 2
    assert (await visitor().get(f"/api/messages/{message}")).status_code == 404
    data = (await admin.get("/api/admin/dashboard")).json()["data"]
    assert data["messages"] == {"total": 1, "published": 0, "pending": 0, "rejected": 0, "removed": 1}
    assert data["reports"] == {"total": 2, "open": 0}
    assert data["daily"][-1]["messages"] == 1
    assert data["visitors"] == {"today": 0, "week": 0, "month": 0, "total": 0, "sources": []}


# --- Advertising --------------------------------------------------------------


async def test_serves_only_current_ads(visitor):
    admin, day = await sign_in(visitor()), timedelta(days=1)

    async def create(**changes):
        response = await admin.post("/api/admin/ads", json=ad(**changes))
        assert response.status_code == 201, response.text
        return response.json()["data"]["id"]

    async def visible():
        return (await visitor().get("/api/ads")).json()["data"]

    live = await create()
    await create(title="Off", active=False)
    await create(title="Future", startDate=(now() + day).isoformat())
    await create(title="Past", startDate=(now() - 2 * day).isoformat(), endDate=(now() - day).isoformat())
    await create(title="Banner", placement="banner", startDate="", endDate=None)
    titles = {place: [a["title"] for a in ads] for place, ads in (await visible())["placements"].items()}
    assert titles == {"feed": ["Calm tea"], "banner": ["Banner"], "sidebar": []}

    assert (await admin.patch(f"/api/admin/ads/{live}", json={"title": "New tea"})).status_code == 200
    [changed] = (await visible())["placements"]["feed"]
    assert (changed["title"], changed["destinationUrl"]) == ("New tea", "https://tea.example")  # others untouched

    options = {"feedEnabled": False, "bannerEnabled": True, "sidebarEnabled": True, "feedFrequency": 4}
    assert (await admin.patch("/api/admin/ads/settings", json=options)).status_code == 200
    shown = await visible()
    assert shown["feedFrequency"] == 4 and shown["placements"]["feed"] == []

    assert (await admin.delete(f"/api/admin/ads/{live}")).status_code == 204
    assert (await admin.delete(f"/api/admin/ads/{live}")).status_code == 404


async def test_refuses_unsafe_ads(visitor):
    admin = await sign_in(visitor())
    for bad in (
        {"destinationUrl": "javascript:alert(1)"},
        {"destinationUrl": "http://plain.example"},
        {"destinationUrl": None},
        {"type": "adsense", "destinationUrl": None},
        {"startDate": "2030-01-02", "endDate": "2030-01-01"},
        {"placement": "popup"},
    ):
        assert (await admin.post("/api/admin/ads", json=ad(**bad))).status_code == 400, bad
    live = (await admin.post("/api/admin/ads", json=ad())).json()["data"]["id"]
    for change in ({"destinationUrl": ""}, {"_id": "x"}, {"$set": {}}):
        assert (await admin.patch(f"/api/admin/ads/{live}", json=change)).status_code == 400, change
    options = {"feedEnabled": True, "bannerEnabled": True, "sidebarEnabled": True, "feedFrequency": 1}
    assert (await admin.patch("/api/admin/ads/settings", json=options)).status_code == 400
