import asyncio
import re
from datetime import timedelta

from bson import ObjectId

from app.clock import now
from app.database import db
from app.services.reactions import delete_orphans, reconcile_counts

from .conftest import post, sign_in


async def publish(visitor) -> str:
    return (await post(visitor(), 201, content="Something to react to")).json()["data"]["message"]["id"]


async def react(client, message_id, kind, expect=200):
    response = await client.post(f"/api/messages/{message_id}/reactions", json={"type": kind})
    assert response.status_code == expect, response.text
    return response.json().get("data")


async def report(client, message_id, expect, reason="spam"):
    response = await client.post(f"/api/messages/{message_id}/report", json={"reason": reason})
    assert response.status_code == expect, response.text
    return response.json()


async def counts(message_id) -> dict:
    return (await db.messages.find_one({"_id": ObjectId(message_id)}))["reactionCounts"]


async def test_one_reaction_per_session(visitor):
    message, me = await publish(visitor), visitor()
    assert await react(me, message, "love") == {
        "myReaction": "love",
        "reactionCounts": {"love": 1, "support": 0, "funny": 0, "like": 0},
    }
    assert (await react(me, message, "love"))["reactionCounts"]["love"] == 1
    switched = (await react(me, message, "support"))["reactionCounts"]
    assert (switched["love"], switched["support"]) == (0, 1)
    assert (await me.get("/api/messages")).json()["data"][0]["myReaction"] == "support"
    assert (await visitor().get("/api/messages")).json()["data"][0]["myReaction"] is None
    for _ in range(2):
        cleared = (await me.delete(f"/api/messages/{message}/reactions")).json()["data"]
        assert cleared["myReaction"] is None and cleared["reactionCounts"]["support"] == 0
    assert (await counts(message))["support"] == 0


async def test_counts_stay_exact_under_load(visitor):
    message, me = await publish(visitor), visitor()
    await react(me, message, "like")  # sets the cookie
    kinds = ["love", "like", "funny", "support"]
    await asyncio.gather(*(react(me, message, kinds[i % 4]) for i in range(24)))
    await asyncio.gather(*(react(visitor(), message, "love") for _ in range(10)))
    assert sum((await counts(message)).values()) == 11
    assert await db.reactions.count_documents({}) == 11


async def test_stores_only_a_hash_of_the_session(visitor):
    message = await publish(visitor)
    response = await visitor().post(f"/api/messages/{message}/reactions", json={"type": "like"})
    token = re.search("relief_sid=([^;]+)", response.headers["set-cookie"])[1]
    stored = await db.reactions.find_one()
    assert re.fullmatch("[a-f0-9]{64}", stored["anonymousSessionHash"]) and token not in str(stored)


async def test_validates_the_reaction_and_the_message(visitor):
    message = await publish(visitor)
    await react(visitor(), message, "angry", 400)
    await react(visitor(), "507f1f77bcf86cd799439011", "love", 404)
    await db.messages.update_one({"_id": ObjectId(message)}, {"$set": {"status": "REMOVED"}})
    await react(visitor(), message, "love", 404)


async def test_background_repairs(visitor):
    message = await publish(visitor)
    await react(visitor(), message, "love")
    wrong = {"reactionCounts.love": 9, "reactionCounts.like": 4}
    await db.messages.update_one({"_id": ObjectId(message)}, {"$set": wrong})
    assert await reconcile_counts(now() - timedelta(minutes=1)) == 1
    assert await counts(message) == {"love": 1, "support": 0, "funny": 0, "like": 0}
    assert await delete_orphans() == 0
    await db.messages.delete_one({"_id": ObjectId(message)})
    assert await delete_orphans() == 1


async def test_one_report_per_session(visitor):
    message, me = await publish(visitor), visitor()
    await report(me, message, 201)
    assert (await report(me, message, 409, "threats"))["error"]["code"] == "ALREADY_REPORTED"
    await report(me, message, 400, "boring")
    assert (await db.messages.find_one())["reportCount"] == 1


async def test_enough_reports_hide_a_message_unless_an_admin_approved_it(visitor):
    message = await publish(visitor)
    for _ in range(4):
        await report(visitor(), message, 201)
    assert (await visitor().get(f"/api/messages/{message}")).status_code == 200
    await report(visitor(), message, 201)
    assert (await visitor().get(f"/api/messages/{message}")).status_code == 404
    assert (await visitor().get("/api/messages")).json()["data"] == []

    admin = await sign_in(visitor())
    await admin.patch(f"/api/admin/messages/{message}/status", json={"status": "APPROVED"})
    await report(visitor(), message, 201)
    assert (await visitor().get(f"/api/messages/{message}")).status_code == 200
