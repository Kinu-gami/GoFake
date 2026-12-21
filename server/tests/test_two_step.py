import base64
import time

import pytest

from app.database import db
from app.services import two_step

from .conftest import create_admin

LOGIN, STEP = "/api/admin/auth/login", "/api/admin/auth/two-step"


@pytest.fixture
def clock(monkeypatch):
    """Moves time for codes, so that tests don't wait for the next one."""
    moved = [time.time()]
    monkeypatch.setattr(two_step.time, "time", lambda: moved[0])
    return moved


def phone(key: str, clock, steps: int = 0) -> str:
    return two_step.code_at(base64.b32decode(key), int(clock[0]) // 30 + steps)


async def turned_on(visitor, clock):
    me, credentials = visitor(), await create_admin()
    assert (await me.post(LOGIN, json=credentials)).json()["data"]["twoStep"] is False
    setup = (await me.post(f"{STEP}/setup", json={"password": credentials["password"]})).json()["data"]
    response = await me.post(f"{STEP}/enable", json={"code": phone(setup["key"], clock)})
    assert response.status_code == 200, response.text
    return me, credentials, setup["key"], response.json()["data"]["recoveryCodes"]


def test_matches_the_published_examples():
    key = b"12345678901234567890"  # RFC 6238, appendix B
    for seconds, code in ((59, "287082"), (1111111109, "081804"), (20000000000, "353130")):
        assert two_step.code_at(key, seconds // 30) == code


async def test_signing_in_then_needs_a_code(visitor, clock):
    me, credentials, key, recovery = await turned_on(visitor, clock)
    assert (await me.get("/api/admin/auth/me")).json()["data"]["twoStep"] is True
    assert len(set(recovery)) == 8

    async def attempt(**changes):
        response = await visitor().post(LOGIN, json={**credentials, **changes})
        return response.status_code, response.json().get("error", {}).get("code")

    assert await attempt() == (401, "CODE_REQUIRED")
    assert await attempt(password="wrong") == (401, "INVALID_CREDENTIALS")  # says nothing about codes
    assert await attempt(password="wrong", code=phone(key, clock, 1)) == (401, "INVALID_CREDENTIALS")
    assert await attempt(code=phone(key, clock)) == (400, "CODE_INVALID")  # already used to turn it on
    assert await attempt(code=phone(key, clock, 5)) == (400, "CODE_INVALID")
    clock[0] += 30
    code = phone(key, clock)
    assert await attempt(code=f"{code[:3]} {code[3:]}") == (200, None)
    assert await attempt(code=code) == (400, "CODE_INVALID")


async def test_a_recovery_code_works_once(visitor, clock):
    _, credentials, _, recovery = await turned_on(visitor, clock)
    typed = recovery[0].upper().replace("-", " ")
    assert (await visitor().post(LOGIN, json={**credentials, "code": typed})).status_code == 200
    assert (await visitor().post(LOGIN, json={**credentials, "code": typed})).status_code == 400
    assert (await visitor().post(LOGIN, json={**credentials, "code": recovery[1]})).status_code == 200


async def test_the_database_holds_no_usable_secret(visitor, clock):
    _, _, key, recovery = await turned_on(visitor, clock)
    stored = str(await db.admins.find_one())
    assert key not in stored and base64.b32decode(key).hex() not in stored
    assert not any(code in stored or code.replace("-", "") in stored for code in recovery)


async def test_setup_needs_the_password_and_a_working_code(visitor, clock):
    me, credentials = visitor(), await create_admin()
    await me.post(LOGIN, json=credentials)
    assert (await me.post(f"{STEP}/enable", json={"code": "123456"})).status_code == 400
    assert (await me.post(f"{STEP}/setup", json={"password": "wrong"})).status_code == 400
    setup = (await me.post(f"{STEP}/setup", json={"password": credentials["password"]})).json()["data"]
    assert setup["qr"].startswith("data:image/svg+xml")
    for steps, problem in ((9, "CLOCK_WRONG"), (90, "CODE_INVALID")):
        refused = await me.post(f"{STEP}/enable", json={"code": phone(setup["key"], clock, steps)})
        assert (refused.status_code, refused.json()["error"]["code"]) == (400, problem)
    assert (await visitor().post(LOGIN, json=credentials)).status_code == 200  # unfinished setup locks nobody out


async def test_turning_it_on_ends_other_sessions_and_off_needs_both(visitor, clock):
    credentials = await create_admin()
    me, thief = visitor(), visitor()
    for client in (me, thief):
        await client.post(LOGIN, json=credentials)
    password = {"password": credentials["password"]}
    key = (await me.post(f"{STEP}/setup", json=password)).json()["data"]["key"]
    await me.post(f"{STEP}/enable", json={"code": phone(key, clock)})
    assert (await thief.get("/api/admin/auth/me")).status_code == 401
    assert (await me.get("/api/admin/auth/me")).status_code == 200
    assert (await me.post(f"{STEP}/setup", json=password)).status_code == 409
    clock[0] += 30
    assert (await me.post(f"{STEP}/disable", json={"password": "wrong", "code": phone(key, clock)})).status_code == 400
    assert (await me.post(f"{STEP}/disable", json={**password, "code": phone(key, clock, 7)})).status_code == 400
    assert (await me.post(f"{STEP}/disable", json={**password, "code": phone(key, clock)})).status_code == 204
    assert (await visitor().post(LOGIN, json=credentials)).status_code == 200


async def test_guessing_codes_is_limited(visitor, clock, configure):
    _, credentials, _, _ = await turned_on(visitor, clock)
    configure(rate_limit_multiplier=1)
    statuses = [(await visitor().post(LOGIN, json={**credentials, "code": f"00000{i}"})).status_code for i in range(7)]
    assert statuses[0] == 400 and statuses[-1] == 429
