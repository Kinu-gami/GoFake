"""The administrator's choice of what happens to messages the checks are unsure about."""

from datetime import UTC, datetime

import pytest

from app.database import db
from app.jobs import process_moderation_queue
from app.moderation.automatic import settle
from app.moderation.policy import Finding, decide
from app.moderation.providers import get_provider
from app.services.messages import recheck_waiting

from .conftest import post, sign_in, stored_message
from .test_comments_and_photos import comment, picture
from .test_provider import ai, answer, server_error  # noqa: F401

THREAT = "I swear I'll kill him if he eats my lunch again"


async def choose(visitor, mode):
    admin = await sign_in(visitor())
    response = await admin.patch("/api/admin/moderation", json={"unclear": mode})
    assert response.status_code == 200, response.text
    return response.json()["data"]


def outcome(mode, *categories, score=0.6):
    return settle(decide([Finding(c, score) for c in categories]), mode).status


@pytest.mark.parametrize(
    ("categories", "refuse", "publish"),
    [
        (["harassment"], "REJECTED", "APPROVED"),
        (["spam", "self_harm"], "REJECTED", "APPROVED"),
        (["threats"], "REJECTED", "REJECTED"),
        (["unsafe_gif"], "REJECTED", "REJECTED"),
        (["something_new"], "REJECTED", "REJECTED"),
        (["photo"], "PENDING_REVIEW", "PENDING_REVIEW"),
        (["photo", "harassment"], "REJECTED", "PENDING_REVIEW"),
        (["self_harm"], "APPROVED", "APPROVED"),
    ],
)
def test_what_each_choice_does(categories, refuse, publish):
    assert (outcome("refuse", *categories), outcome("publish", *categories)) == (refuse, publish)


@pytest.mark.parametrize("mode", ["wait", "refuse", "publish"])
def test_what_no_choice_changes(mode):
    assert outcome(mode, "self_harm_intent", "threats", score=0.75) == "PENDING_REVIEW"
    assert outcome(mode, "harassment", score=0.95) == "REJECTED"
    assert outcome(mode, "harassment", score=0.1) == "APPROVED"


def test_a_score_near_zero_is_not_a_flag():
    calm = decide([Finding("self_harm", 0.0005), Finding("self_harm_intent", 0.0002)])
    assert calm.categories == [] and not calm.support_suggested
    assert decide([Finding("self_harm", 0.6)]).support_suggested


async def test_refuses_by_itself_and_an_administrator_can_undo_it(visitor):
    await post(visitor(), 202, content=THREAT)
    assert await choose(visitor, "refuse") == {"unclear": "refuse", "provider": "rules", "rechecking": 1}
    await process_moderation_queue()
    stored = await db.messages.find_one()
    assert stored["status"] == "REJECTED" and stored["moderationResult"]["automatic"] is True
    response = await post(visitor(), 422, content=THREAT + ", honestly")
    assert "couldn't be sure" in response.json()["error"]["message"]


async def test_publishes_by_itself(visitor, ai):  # noqa: F811
    await choose(visitor, "publish")
    ai.handler = answer({"harassment": "possible"})
    await post(visitor(), 201)
    ai.handler = answer({"sexual_minors": "possible"})
    await post(visitor(), 422, content="Something else entirely, said differently")


async def test_photos_wait_without_ai_and_are_checked_once_there_is_one(visitor, ai, configure):  # noqa: F811
    configure(moderation_provider="rules", moderation_rules_only_action="approve")
    await choose(visitor, "refuse")
    parent = await stored_message()
    await comment(visitor(), parent["_id"], 202, photo=picture())
    configure(moderation_provider="anthropic")
    get_provider.cache_clear()  # the API restarts to use a new key
    assert await recheck_waiting(only_outdated=True) == 1
    await process_moderation_queue()
    assert await db.messages.count_documents({"status": "APPROVED"}) == 2
    assert await recheck_waiting(only_outdated=True) == 0


async def test_an_outage_never_leaves_work_for_a_person(visitor, ai, configure):  # noqa: F811
    configure(moderation_max_attempts=1)
    await choose(visitor, "publish")
    ai.handler = server_error
    await post(visitor(), 202)
    assert (await db.messages.find_one())["moderationJob"]["attempts"] == 1
    await db.messages.update_one({}, {"$set": {"moderationJob.nextAttemptAt": datetime(2000, 1, 1, tzinfo=UTC)}})
    ai.handler = answer()
    await process_moderation_queue()
    assert (await db.messages.find_one())["status"] == "APPROVED"


async def test_reported_messages_still_wait(visitor):
    await stored_message(status="PENDING_REVIEW", moderationResult={"categories": ["reported"], "provider": "rules"})
    assert (await choose(visitor, "publish"))["rechecking"] == 0


async def test_only_full_administrators_choose(visitor):
    moderator = await sign_in(visitor(), "moderator")
    assert (await moderator.get("/api/admin/moderation")).json()["data"]["unclear"] == "wait"
    assert (await moderator.patch("/api/admin/moderation", json={"unclear": "publish"})).status_code == 403
    admin = await sign_in(visitor())
    assert (await admin.patch("/api/admin/moderation", json={"unclear": "anything"})).status_code == 400
