import asyncio
import json
import logging
import re
from datetime import datetime, timedelta
from urllib.parse import parse_qs, urlsplit

import pytest

from app.clock import now
from app.database import db
from app.security import keyed_hash

from .conftest import giphy_item, post, stored_message, stub_server, submission

LIBRARY = {
    "cat123": giphy_item("cat123"),
    "adult1": giphy_item("adult1", rating="r"),
    "evilhost": giphy_item("evilhost", images={"downsized": {"url": "https://evil.example/x.gif"}}),
}
JSON = {"content-type": "application/json"}


def long_text(words: int) -> str:
    """Different words every time, so that the checks for repeated text stay out of the way."""
    abc = "abcdefghijklmnopqrstuvwxy"
    return " ".join(abc[i % 25] + abc[i // 25 % 25] + abc[i // 625 % 25] + abc[i * 7 % 25] + "m" for i in range(words))


async def library(url, _body):
    parts = urlsplit(url)
    if parts.path.endswith("/search"):
        offset = int(parse_qs(parts.query)["offset"][0])
        return 200, {"data": list(LIBRARY.values()), "pagination": {"total_count": 60, "count": 24, "offset": offset}}
    item = LIBRARY.get(parts.path.split("/")[-1])
    return (200, {"data": item}) if item else (404, {})


@pytest.fixture
async def giphy(configure):
    async with stub_server(library) as stub:
        configure(giphy_api_key="stub-key", giphy_base_url=stub.url)
        yield stub


async def feed(client) -> list[dict]:
    return (await client.get("/api/messages")).json()["data"]


# --- Publishing ---------------------------------------------------------------


async def test_publishes_without_an_account(visitor):
    data = (await post(visitor(), 201)).json()["data"]
    assert data["status"] == "APPROVED" and data["support"] is False
    assert data["message"]["displayName"] == "Anonymous"
    assert [m["content"] for m in await feed(visitor())] == ["A quiet morning, finally."]


async def test_a_name_belongs_to_one_message_only(visitor):
    me = visitor()
    one = await post(me, 201, displayName="  Dreamer ")
    two = await post(me, 201, content="Second thought")
    assert one.json()["data"]["message"]["displayName"] == "Dreamer"
    assert two.json()["data"]["message"]["displayName"] == "Anonymous"


async def test_never_exposes_or_stores_the_author(visitor):
    response = await post(visitor(), 201)
    fields = "author commentCount content edited game photo question truncated displayName gif id"
    counts = {"myReaction", "publishedAt", "reactionCounts"}
    assert set(response.json()["data"]["message"]) == {*fields.split(), *counts}
    cookie = response.headers["set-cookie"]
    assert "HttpOnly" in cookie and "samesite=lax" in cookie.lower()
    token = re.search("relief_sid=([^;]+)", cookie)[1]
    stored = str(await db.messages.find_one())
    assert token not in stored and keyed_hash("session", token) not in stored and "127.0.0.1" not in stored


async def test_readers_get_no_cookie(visitor):
    assert "set-cookie" not in (await visitor().get("/api/messages")).headers


async def test_stores_emoji_and_markup_as_typed(visitor):
    content = 'Feeling 🫂❤️👨‍👩‍👧 <script>alert(1)</script> & "quotes"'
    response = await post(visitor(), 201, content=content)
    assert response.json()["data"]["message"]["content"] == content
    assert response.headers["content-type"].startswith("application/json")


@pytest.mark.parametrize("content", ["", "   \n\t ", "​​"])
async def test_refuses_an_empty_message(visitor, content):
    assert (await post(visitor(), 400, content=content)).json()["error"]["code"] == "EMPTY_MESSAGE"


async def test_messages_have_no_character_limit(visitor):
    content = long_text(15_000)
    assert len(content) > 85_000
    message = (await post(visitor(), 201, content=content)).json()["data"]["message"]
    assert message["content"] == content and message["truncated"] is False

    # The feed carries the opening; the message itself is complete.
    [shown] = await feed(visitor())
    assert shown["truncated"] is True and len(shown["content"]) <= 900 and content.startswith(shown["content"])
    whole = (await visitor().get(f"/api/messages/{shown['id']}")).json()["data"]
    assert whole["content"] == content and whole["truncated"] is False


async def test_only_an_upload_meant_to_do_harm_is_too_large(visitor):
    response = await post(visitor(), 413, content="x" * 600_000)
    assert response.json()["error"]["code"] == "PAYLOAD_TOO_LARGE"

    async def chunks():  # no content-length to judge by
        for _ in range(120):
            yield b"x" * 50_000

    assert (await visitor().post("/api/messages", content=chunks())).status_code == 413
    assert (await visitor().post("/api/messages/x/report", content=b"x" * 40_000)).status_code == 413


async def test_names_stay_short(visitor):
    await post(visitor(), 201, displayName="👨‍👩‍👧" * 30)
    await post(visitor(), 400, displayName="x" * 31)


async def test_sending_twice_returns_the_first_result(visitor):
    me, body = visitor(), submission()
    results = await asyncio.gather(*(me.post("/api/messages", json=body) for _ in range(3)))
    for r in results:
        assert r.status_code < 300 or r.json()["error"]["code"] == "DUPLICATE_MESSAGE"
    assert (await me.post("/api/messages", json=body)).status_code == 201
    assert await db.messages.count_documents({}) == 1


async def test_repeats_and_copied_spam(visitor):
    content, me = "This exact sentence is long enough to be recognised as a copy.", visitor()
    await post(me, 201, content=content)
    assert (await post(me, 400, content=f"{content}!!")).json()["error"]["code"] == "DUPLICATE_MESSAGE"
    await post(visitor(), 202, content=content)
    await post(visitor(), 202, content=content)
    assert "duplicate" in (await post(visitor(), 422, content=content)).json()["error"]["categories"]
    await post(visitor(), 201, content="I miss you")
    await post(visitor(), 201, content="I miss you")  # short feelings are shared by many


async def test_a_rejection_is_explained_private_and_fixable(visitor):
    me = visitor()
    error = (await post(me, 422, content="Call me on 415-555-0134 please")).json()["error"]
    assert error["code"] == "MESSAGE_REJECTED" and error["categories"] == ["personal_information"]
    assert "phone" in error["message"]
    assert await feed(me) == []
    stored = await db.messages.find_one()
    assert stored["content"] == "Call me on [removed] please" and isinstance(stored["expiresAt"], datetime)
    assert (await me.get(f"/api/messages/{stored['_id']}")).status_code == 404
    await post(me, 201, content="Call me please")


async def test_offers_support_and_still_publishes(visitor):
    response = await post(visitor(), 201, content="Some days I don't want to be here and I can't say it out loud.")
    assert response.json()["data"]["support"] is True


async def test_refuses_malformed_input(visitor):
    me = visitor()
    for bad in ({"content": {"$gt": ""}}, {"status": "APPROVED"}, {"submissionId": "nope"}):
        error = (await post(me, 400, **bad)).json()["error"]
        assert error["code"] == "VALIDATION_ERROR" and error["details"][0]["field"] == next(iter(bad))
    broken = await me.post("/api/messages", content="{bad", headers=JSON)
    assert (broken.status_code, broken.json()["error"]["code"]) == (400, "INVALID_JSON")
    assert (await me.post("/api/messages", content="[" * 30_000, headers=JSON)).status_code == 400
    assert (await me.post("/api/messages", content="hi", headers={"content-type": "text/plain"})).status_code == 400
    assert (await me.get("/api/messages/not-an-id")).status_code == 400


async def test_half_an_emoji_is_not_a_crash(visitor):
    raw = json.dumps(submission(content="half an emoji \ud83d here"))
    assert (await visitor().post("/api/messages", content=raw, headers=JSON)).status_code in (201, 400)


async def test_refuses_writes_from_other_websites(visitor):
    evil = await visitor().post("/api/messages", json=submission(), headers={"origin": "https://evil.example"})
    assert evil.status_code == 403
    ours = await visitor().post("/api/messages", json=submission(), headers={"origin": "http://localhost:5173"})
    assert ours.status_code == 201 and ours.headers["access-control-allow-origin"] == "http://localhost:5173"


# --- GIFs ---------------------------------------------------------------------


async def test_gif_search_hides_the_key(visitor, giphy, caplog):
    with caplog.at_level(logging.INFO):
        response = await visitor().get("/api/gifs/search", params={"q": "Cats"})
    body = response.json()
    assert [g["id"] for g in body["data"]] == ["cat123"]  # over-rated and off-host items are dropped
    assert body["meta"] == {"nextOffset": 24, "attribution": "Powered by GIPHY"}
    assert "stub-key" not in response.text and "api_key=stub-key" in giphy.calls[0].url
    # GIPHY addresses hold the key and the search, so no library may log them.
    assert "stub-key" not in caplog.text and "Cats" not in caplog.text
    await visitor().get("/api/gifs/search", params={"q": "cats"})
    assert len(giphy.calls) == 1  # cached
    assert (await visitor().get("/api/gifs/search", params={"q": " "})).status_code == 400


async def test_attaches_a_gif_using_only_provider_details(visitor, giphy):
    gif = {"provider": "giphy", "id": "cat123"}
    shown = (await post(visitor(), 201, gif=gif)).json()["data"]["message"]["gif"]
    assert (shown["url"], shown["width"]) == ("https://media1.giphy.com/media/cat123/giphy.gif", 400)
    assert (await post(visitor(), 201, content="", gif=gif)).json()["data"]["message"]["content"] == ""
    assert (await db.messages.find_one())["gifProviderId"] == "cat123"
    await post(visitor(), 400, gif={**gif, "url": "https://evil.example/x.gif"})


@pytest.mark.parametrize("gif_id", ["adult1", "evilhost", "missing"])
async def test_refuses_unsuitable_gifs(visitor, giphy, gif_id):
    response = await post(visitor(), 400, gif={"provider": "giphy", "id": gif_id})
    assert response.json()["error"]["code"] == "INVALID_GIF"


async def test_text_still_posts_when_giphy_is_down(visitor, giphy):
    async def down(_url, _body):
        return 500, {}

    giphy.handler = down
    response = await visitor().get("/api/gifs/search", params={"q": "dogs"})
    assert (response.status_code, response.json()["error"]["code"]) == (502, "GIF_PROVIDER_ERROR")
    await post(visitor(), 502, gif={"provider": "giphy", "id": "other"})
    await post(visitor(), 201)


# --- Feed ---------------------------------------------------------------------


async def test_pages_without_gaps_or_repeats(visitor):
    start = now()
    for i in range(45):  # groups of five share one time
        await stored_message(content=f"m{i}", publishedAt=start - timedelta(seconds=i // 5))
    await stored_message(status="PENDING_REVIEW", publishedAt=start + timedelta(seconds=1))
    seen, cursor, me = [], None, visitor()
    while True:
        params = {"limit": 10} | ({"cursor": cursor} if cursor else {})
        body = (await me.get("/api/messages", params=params)).json()
        seen += body["data"]
        cursor = body["meta"]["nextCursor"]
        if not cursor:
            break
    assert len(seen) == len({m["id"] for m in seen}) == 45
    times = [m["publishedAt"] for m in seen]
    assert times == sorted(times, reverse=True)
    assert (await me.get("/api/messages", params={"cursor": "garbage"})).status_code == 400
    assert (await me.get("/api/messages", params={"limit": 1000})).status_code == 400


async def test_the_feed_uses_an_index(visitor):
    query = {"parentId": None, "status": "APPROVED"}
    plan = await db.messages.find(query).sort([("publishedAt", -1), ("_id", -1)]).limit(21).explain()
    text = json.dumps(plan["queryPlanner"]["winningPlan"], default=str)
    assert "IXSCAN" in text and '"SORT"' not in text


async def test_health_and_consistent_errors(visitor):
    me = visitor()
    assert (await me.get("/api/health")).status_code == 200
    assert (await me.get("/api/health/ready")).json()["checks"]["database"] is True
    for missing in (await me.get("/api/nothing"), await me.put("/api/messages"), await me.get("/docs")):
        assert missing.status_code == 404
        assert missing.json()["error"]["requestId"] == missing.headers["x-request-id"]
        assert "default-src 'none'" in missing.headers["content-security-policy"]


async def test_an_unexpected_error_reveals_nothing(visitor, monkeypatch):
    async def broken(*_args):
        raise RuntimeError("secret detail")

    monkeypatch.setattr("app.routes.public.get_feed", broken)
    response = await visitor().get("/api/messages")
    assert response.status_code == 500 and response.json()["error"]["code"] == "INTERNAL_ERROR"
    assert "secret" not in response.text
