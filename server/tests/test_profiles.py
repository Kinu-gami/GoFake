import uuid

import pytest
from bson import ObjectId

from app.database import db
from app.moderation.rules import split_username

from .conftest import post, sign_in, stored_message, submission

FACE = {"color": 1, "shape": 2, "eyes": 3, "mouth": 4, "extra": 5}

PASSWORD = "three wet spoons"


def fake(username: str = "CaptainNoodle", **changes) -> dict:
    return {
        "username": username,
        "description": "Retired pirate. Afraid of water.",
        "location": "Under your sofa",
        "avatar": FACE,
        "adult": True,
        "password": PASSWORD,
        **changes,
    }


async def join(visitor, username: str = "CaptainNoodle", **changes):
    client = visitor()
    response = await client.post("/api/me", json=fake(username, **changes))
    assert response.status_code == 201, response.text
    client.code = response.json()["data"]["code"]
    client.id = response.json()["data"]["profile"]["id"]
    return client


async def data(client, path: str):
    response = await client.get(f"/api{path}")
    assert response.status_code == 200, response.text
    return response.json()["data"]


# --- Making a fake ------------------------------------------------------------


async def test_makes_a_fake_and_comes_back_with_the_code(visitor):
    me = await join(visitor)
    assert (await data(me, "/me"))["profile"]["username"] == "CaptainNoodle"

    stored = await db.profiles.find_one({})
    assert me.code not in str(stored)
    assert len(me.code.replace("-", "")) == 20

    other_device = visitor()
    assert (await data(other_device, "/me"))["profile"] is None
    wrong = await other_device.post("/api/me/sign-in", json={"code": "AAAAA-AAAAA-AAAAA-AAAAA"})
    assert wrong.status_code == 401
    typed = me.code.lower().replace("-", " ")
    assert (await other_device.post("/api/me/sign-in", json={"code": typed})).status_code == 200
    assert (await data(other_device, "/me"))["profile"]["username"] == "CaptainNoodle"


async def test_the_session_cookie_is_out_of_reach_of_scripts(visitor):
    cookie = (await visitor().post("/api/me", json=fake())).headers["set-cookie"].lower()
    assert "httponly" in cookie
    assert "samesite=lax" in cookie


async def test_signing_out_ends_the_session(visitor):
    me = await join(visitor)
    token = me.cookies["gofake"]
    assert (await me.post("/api/me/sign-out")).status_code == 204
    assert (await data(visitor(cookies={"gofake": token}), "/me"))["profile"] is None


async def test_a_new_code_replaces_the_old_one_and_signs_out_elsewhere(visitor):
    me, elsewhere = await join(visitor), visitor()
    await elsewhere.post("/api/me/sign-in", json={"code": me.code})
    new = (await me.post("/api/me/code")).json()["data"]["code"]
    assert (await data(elsewhere, "/me"))["profile"] is None
    assert (await data(me, "/me"))["profile"]
    assert (await elsewhere.post("/api/me/sign-in", json={"code": me.code})).status_code == 401
    assert (await elsewhere.post("/api/me/sign-in", json={"code": new})).status_code == 200


@pytest.mark.parametrize(
    "changes",
    [
        {"adult": False},
        {"username": "ab"},
        {"username": "two words"},
        {"username": "a" * 25},
        {"username": "12345"},
        {"username": "dots.com"},
        {"description": "x" * 161},
        {"location": "x" * 41},
        {"avatar": {**FACE, "eyes": 99}},
        {"avatar": {"eyes": 1}},
        {"isAdmin": True},
    ],
)
async def test_refuses_what_does_not_fit(visitor, changes):
    assert (await visitor().post("/api/me", json=fake(**changes))).status_code in (400, 422)
    assert await db.profiles.count_documents({}) == 0


@pytest.mark.parametrize(
    "changes",
    [
        {"username": "SiteAdmin_7"},
        {"username": "GoFakeTeam"},
        {"username": "gofake_support"},
        {"description": "Call me on +1 415 555 0132"},
        {"description": "Write to me at someone@example.com"},
        {"location": "www.buy-followers.example"},
    ],
)
async def test_refuses_names_and_words_that_break_the_rules(visitor, changes):
    response = await visitor().post("/api/me", json=fake(**changes))
    assert response.status_code == 422, response.text
    assert response.json()["error"]["code"] == "PROFILE_REJECTED"


@pytest.mark.parametrize("username", ["Zoë_Panda", "નકલી_રાજા", "नकली_राजा", "偽物太郎", "BananaLawyer"])
async def test_accepts_names_in_any_language(visitor, username):
    await join(visitor, username)
    assert (await data(visitor(), f"/people/{username}"))["username"] == username


async def test_a_name_belongs_to_one_fake_whatever_the_capitals(visitor):
    await join(visitor)
    assert (await visitor().post("/api/me", json=fake("captainNOODLE"))).status_code == 409


def test_splits_joined_words():
    assert split_username("SiteAdmin_7") == "Site Admin 7"


async def test_changes_the_mask_everywhere(visitor):
    me = await join(visitor)
    await post(me, 201)
    changed = {k: v for k, v in fake("SirSpoon").items() if k not in ("adult", "password")}
    assert (await me.patch("/api/me", json=changed)).json()["data"]["username"] == "SirSpoon"
    shown = (await data(visitor(), "/messages"))[0]
    assert (shown["displayName"], shown["author"]["username"]) == ("SirSpoon", "SirSpoon")
    assert (await visitor().get("/api/people/CaptainNoodle")).status_code == 404


async def test_deleting_a_fake_removes_everything_it_did(visitor):
    me, them = await join(visitor), await join(visitor, "SirSpoon")
    await post(me, 201)
    await me.post("/api/people/SirSpoon/follow")
    await me.post("/api/chats", json={"to": "SirSpoon", "text": "Ahoy!", "submissionId": str(uuid.uuid4())})
    assert (await me.delete("/api/me")).status_code == 204
    for name in ("messages", "follows", "chats", "chatmessages"):
        assert await db.raw[name].count_documents({}) == 0, name
    assert await db.profiles.count_documents({}) == 1
    assert await data(them, "/chats") == []
    assert (await visitor().post("/api/me/sign-in", json={"code": me.code})).status_code == 401


# --- Posting as a fake --------------------------------------------------------


async def test_posts_as_the_fake_or_as_nobody(visitor):
    me = await join(visitor)
    mine = (await post(me, 201, displayName="Somebody Else")).json()["data"]["message"]
    assert mine["author"] == {
        "id": me.id,
        "username": "CaptainNoodle",
        "avatar": FACE,
        "photo": None,
        "crowned": False,
    }
    assert mine["displayName"] == "CaptainNoodle"
    guest = (await post(visitor(), 201, content="Just passing by.", displayName="Guest")).json()["data"]["message"]
    assert (guest["author"], guest["displayName"]) == (None, "Guest")
    assert [m["id"] for m in await data(visitor(), "/people/captainnoodle/messages")] == [mine["id"]]


async def test_the_following_feed_has_only_people_i_follow(visitor):
    me, them, other = await join(visitor), await join(visitor, "SirSpoon"), await join(visitor, "LadyLemon")
    await post(them, 201, content="From the spoon.")
    await post(other, 201, content="From the lemon.")
    assert await data(me, "/messages?following=true") == []
    await me.post("/api/people/SirSpoon/follow")
    assert [m["content"] for m in await data(me, "/messages?following=true")] == ["From the spoon."]
    assert await data(visitor(), "/messages?following=true") == []


# --- Following ----------------------------------------------------------------


async def test_follows_and_unfollows(visitor):
    me, them = await join(visitor), await join(visitor, "SirSpoon")
    for _ in range(2):  # twice is the same as once
        after = (await me.post("/api/people/SirSpoon/follow")).json()["data"]
        assert (after["followers"], after["iFollow"]) == (1, True)
    assert (await data(them, "/people/CaptainNoodle"))["followsMe"] is True
    assert [p["username"] for p in await data(visitor(), "/people/SirSpoon/followers")] == ["CaptainNoodle"]
    assert [p["username"] for p in await data(visitor(), "/people/CaptainNoodle/following")] == ["SirSpoon"]
    after = (await me.delete("/api/people/SirSpoon/follow")).json()["data"]
    assert (after["followers"], after["iFollow"]) == (0, False)


async def test_needs_a_fake_to_follow_and_cannot_follow_itself(visitor):
    me = await join(visitor)
    assert (await visitor().post("/api/people/CaptainNoodle/follow")).status_code == 401
    assert (await me.post("/api/people/CaptainNoodle/follow")).status_code == 400
    assert (await me.post("/api/people/Ghost/follow")).status_code == 404


async def test_finds_people(visitor):
    me = await join(visitor)
    await join(visitor, "SirSpoon")
    await join(visitor, "LadyLemon")
    assert {p["username"] for p in await data(me, "/people")} == {"SirSpoon", "LadyLemon"}
    assert [p["username"] for p in await data(me, "/people?q=spo")] == ["SirSpoon"]
    assert await data(me, "/people?q=.*") == []


# --- Blocking -----------------------------------------------------------------


async def test_blocking_works_both_ways(visitor):
    me, them = await join(visitor), await join(visitor, "SirSpoon")
    await me.post("/api/people/SirSpoon/follow")
    await them.post("/api/people/CaptainNoodle/follow")
    mine = (await post(me, 201)).json()["data"]["message"]
    await post(them, 201, content="From the spoon.")
    assert (await me.post("/api/people/SirSpoon/block")).json()["data"]["iBlocked"] is True

    assert [m["displayName"] for m in await data(me, "/messages")] == ["CaptainNoodle"]
    assert await db.follows.count_documents({}) == 0
    assert await data(me, "/people") == []
    assert await data(them, "/people") == []
    assert (await them.get("/api/people/CaptainNoodle")).status_code == 404
    assert (await them.post("/api/people/CaptainNoodle/follow")).status_code == 404
    comment = await them.post(f"/api/messages/{mine['id']}/comments", json=submission())
    assert comment.status_code == 403
    assert [p["username"] for p in await data(me, "/me/blocked")] == ["SirSpoon"]

    assert (await me.delete("/api/people/SirSpoon/block")).status_code == 204
    assert (await them.get("/api/people/CaptainNoodle")).status_code == 200


# --- Reports and administrators -----------------------------------------------


async def test_enough_reports_hide_a_fake_until_someone_looks(visitor, configure):
    configure(report_auto_hide_threshold=2)
    me = await join(visitor)
    await post(me, 201)
    first = visitor()
    assert (await first.post("/api/people/CaptainNoodle/report", json={"reason": "scam"})).status_code == 201
    assert (await first.post("/api/people/CaptainNoodle/report", json={"reason": "scam"})).status_code == 409
    assert (await visitor().get("/api/people/CaptainNoodle")).status_code == 200
    await visitor().post("/api/people/CaptainNoodle/report", json={"reason": "impersonation"})
    assert (await visitor().get("/api/people/CaptainNoodle")).status_code == 404
    assert (await data(me, "/me"))["profile"]["paused"] is True
    assert (await post(me, content="Still here?")).json()["error"]["code"] == "PAUSED"

    admin = await sign_in(visitor())
    reports = await data(admin, "/admin/fakes/reports?status=OPEN")
    assert len(reports) == 2
    assert (await data(admin, "/admin/dashboard"))["fakeReports"] == 2
    kept = await admin.patch(f"/api/admin/fakes/reports/{reports[0]['id']}", json={"ban": False})
    assert kept.status_code == 200
    assert await data(admin, "/admin/fakes/reports?status=OPEN") == []
    # Looked at and kept: more reports cannot hide them again.
    for _ in range(3):
        await visitor().post("/api/people/CaptainNoodle/report", json={"reason": "scam"})
    assert (await visitor().get("/api/people/CaptainNoodle")).status_code == 200


async def test_a_ban_removes_the_fake_and_its_messages(visitor):
    me = await join(visitor)
    await post(me, 201)
    await visitor().post("/api/people/CaptainNoodle/report", json={"reason": "scam"})
    admin = await sign_in(visitor())
    report = (await data(admin, "/admin/fakes/reports"))[0]
    assert report["fake"]["username"] == "CaptainNoodle"
    await admin.patch(f"/api/admin/fakes/reports/{report['id']}", json={"ban": True})
    assert await data(visitor(), "/messages") == []
    assert (await data(me, "/me"))["profile"] is None
    assert (await visitor().post("/api/me/sign-in", json={"code": me.code})).status_code == 403
    assert (await visitor().post("/api/me", json=fake())).status_code == 409


async def test_messages_of_a_missing_fake_keep_their_name_only(visitor):
    await stored_message(profileId=ObjectId(), displayName="SirSpoon")
    shown = (await data(visitor(), "/messages"))[0]
    assert (shown["author"], shown["displayName"]) == (None, "SirSpoon")


async def test_limits_guessing_codes_and_making_fakes(visitor, configure):
    configure(rate_limit_multiplier=1)
    guesses = [(await visitor().post("/api/me/sign-in", json={"code": f"GUESS{n}"})).status_code for n in range(12)]
    assert guesses[:10] == [401] * 10
    assert guesses[10:] == [429] * 2
    made = [(await visitor().post("/api/me", json=fake(f"Spoon_{'abcdefghijkl'[n]}"))).status_code for n in range(11)]
    assert made == [201] * 10 + [429]
