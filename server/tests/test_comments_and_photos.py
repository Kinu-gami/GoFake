import asyncio
import base64
import io
import json
from datetime import UTC, datetime

import pytest
from PIL import Image

from app.database import db
from app.moderation.providers import OpenAIProvider
from app.services.messages import delete_orphans

from .conftest import sign_in, stored_message, stub_server, submission
from .test_profiles import join
from .test_provider import ai, answer  # noqa: F401

LONG_AGO = datetime(2000, 1, 1, tzinfo=UTC)


def picture(size=(40, 30), kind="JPEG", **options) -> str:
    out = io.BytesIO()
    Image.new("RGB", size, "teal").save(out, kind, **options)
    return base64.b64encode(out.getvalue()).decode()


async def comment(client, message_id, expect=201, **changes):
    response = await client.post(f"/api/messages/{message_id}/comments", json=submission(**changes))
    assert response.status_code == expect, response.text
    return response.json()


async def comments(client, message_id, **query):
    return (await client.get(f"/api/messages/{message_id}/comments", params=query)).json()


async def test_comments_stay_under_their_message(visitor):
    parent = (await stored_message())["_id"]
    made = (await comment(visitor(), parent, content="You are not alone.", displayName="Jo"))["data"]["message"]
    feed = (await visitor().get("/api/messages")).json()["data"]
    assert [(m["id"], m["commentCount"]) for m in feed] == [(str(parent), 1)]
    listed = (await comments(visitor(), parent))["data"]
    assert [(c["id"], c["displayName"], c["content"]) for c in listed] == [(made["id"], "Jo", "You are not alone.")]
    assert (await visitor().get(f"/api/messages/{parent}")).json()["data"]["commentCount"] == 1


async def test_comments_read_downwards_in_pages(visitor):
    parent = (await stored_message())["_id"]
    for n in range(23):
        await stored_message(parentId=parent, content=f"{n}")
    first = await comments(visitor(), parent)
    rest = await comments(visitor(), parent, cursor=first["meta"]["nextCursor"])
    assert [int(c["content"]) for c in first["data"] + rest["data"]] == list(range(23))
    assert rest["meta"]["nextCursor"] is None


async def test_where_comments_are_refused(visitor):
    hidden = await stored_message(status="PENDING_REVIEW")
    await comment(visitor(), hidden["_id"], 404)
    parent = await stored_message()
    reply = await stored_message(parentId=parent["_id"])
    await comment(visitor(), reply["_id"], 400)
    await comment(visitor(), parent["_id"], 400, content=" ")


async def test_removing_a_message_hides_its_comments(visitor):
    parent = (await stored_message())["_id"]
    reply_id = (await comment(visitor(), parent, content="Same here"))["data"]["message"]["id"]
    admin = await sign_in(visitor())
    await admin.patch(f"/api/admin/messages/{parent}/status", json={"status": "REMOVED"})
    assert (await visitor().get(f"/api/messages/{parent}/comments")).status_code == 404
    assert (await visitor().get(f"/api/messages/{reply_id}")).status_code == 404


async def test_the_same_short_comment_fits_several_messages(visitor):
    me = visitor()
    one, two = await stored_message(), await stored_message()
    await comment(me, one["_id"], content="❤️")
    await comment(me, two["_id"], content="❤️")
    await comment(me, two["_id"], 400, content="❤️")


async def test_comments_to_someone_in_distress_wait_for_a_person(visitor):
    parent = await stored_message(moderationResult={"supportSuggested": True})
    await comment(visitor(), parent["_id"], 202, content="do it")


async def test_the_ai_sees_what_a_comment_answers(visitor, ai):  # noqa: F811
    parent = await stored_message(content="I can't go on", moderationResult={"supportSuggested": True})
    await comment(visitor(), parent["_id"], 201, content="I'm here. Please stay.")
    sent = json.loads(ai.calls[0].body["messages"][0]["content"][-1]["text"])
    assert (sent["message"], sent["reply_to"]) == ("I'm here. Please stay.", "I can't go on")


# --- Photos -------------------------------------------------------------------


async def test_without_ai_a_photo_waits_for_a_person(visitor):
    response = await visitor().post("/api/messages", json=submission(content="", photo=picture()))
    assert response.status_code == 202
    stored = await db.messages.find_one()
    path = f"messages/{stored['_id']}/photo"
    assert (await visitor().get(f"/api/{path}")).status_code == 404
    assert (await visitor().get(f"/api/admin/{path}")).status_code == 401
    admin = await sign_in(visitor())
    assert (await admin.get(f"/api/admin/{path}")).headers["content-type"] == "image/webp"
    await admin.patch(f"/api/admin/messages/{stored['_id']}/status", json={"status": "APPROVED"})
    assert (await visitor().get("/api/messages")).json()["data"][0]["photo"] == {"width": 40, "height": 30}
    shown = await visitor().get(f"/api/{path}")
    assert shown.status_code == 200
    await admin.patch(f"/api/admin/messages/{stored['_id']}/status", json={"status": "REMOVED"})
    assert (await visitor().get(f"/api/{path}")).status_code == 404


async def test_hidden_details_are_removed_and_size_is_limited(visitor, ai):  # noqa: F811
    exif = Image.Exif()
    exif[0x0110] = "SecretPhone 9"  # camera model
    exif[0x0112] = 6  # lying on its side
    exif.get_ifd(0x8825)[1] = "N"  # place
    photo = picture((3200, 1600), exif=exif)
    assert b"SecretPhone" in base64.b64decode(photo)
    made = (await visitor().post("/api/messages", json=submission(photo=photo))).json()["data"]["message"]
    data = (await visitor().get(f"/api/messages/{made['id']}/photo")).content
    image = Image.open(io.BytesIO(data))
    assert image.size == (800, 1600) and not image.getexif() and b"SecretPhone" not in data
    source = ai.calls[0].body["messages"][0]["content"][0]["source"]
    assert source["media_type"] == "image/webp" and base64.b64decode(source["data"]) == data


async def test_an_unsafe_photo_is_refused(visitor, ai):  # noqa: F811
    ai.handler = answer({"unsafe_gif": "clear"})
    parent = await stored_message()
    await comment(visitor(), parent["_id"], 422, photo=picture())


@pytest.mark.parametrize(
    "photo",
    ["not base64!", base64.b64encode(b"<svg onload=alert(1)>").decode(), picture(kind="GIF"), picture()[:200]],
)
async def test_files_that_are_not_photos(visitor, photo):
    response = await visitor().post("/api/messages", json=submission(photo=photo))
    assert response.json()["error"]["code"] == "INVALID_PHOTO"
    assert await db.photos.count_documents({}) == 0


async def test_a_small_file_claiming_to_be_huge(visitor):
    out = io.BytesIO()
    Image.new("1", (6_000, 6_000)).save(out, "PNG")
    photo = base64.b64encode(out.getvalue()).decode()
    assert (await visitor().post("/api/messages", json=submission(photo=photo))).status_code == 400


async def test_one_picture_and_no_copies(visitor, ai):  # noqa: F811
    both = submission(photo=picture(), gif={"provider": "giphy", "id": "cat123"})
    assert (await visitor().post("/api/messages", json=both)).json()["error"]["code"] == "ONE_PICTURE"
    me, body = visitor(), submission(photo=picture())
    await asyncio.gather(*(me.post("/api/messages", json=body) for _ in range(3)))
    assert await db.messages.count_documents({}) == await db.photos.count_documents({}) == 1


async def test_openai_photos_that_are_at_all_suggestive_wait(visitor):
    async def scores(_url, _body):
        return 200, {"results": [{"category_scores": {"sexual": 0.3}}]}

    async with stub_server(scores) as stub:
        found = await OpenAIProvider("stub", stub.url, 5).classify("", "", None, b"photo")
        assert "unsafe_gif" in [f.category for f in found]
        assert stub.calls[0].body["input"][-1]["image_url"]["url"].startswith("data:image/webp;base64,")


async def test_cleaning_up_after_expired_messages(visitor):
    kept = await stored_message(createdAt=LONG_AGO)
    gone = (await stored_message(createdAt=LONG_AGO))["_id"]
    for parent in (kept["_id"], gone):
        reply = await stored_message(createdAt=LONG_AGO, parentId=parent)
        await db.photos.insert_one({"_id": reply["_id"], "data": b"x", "createdAt": LONG_AGO})
    await db.messages.delete_one({"_id": gone})
    assert await delete_orphans() == 2
    assert await db.messages.count_documents({}) == 2 and await db.photos.count_documents({}) == 1


async def test_liking_a_comment_and_telling_its_writer(visitor):
    writer, fan = await join(visitor), visitor()
    parent = str((await stored_message(content="Say something"))["_id"])
    made = (await comment(writer, parent, content="Something"))["data"]["message"]["id"]
    for client in (fan, visitor(), writer):  # one's own like is no news
        assert (await client.post(f"/api/messages/{made}/reactions", json={"type": "like"})).status_code == 200
    mine, theirs = [(await comments(c, parent))["data"][0] for c in (fan, visitor())]
    assert (mine["myReaction"], mine["reactionCounts"]["like"]) == ("like", 3)
    assert (theirs["myReaction"], theirs["reactionCounts"]["like"]) == (None, 3)

    [notice] = (await writer.get("/api/me/notices")).json()["data"]
    assert (notice["kind"], notice["onComment"], notice["count"]) == ("reaction", True, 3)
    assert (notice["messageId"], notice["text"]) == (parent, "Something")  # leads to where the comment is

    await fan.delete(f"/api/messages/{made}/reactions")
    assert (await comments(fan, parent))["data"][0]["reactionCounts"]["like"] == 2
