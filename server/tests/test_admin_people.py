from app.constants import Status
from app.database import db

from .conftest import post, sign_in
from .test_profiles import data, fake, join


async def test_lists_everyone_with_their_numbers(visitor):
    noodle = await join(visitor)
    await join(visitor, "LadyLemon")
    await post(noodle, 201)
    fan = await join(visitor, "SirSpoon")
    await fan.post("/api/people/CaptainNoodle/follow")
    await fan.post("/api/people/CaptainNoodle/report", json={"reason": "scam"})
    admin = await sign_in(visitor(), "moderator")

    page = (await admin.get("/api/admin/fakes?limit=2")).json()
    assert [p["username"] for p in page["data"]] == ["SirSpoon", "LadyLemon"]
    assert page["meta"] == {"page": 1, "limit": 2, "total": 3, "pages": 2}
    found = await data(admin, "/admin/fakes?q=NOOD")
    assert len(found) == 1
    assert {k: found[0][k] for k in ("id", "status", "messages", "followers", "openReports")} == {
        "id": noodle.id,
        "status": "ACTIVE",
        "messages": 1,
        "followers": 1,
        "openReports": 1,
    }
    assert found[0]["seenAt"]
    assert not {"codeHash", "reviewedByAdmin"} & set(found[0])
    assert await data(admin, "/admin/fakes?q=.*") == []  # a search is text, not a pattern


async def test_shows_the_messages_of_one_fake(visitor):
    noodle, spoon = await join(visitor), await join(visitor, "SirSpoon")
    await post(noodle, 201, content="Arr, my sofa")
    await post(spoon, 201, content="Soup time")
    admin = await sign_in(visitor())
    assert [m["content"] for m in await data(admin, f"/admin/messages?fake={noodle.id}")] == ["Arr, my sofa"]
    assert (await admin.get("/api/admin/messages?fake=nobody")).status_code == 400


async def test_bans_without_a_report_and_takes_it_back(visitor):
    me = await join(visitor)
    await post(me, 201)
    await visitor().post("/api/people/CaptainNoodle/report", json={"reason": "scam"})
    admin = await sign_in(visitor())
    path = f"/api/admin/fakes/{me.id}"

    assert (await admin.patch(path, json={"ban": True})).json()["data"]["status"] == "BANNED"
    assert (await visitor().get("/api/people/CaptainNoodle")).status_code == 404
    assert await data(visitor(), "/messages") == []
    assert (await data(me, "/me"))["profile"] is None
    assert await data(admin, "/admin/fakes/reports?status=OPEN") == []
    assert [p["id"] for p in await data(admin, "/admin/fakes?status=BANNED")] == [me.id]

    assert (await admin.patch(path, json={"ban": False})).status_code == 200
    assert await data(admin, "/admin/fakes?status=BANNED") == []
    assert (await me.post("/api/me/sign-in", json={"code": me.code})).status_code == 200
    assert (await visitor().get("/api/people/CaptainNoodle")).status_code == 200
    assert (await db.messages.find_one({}))["status"] == Status.REMOVED  # taking a ban back does not republish

    actions = [entry["action"] for entry in await data(admin, "/admin/audit-logs")]
    assert actions[:2] == ["fake.allow", "fake.ban"]


async def test_the_list_is_for_administrators(visitor):
    me = await join(visitor)
    for client in (visitor(), me):
        assert (await client.get("/api/admin/fakes")).status_code == 401
        assert (await client.patch(f"/api/admin/fakes/{me.id}", json={"ban": True})).status_code == 401
    admin = await sign_in(visitor())
    assert (await admin.patch(f"/api/admin/fakes/{'a' * 24}", json={"ban": True})).status_code == 404
    assert (await visitor().post("/api/me", json=fake("LadyLemon"))).status_code == 201
