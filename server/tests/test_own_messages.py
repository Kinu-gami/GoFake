import pytest
from bson import ObjectId

from app.database import db
from app.moderation import ModerationUnavailable
from app.services import messages

from .conftest import post
from .test_comments_and_photos import ai, comment, comments, picture  # noqa: F401
from .test_profiles import data, join


async def publish(client, **changes) -> str:
    return (await post(client, 201, **changes)).json()["data"]["message"]["id"]


async def change(client, message: str, text: str, expect: int = 200) -> dict:
    response = await client.patch(f"/api/messages/{message}", json={"content": text})
    assert response.status_code == expect, response.text
    return response.json()


async def test_changes_my_message_and_says_so(visitor):
    me = await join(visitor)
    message = await publish(me, content="I own nine spoons")
    before = (await data(visitor(), "/messages"))[0]
    assert before["edited"] is False
    await visitor().post(f"/api/messages/{message}/reactions", json={"type": "love"})
    changed = (await change(me, message, "  I own ten spoons  "))["data"]["message"]
    assert (changed["content"], changed["edited"]) == ("I own ten spoons", True)
    after = (await data(visitor(), "/messages"))[0]
    assert (after["content"], after["edited"], after["publishedAt"]) == (
        "I own ten spoons",
        True,
        before["publishedAt"],
    )
    assert after["reactionCounts"]["love"] == 1
    assert "nine" not in str(await db.messages.find_one({"_id": ObjectId(message)}))


async def test_saving_without_a_change_is_not_an_edit(visitor):
    me = await join(visitor)
    message = await publish(me, content="Same old")
    assert (await change(me, message, "Same old"))["data"]["message"]["edited"] is False


async def test_a_change_is_checked_before_anyone_sees_it(visitor, monkeypatch):
    me = await join(visitor)
    message = await publish(me, content="Perfectly nice words")
    refused = await change(me, message, "Call me on +1 415 555 0132", 422)
    assert refused["error"]["code"] == "MESSAGE_REJECTED"
    assert (await data(visitor(), "/messages"))[0]["content"] == "Perfectly nice words"

    async def down(*_):
        raise ModerationUnavailable("down")

    monkeypatch.setattr(messages, "moderate", down)
    await change(me, message, "Also nice words", 503)
    shown = (await data(visitor(), "/messages"))[0]
    assert (shown["content"], shown["edited"]) == ("Perfectly nice words", False)


async def test_only_the_fake_who_wrote_it(visitor):
    me, other = await join(visitor), await join(visitor, "SirSpoon")
    mine, nobodys = await publish(me, content="Mine"), await publish(visitor(), content="Posted without a fake")
    for client, message, code in ((other, mine, 404), (visitor(), mine, 401), (me, nobodys, 404)):
        await change(client, message, "Hijacked", code)
        assert (await client.delete(f"/api/messages/{message}")).status_code == code
    assert {m["content"] for m in await data(visitor(), "/messages")} == {"Mine", "Posted without a fake"}


async def test_what_was_hidden_or_removed_cannot_be_edited_back(visitor):
    me = await join(visitor)
    message = await publish(me, content="Now you see me")
    await db.messages.update_one({"_id": ObjectId(message)}, {"$set": {"status": "REMOVED"}})
    await change(me, message, "Peekaboo", 404)


async def test_empty_text_needs_a_picture(visitor, ai):  # noqa: F811
    me = await join(visitor)
    words = await publish(me, content="Only words")
    assert (await change(me, words, "   ", 400))["error"]["code"] == "EMPTY_MESSAGE"
    photo = await publish(me, content="Look", photo=picture())
    changed = (await change(me, photo, ""))["data"]["message"]
    assert changed["content"] == "" and changed["photo"]


async def test_a_game_can_be_deleted_but_not_changed(visitor):
    me = await join(visitor)
    claims = {"content": "", "claims": ["I met a ghost", "I own a boat", "I fear soup"], "lie": 1}
    game = await publish(me, **claims)
    assert (await change(me, game, "All true", 400))["error"]["code"] == "NOT_EDITABLE"
    assert (await me.delete(f"/api/messages/{game}")).status_code == 204


async def test_deleting_takes_the_comments_and_photo_along(visitor, ai):  # noqa: F811
    me, other = await join(visitor), await join(visitor, "SirSpoon")
    message = await publish(me, content="Look at this", photo=picture())
    await comment(other, message, content="Lovely")
    assert (await me.delete(f"/api/messages/{message}")).status_code == 204
    assert await data(visitor(), "/messages") == []
    assert (await visitor().get(f"/api/messages/{message}")).status_code == 404
    assert (await visitor().get(f"/api/messages/{message}/photo")).status_code == 404
    assert await db.messages.count_documents({}) == await db.photos.count_documents({}) == 0
    assert (await me.delete(f"/api/messages/{message}")).status_code == 404


async def test_my_comment_on_someone_elses_message(visitor):
    me, other = await join(visitor), await join(visitor, "SirSpoon")
    message = await publish(other, content="Say something")
    mine = (await comment(me, message, content="Somthing"))["data"]["message"]["id"]
    await change(me, mine, "Something")
    shown = (await data(visitor(), f"/messages/{message}/comments"))[0]
    assert (shown["content"], shown["edited"]) == ("Something", True)
    await change(other, mine, "Nonsense", 404)  # not even under one's own message
    assert (await me.delete(f"/api/messages/{mine}")).status_code == 204
    assert (await data(visitor(), "/messages"))[0]["commentCount"] == 0


@pytest.mark.parametrize("body", [{}, {"content": 5}, {"content": "Hi", "displayName": "Someone"}])
async def test_refuses_other_shapes(visitor, body):
    me = await join(visitor)
    message = await publish(me, content="Hello")
    assert (await me.patch(f"/api/messages/{message}", json=body)).status_code == 400
