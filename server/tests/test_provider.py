"""The real Anthropic SDK talks to a local stand-in that speaks the Messages API."""

import asyncio
import json
from datetime import UTC, datetime

import pytest

from app.clock import now
from app.database import db
from app.jobs import process_moderation_queue
from app.moderation.providers import _CATEGORIES, OpenAIProvider, ProviderError

from .conftest import giphy_item, post, sign_in, stub_server

LONG_AGO = datetime(2000, 1, 1, tzinfo=UTC)


def answer(ratings=None, **changes):
    text = json.dumps({**dict.fromkeys(_CATEGORIES, "none"), **(ratings or {})})
    body = {
        "id": "msg_1",
        "type": "message",
        "role": "assistant",
        "model": "stub",
        "content": [{"type": "text", "text": text}],
        "stop_reason": "end_turn",
        "stop_sequence": None,
        "usage": {"input_tokens": 1, "output_tokens": 1},
        **changes,
    }

    async def reply(_url, _body):
        return 200, body

    return reply


async def server_error(_url, _body):
    return 500, {}


async def bad_key(_url, _body):
    return 401, {"type": "error", "error": {"type": "authentication_error", "message": "no"}}


async def too_slow(_url, _body):
    await asyncio.sleep(1.5)
    return 200, {}


cut_off = answer(stop_reason="max_tokens", content=[{"type": "text", "text": '{"hate":'}])


@pytest.fixture
async def ai(configure, visitor):
    async def gif(_url, _body):
        return 200, {"data": giphy_item("cat123")}

    async with stub_server(answer()) as stub, stub_server(gif) as giphy:
        configure(
            moderation_provider="anthropic",
            anthropic_api_key="stub",
            anthropic_base_url=stub.url,
            moderation_timeout_ms=800,
            moderation_max_attempts=3,
            giphy_api_key="stub",
            giphy_base_url=giphy.url,
        )
        yield stub


async def feed(visitor):
    return (await visitor().get("/api/messages")).json()["data"]


async def make_due():
    await db.messages.update_one({}, {"$set": {"moderationJob.nextAttemptAt": LONG_AGO}})


async def test_sends_text_name_and_still(visitor, ai):
    await post(visitor(), 201, displayName="Dreamer", gif={"provider": "giphy", "id": "cat123"})
    call = ai.calls[0]
    assert call.url == "/v1/messages" and call.body["model"] == "claude-opus-5-5"
    assert call.body["output_config"]["effort"] == "low"
    assert call.body["output_config"]["format"]["type"] == "json_schema"
    image, text = call.body["messages"][0]["content"]
    assert image["source"]["url"] == "https://media1.giphy.com/media/cat123/200w_s.gif"
    sent = json.loads(text["text"])
    assert (sent["display_name"], sent["message"]) == ("Dreamer", "A quiet morning, finally.")
    logged = await db.moderation_logs.find_one()
    assert (logged["decision"], logged["provider"]) == ("APPROVED", "anthropic")


async def test_clear_is_rejected_and_possible_is_reviewed(visitor, ai):
    ai.handler = answer({"harassment": "clear"})
    assert (await post(visitor(), 422)).json()["error"]["categories"] == ["harassment"]
    ai.handler = answer({"threats": "possible"})
    await post(visitor(), 202)
    assert await feed(visitor) == []


async def test_ai_may_clear_a_pattern_but_never_a_crisis(visitor, ai):
    await post(visitor(), 201, content="I'm going to kill him if he eats my fries again lol")
    response = await post(visitor(), 202, content="I want to die and I have the pills right now")
    assert response.json()["data"]["support"] is True


async def test_no_ai_call_for_what_the_rules_refuse(visitor, ai):
    await post(visitor(), 422, content="mail me: a.person@example.com")
    assert ai.calls == []


async def test_a_refusal_waits_for_a_person(visitor, ai):
    ai.handler = answer(stop_reason="refusal", content=[])
    await post(visitor(), 202)


@pytest.mark.parametrize("failure", [server_error, bad_key, too_slow, cut_off], ids=["500", "key", "slow", "cut off"])
async def test_nothing_is_published_when_the_provider_fails(visitor, ai, failure):
    ai.handler = failure
    await post(visitor(), 202)
    stored = await db.messages.find_one()
    assert stored["status"] == "PENDING_REVIEW" and stored["moderationJob"]["nextAttemptAt"] > now()
    assert await feed(visitor) == []


async def test_publishes_once_the_provider_recovers(visitor, ai):
    ai.handler = bad_key
    await post(visitor(), 202)
    assert await process_moderation_queue() == 0  # not due yet
    await make_due()
    ai.handler = answer()
    assert sum(await asyncio.gather(*(process_moderation_queue() for _ in range(3)))) == 1  # one worker claims it
    assert len(await feed(visitor)) == 1


async def test_gives_up_and_leaves_it_to_a_person(visitor, ai):
    ai.handler = bad_key
    await post(visitor(), 202)
    for _ in range(2):
        await make_due()
        await process_moderation_queue()
    stored = await db.messages.find_one()
    assert stored["status"] == "PENDING_REVIEW" and "moderationJob" not in stored
    admin = await sign_in(visitor())
    await admin.patch(f"/api/admin/messages/{stored['_id']}/status", json={"status": "APPROVED"})
    logged = await db.moderation_logs.find_one({"provider": "admin"})
    assert logged["falsePositive"] is False  # an outage is not a wrong call


async def test_an_admin_decision_made_meanwhile_stands(visitor, ai):
    async def admin_acts_first(url, body):
        await db.messages.update_one({}, {"$set": {"status": "REJECTED"}, "$unset": {"moderationJob": 1}})
        return await answer()(url, body)

    ai.handler = admin_acts_first
    await post(visitor(), 422)
    assert (await db.messages.find_one())["status"] == "REJECTED"


async def test_openai(app):
    async def scores(_url, _body):
        return 200, {"results": [{"category_scores": {"harassment/threatening": 0.9, "self-harm/intent": 0.2}}]}

    async with stub_server(scores) as stub:
        provider = OpenAIProvider("k", stub.url, 1)
        found = {f.category: f.score for f in await provider.classify("x", "", None)}
        assert (found["threats"], found["self_harm_intent"], found["hate"]) == (0.9, 0.2, 0)
        stub.handler = bad_key
        with pytest.raises(ProviderError) as error:
            await provider.classify("x", "", None)
        assert error.value.permanent
