import asyncio
import uuid

import pytest

from app.database import db

from .conftest import sign_in
from .test_profiles import data, join


async def hi(client, to: str, text: str = "Ahoy!", submission_id: str | None = None):
    body = {"to": to, "text": text, "submissionId": submission_id or str(uuid.uuid4())}
    return await client.post("/api/chats", json=body)


async def say(client, chat: str, text: str, submission_id: str | None = None):
    body = {"text": text, "submissionId": submission_id or str(uuid.uuid4())}
    return await client.post(f"/api/chats/{chat}/messages", json=body)


async def open_chat(visitor):
    me, them = await join(visitor), await join(visitor, "SirSpoon")
    chat = (await hi(me, "SirSpoon")).json()["data"]["id"]
    assert (await them.post(f"/api/chats/{chat}/accept")).status_code == 200
    return me, them, chat


async def texts(client, chat: str) -> list[str]:
    return [m["text"] for m in (await data(client, f"/chats/{chat}"))["messages"]]


async def test_a_chat_starts_once_the_other_person_accepts(visitor):
    me, them = await join(visitor), await join(visitor, "SirSpoon")
    chat = (await hi(me, "SirSpoon")).json()["data"]["id"]
    assert (await say(me, chat, "Hello??")).status_code == 409
    assert (await hi(me, "SirSpoon", "Hello??")).status_code == 409
    assert (await data(me, "/chats"))[0]["state"] == "WAITING"
    asked = (await data(them, "/chats"))[0]
    assert (asked["state"], asked["unread"], asked["with"]["username"]) == ("ASKED_ME", True, "CaptainNoodle")
    assert (await data(them, "/me"))["unread"] == 1
    assert (await say(them, chat, "Hi")).status_code == 409

    assert (await me.post(f"/api/chats/{chat}/accept")).json()["data"]["state"] == "WAITING"
    assert (await them.post(f"/api/chats/{chat}/accept")).json()["data"]["state"] == "OPEN"
    assert (await say(them, chat, "Hi yourself 🥄")).status_code == 201
    assert await texts(me, chat) == ["Ahoy!", "Hi yourself 🥄"]
    assert [m["mine"] for m in (await data(me, f"/chats/{chat}"))["messages"]] == [True, False]


async def test_saying_hi_back_accepts(visitor):
    me, them = await join(visitor), await join(visitor, "SirSpoon")
    first = (await hi(me, "SirSpoon")).json()["data"]["id"]
    assert (await hi(them, "CaptainNoodle", "You again!")).json()["data"]["id"] == first
    assert (await data(me, "/chats"))[0]["state"] == "OPEN"


async def test_both_saying_hi_at_once_makes_one_chat(visitor):
    me, them = await join(visitor), await join(visitor, "SirSpoon")
    both = await asyncio.gather(hi(me, "SirSpoon"), hi(them, "CaptainNoodle"))
    assert {r.status_code for r in both} == {201}
    assert await db.chats.count_documents({}) == 1
    assert await db.chat_messages.count_documents({}) == 2


async def test_unread_until_read(visitor):
    me, them, chat = await open_chat(visitor)
    await say(them, chat, "Hi!")
    assert (await data(me, "/me"))["unread"] == 1
    assert (await me.post(f"/api/chats/{chat}/read")).status_code == 204
    assert (await data(me, "/me"))["unread"] == 0


async def test_the_writer_learns_what_was_seen_once_the_chat_is_open(visitor):
    me, them = await join(visitor), await join(visitor, "SirSpoon")
    chat = (await hi(me, "SirSpoon")).json()["data"]["id"]

    async def seen(client) -> list:
        return [m.get("seen") for m in (await data(client, f"/chats/{chat}"))["messages"]]

    await them.post(f"/api/chats/{chat}/read")
    assert await seen(me) == [None]  # reading a request without answering stays private
    await them.post(f"/api/chats/{chat}/accept")
    assert await seen(me) == [True]
    assert (await say(me, chat, "Anyone home?")).json()["data"]["message"]["seen"] is False
    assert await seen(me) == [True, False]
    assert await seen(them) == [None, None]  # only for one's own messages
    await them.post(f"/api/chats/{chat}/read")
    assert await seen(me) == [True, True]
    await say(me, chat, "Knock knock")
    await say(them, chat, "Who's there?")  # answering is reading
    assert await seen(me) == [True, True, True, None]


async def test_a_message_sent_twice_is_stored_once(visitor):
    me, _, chat = await open_chat(visitor)
    key = str(uuid.uuid4())
    one, two = await say(me, chat, "Once", key), await say(me, chat, "Once", key)
    assert one.json()["data"]["message"]["id"] == two.json()["data"]["message"]["id"]
    assert (await texts(me, chat)).count("Once") == 1


async def test_nobody_else_can_read_or_write(visitor):
    _, _, chat = await open_chat(visitor)
    stranger = await join(visitor, "LadyLemon")
    assert (await stranger.get(f"/api/chats/{chat}")).status_code == 404
    assert (await say(stranger, chat, "Boo")).status_code == 404
    assert (await stranger.post(f"/api/chats/{chat}/accept")).status_code == 404
    assert (await stranger.delete(f"/api/chats/{chat}")).status_code == 404
    assert (await visitor().get("/api/chats")).status_code == 401
    assert (await visitor().get(f"/api/chats/{chat}")).status_code == 401


async def test_turning_someone_down_is_quiet_and_final(visitor):
    me, them = await join(visitor), await join(visitor, "SirSpoon")
    chat = (await hi(me, "SirSpoon")).json()["data"]["id"]
    assert (await them.delete(f"/api/chats/{chat}")).status_code == 204
    assert await data(them, "/chats") == []
    assert (await data(me, "/chats"))[0]["state"] == "WAITING"
    assert (await hi(me, "SirSpoon", "Please?")).status_code == 409
    # Deleting their own side does not let them ask again either.
    await me.delete(f"/api/chats/{chat}")
    assert (await hi(me, "SirSpoon", "Please?")).status_code == 409
    assert await data(them, "/chats") == []


async def test_deleting_hides_it_for_one_and_removes_it_for_both(visitor):
    me, them, chat = await open_chat(visitor)
    await me.delete(f"/api/chats/{chat}")
    assert await data(me, "/chats") == []
    assert await texts(them, chat) == ["Ahoy!"]
    await say(them, chat, "Where did you go?")
    assert await texts(me, chat) == ["Where did you go?"]
    await me.delete(f"/api/chats/{chat}")
    await them.delete(f"/api/chats/{chat}")
    assert await db.chats.count_documents({}) == 0
    assert await db.chat_messages.count_documents({}) == 0


async def test_blocking_ends_the_chat(visitor):
    me, them, chat = await open_chat(visitor)
    await me.post("/api/people/SirSpoon/block")
    assert await data(me, "/chats") == []
    assert (await say(them, chat, "Hello?")).status_code == 403
    assert (await hi(them, "CaptainNoodle")).status_code == 404
    assert (await hi(me, "SirSpoon")).status_code == 409


@pytest.mark.parametrize(
    "text",
    [
        "Can you send me some money?",
        "pay 500 rs to unlock",
        "what is your upi id",
        "send nudes",
        "share your real photo",
        "give me your number",
        "Look at https://bit.ly/abc",
        "Call me on +1 415 555 0132",
        "I will kill you tonight",
        "Your account is suspended, verify your password at http://paypa1.example",
    ],
)
async def test_refuses_what_does_not_belong_in_a_chat(visitor, text):
    me, _, chat = await open_chat(visitor)
    response = await say(me, chat, text)
    assert response.status_code == 422, response.text
    assert await texts(me, chat) == ["Ahoy!"]


@pytest.mark.parametrize(
    "text",
    [
        "I am the king of Norway, obviously.",
        "My dragon ate your homework lol",
        "send me your best joke",
        "what the hell are you wearing",
        "show me your moves",
        "I paid for lunch with a spoon",
        "ok 👍",
        "तुम सच में नकली हो?",
    ],
)
async def test_lets_people_play(visitor, text):
    me, _, chat = await open_chat(visitor)
    assert (await say(me, chat, text)).status_code == 201


async def test_shows_helplines_to_someone_who_is_struggling(visitor):
    me, _, chat = await open_chat(visitor)
    response = await say(me, chat, "i want to kill myself")
    body = response.json()
    assert (body.get("data") or body["error"])["support"] is True


async def test_a_report_can_include_the_chat(visitor):
    me, them, chat = await open_chat(visitor)
    await say(them, chat, "I am a very real prince")
    assert (await me.post("/api/people/SirSpoon/report", json={"reason": "scam", "chatId": chat})).status_code == 201
    admin = await sign_in(visitor())
    excerpt = (await data(admin, "/admin/fakes/reports"))[0]["excerpt"]
    assert [(m["text"], m["byReporter"]) for m in excerpt] == [("Ahoy!", True), ("I am a very real prince", False)]


async def test_a_chat_can_only_be_attached_to_a_report_about_its_other_side(visitor):
    me, _, chat = await open_chat(visitor)
    await join(visitor, "LadyLemon")
    response = await me.post("/api/people/LadyLemon/report", json={"reason": "scam", "chatId": chat})
    assert response.status_code == 404


async def test_pages_backwards(visitor):
    me, them, chat = await open_chat(visitor)
    for n in range(45):
        await say(me if n % 2 else them, chat, f"Line {n}")
    first = (await me.get(f"/api/chats/{chat}")).json()
    assert first["data"]["messages"][-1]["text"] == "Line 44"
    older = (await me.get(f"/api/chats/{chat}?before={first['meta']['nextCursor']}")).json()
    assert older["data"]["messages"][0]["text"] == "Ahoy!"
    assert len(first["data"]["messages"]) + len(older["data"]["messages"]) == 46


async def test_limits_how_many_strangers_one_can_write_to(visitor, configure):
    me = await join(visitor)
    names = [f"Spoon_{chr(97 + n)}" for n in range(21)]
    for name in names:
        await join(visitor, name)
    configure(rate_limit_multiplier=1)
    assert [(await hi(me, name)).status_code for name in names] == [201] * 20 + [429]
