import pytest
from starlette.requests import Request

from app.http import client_ip

from .conftest import create_admin, post, stub_server


@pytest.fixture
async def real_limits(configure):
    async def turnstile(_url, body):
        return 200, {"success": body["response"] == "good"}

    async with stub_server(turnstile) as stub:
        configure(
            rate_limit_multiplier=1,
            turnstile_site_key="site",
            turnstile_secret_key="secret",
            turnstile_verify_url=stub.url,
        )
        yield


async def test_captcha_then_session_then_address(visitor, real_limits):
    me = visitor()
    for letter in "abcde":
        await post(me, 201, content=f"Thought {letter}")
    assert (await post(me, 403, content="Sixth")).json()["error"]["code"] == "CAPTCHA_REQUIRED"
    await post(me, 403, content="Sixth", captchaToken="bad")
    await post(me, 201, content="Sixth", captchaToken="good")
    limited = await post(me, 429, content="Ninth", captchaToken="good")
    assert limited.json()["error"]["code"] == "RATE_LIMITED" and int(limited.headers["retry-after"]) > 0
    last = None
    for i in range(14):
        last = await post(visitor(), content=f"New {i}", captchaToken="good")
    assert last.status_code == 429  # clearing cookies does not help for long
    assert (await visitor().get("/api/messages")).status_code == 200  # reading still works
    config = (await visitor().get("/api/config")).json()["data"]
    assert config == {"gifsEnabled": False, "captchaSiteKey": "site", "facePhotos": False}


async def test_slows_password_guessing(visitor, real_limits):
    good = await create_admin()
    for _ in range(10):
        response = await visitor().post("/api/admin/auth/login", json={**good, "password": "wrong"})
        assert response.status_code == 401
    assert (await visitor().post("/api/admin/auth/login", json=good)).status_code == 429


async def test_gif_search_without_a_key(visitor):
    response = await visitor().get("/api/gifs/search", params={"q": "cat"})
    assert (response.status_code, response.json()["error"]["code"]) == (503, "GIFS_NOT_CONFIGURED")


@pytest.mark.parametrize(("proxies", "expected"), [(0, "10.0.0.1"), (1, "3.3.3.3"), (2, "2.2.2.2"), (9, "1.1.1.1")])
def test_believes_only_the_configured_proxies(configure, proxies, expected):
    configure(trust_proxy=proxies)
    headers = [(b"x-forwarded-for", b"1.1.1.1, 2.2.2.2"), (b"x-forwarded-for", b"3.3.3.3")]
    assert client_ip(Request({"type": "http", "client": ("10.0.0.1", 1), "headers": headers})) == expected
