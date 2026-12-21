import pytest

from app.database import db

from .conftest import sign_in
from .test_profiles import PASSWORD, data, fake, join


async def come_back(client, username="CaptainNoodle", password=PASSWORD):
    return await client.post("/api/me/sign-in", json={"username": username, "password": password})


async def test_comes_back_with_a_name_and_password(visitor):
    me = await join(visitor)
    assert (await data(me, "/me"))["profile"]["hasPassword"] is True
    stored = await db.profiles.find_one({})
    assert PASSWORD not in str(stored)
    assert stored["passwordHash"].startswith("$argon2id$")

    phone = visitor()
    assert (await come_back(phone, password="three dry spoons")).json()["error"]["code"] == "WRONG_PASSWORD"
    assert (await come_back(phone, "NobodyAtAll")).json()["error"]["code"] == "WRONG_PASSWORD"
    assert (await data(phone, "/me"))["profile"] is None
    assert (await come_back(phone, " captainnoodle ")).status_code == 200
    assert (await data(phone, "/me"))["profile"]["username"] == "CaptainNoodle"


async def test_never_shows_whether_someone_has_a_password(visitor):
    await join(visitor)
    admin = await sign_in(visitor())
    for seen in (
        await data(visitor(), "/people/CaptainNoodle"),
        (await data(visitor(), "/people"))[0],
        (await data(admin, "/admin/fakes"))[0],
    ):
        assert not {"hasPassword", "passwordHash", "codeHash"} & set(seen)


@pytest.mark.parametrize(
    "password", ["short", "aaaaaaaaaaaa", "12345678", "password", "Password123!", "qwertyuiop", "x" * 201, None]
)
async def test_refuses_weak_passwords(visitor, password):
    assert (await visitor().post("/api/me", json=fake(password=password))).status_code == 400
    assert await db.profiles.count_documents({}) == 0


async def test_a_forgotten_password_is_replaced_with_the_code(visitor):
    laptop = await join(visitor)
    phone = visitor()
    assert (await phone.post("/api/me/sign-in", json={"code": laptop.code})).status_code == 200
    assert (await phone.put("/api/me/password", json={"password": "a brand new goose"})).status_code == 204
    assert (await data(phone, "/me"))["profile"]["username"] == "CaptainNoodle"
    assert (await data(laptop, "/me"))["profile"] is None  # other devices sign in again
    assert (await come_back(laptop)).status_code == 401
    assert (await come_back(laptop, password="a brand new goose")).status_code == 200


async def test_a_fake_from_before_passwords_can_add_one(visitor):
    me = await join(visitor)
    await db.profiles.update_one({}, {"$unset": {"passwordHash": 1}})
    assert (await data(me, "/me"))["profile"]["hasPassword"] is False
    assert (await come_back(visitor())).status_code == 401
    assert (await me.put("/api/me/password", json={"password": PASSWORD})).status_code == 204
    assert (await come_back(visitor())).status_code == 200


async def test_the_name_changes_and_the_password_stays(visitor):
    me = await join(visitor)
    body = {key: value for key, value in fake("SirSpoon").items() if key not in ("adult", "password")}
    assert (await me.patch("/api/me", json=body)).status_code == 200
    assert (await come_back(visitor())).status_code == 401
    assert (await come_back(visitor(), "SirSpoon")).status_code == 200


async def test_a_password_does_not_lift_a_ban(visitor):
    me = await join(visitor)
    admin = await sign_in(visitor())
    await admin.patch(f"/api/admin/fakes/{me.id}", json={"ban": True})
    assert (await come_back(me)).json()["error"]["code"] == "BANNED"
    assert (await come_back(me, password="three dry spoons")).json()["error"]["code"] == "WRONG_PASSWORD"


@pytest.mark.parametrize("body", [{}, {"username": "CaptainNoodle"}, {"password": PASSWORD}])
async def test_needs_both_or_a_code(visitor, body):
    assert (await visitor().post("/api/me/sign-in", json=body)).status_code == 400
    assert (await visitor().put("/api/me/password", json={"password": PASSWORD})).status_code == 401


async def test_limits_guessing_one_password_from_many_addresses(visitor, configure):
    me = await join(visitor)
    configure(rate_limit_multiplier=1, trust_proxy=1)
    codes = []
    for n in range(21):
        client = visitor(headers={"x-forwarded-for": f"203.0.113.{n}"})
        codes.append((await come_back(client, password="three dry spoons")).status_code)
    assert codes == [401] * 20 + [429]
    owner = visitor(headers={"x-forwarded-for": "198.51.100.7"})
    assert (await come_back(owner)).status_code == 429
    assert (await owner.post("/api/me/sign-in", json={"code": me.code})).status_code == 200  # still has a way in
