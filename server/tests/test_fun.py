"""Profile photos, the question of the day, notifications, two truths and a lie, surprise chats and the crown."""

import asyncio
import base64
import io
from datetime import timedelta

import pytest
from bson import ObjectId
from PIL import Image

from app.clock import last_week, now, week_of
from app.database import db
from app.jobs import JOBS
from app.questions import QUESTIONS, question_for
from app.services.messages import delete_orphans

from .conftest import post, sign_in, submission
from .test_comments_and_photos import comment, picture
from .test_profiles import data, fake, join
from .test_provider import ai, answer, server_error  # noqa: F401

CLAIMS = ["I have met a ghost.", "I own nine spoons.", "I was born on a boat."]


async def change(client, expect=200, **changes):
    body = {key: value for key, value in fake(**changes).items() if key not in ("adult", "password")}
    response = await client.patch("/api/me", json=body)
    assert response.status_code == expect, response.text
    return response.json()


async def act(client, path, expect=200, method="POST", **body):
    response = await client.request(method, f"/api{path}", json=body or None)
    assert response.status_code == expect, response.text
    return response.json().get("data") if response.content else None


async def notices(client) -> list[tuple]:
    return [(n["kind"], (n["from"] or {}).get("username"), n["count"]) for n in await data(client, "/me/notices")]


# --- Profile photos -----------------------------------------------------------


async def test_a_photo_is_optional_and_can_be_changed_and_removed(visitor, ai):  # noqa: F811
    me = await join(visitor, photo=picture((900, 300)))
    first = (await data(me, "/me"))["profile"]["photo"]
    response = await visitor().get(f"/api/faces/{first}")
    assert response.headers["content-type"] == "image/webp"
    assert Image.open(io.BytesIO(response.content)).size == (400, 400)

    await post(me, 201)
    assert (await data(visitor(), "/messages"))[0]["author"]["photo"] == first

    await change(me, description="Only the words are new.")
    assert (await data(me, "/me"))["profile"]["photo"] == first

    second = (await change(me, photo=picture()))["data"]["photo"]
    assert second != first
    assert (await visitor().get(f"/api/faces/{first}")).status_code == 404
    assert (await data(visitor(), "/messages"))[0]["author"]["photo"] == second

    assert (await change(me, photo=None))["data"]["photo"] is None
    assert await db.faces.count_documents({}) == 0

    assert (await data(await join(visitor, "NoPhoto"), "/me"))["profile"]["photo"] is None


async def test_a_photo_the_checks_refuse_changes_nothing(visitor, ai):  # noqa: F811
    me = await join(visitor)

    async def refuse_pictures(url, body):
        pictures = any(part["type"] == "image" for part in body["messages"][0]["content"])
        return await answer({"unsafe_gif": "clear"} if pictures else {})(url, body)

    ai.handler = refuse_pictures
    error = (await change(me, 422, photo=picture()))["error"]
    assert "photo" in error["message"]
    ai.handler = server_error
    await change(me, 503, photo=picture())
    ai.handler = answer()
    await change(me, 400, photo=base64.b64encode(b"not a picture").decode())
    assert (await data(me, "/me"))["profile"]["photo"] is None
    assert await db.faces.count_documents({}) == 0


async def test_without_an_ai_there_are_no_profile_photos(visitor):
    assert (await data(visitor(), "/config"))["facePhotos"] is False
    await change(await join(visitor), 422, photo=picture())


async def test_a_taken_name_leaves_no_photo_behind(visitor, ai):  # noqa: F811
    await join(visitor, "Taken")
    await change(await join(visitor, "Other"), 409, username="Taken", photo=picture())
    assert await db.faces.count_documents({}) == 0


async def test_a_photo_goes_with_a_ban_and_with_the_fake(visitor, ai):  # noqa: F811
    bad, gone = await join(visitor, "Bad", photo=picture()), await join(visitor, "Gone", photo=picture())
    await act(visitor(), "/people/Bad/report", 201, reason="impersonation")
    admin = await sign_in(visitor())
    report = (await admin.get("/api/admin/fakes/reports")).json()["data"][0]
    assert report["fake"]["photo"]
    await admin.patch(f"/api/admin/fakes/reports/{report['id']}", json={"ban": True})
    assert await db.faces.count_documents({}) == 1
    assert (await data(bad, "/me"))["profile"] is None
    await gone.delete("/api/me")
    assert await db.faces.count_documents({}) == 0


# --- The question of the day --------------------------------------------------


async def test_everyone_answers_the_same_question(visitor):
    today = await data(visitor(), "/question")
    assert (today["answers"], today["isToday"]) == (0, True)
    made = (await post(await join(visitor), 201, question=today["day"])).json()["data"]["message"]
    assert made["question"] == {"day": today["day"], "text": today["text"]}
    await post(visitor(), 201, content="Nothing to do with it.")

    assert (await data(visitor(), "/question"))["answers"] == 1
    assert [m["id"] for m in await data(visitor(), f"/messages?question={today['day']}")] == [made["id"]]
    assert len(await data(visitor(), "/messages")) == 2


async def test_only_todays_and_yesterdays_questions_are_open(visitor):
    today = now().date()
    me = visitor()
    await post(me, 201, content="Written at midnight.", question=str(today - timedelta(days=1)))
    for day in (today - timedelta(days=2), today + timedelta(days=1), "soon"):
        await post(me, 400, question=str(day))
    assert (await visitor().get(f"/api/question/{today + timedelta(days=1)}")).status_code == 404
    assert (await data(visitor(), f"/question/{today - timedelta(days=1)}"))["answers"] == 1


async def test_a_comment_is_not_an_answer(visitor):
    made = (await post(visitor(), 201)).json()["data"]["message"]
    await comment(visitor(), made["id"], 400, question=str(now().date()))


def test_no_question_comes_back_before_all_have_been_asked():
    start = now().date()
    asked = [question_for(start + timedelta(days=i))["text"] for i in range(len(QUESTIONS))]
    assert len(set(asked)) == len(QUESTIONS)


# --- Two truths and a lie -----------------------------------------------------


async def tell(client, expect=201, **changes):
    response = await post(client, expect, **{"content": "", "claims": CLAIMS, "lie": 1, **changes})
    return response.json().get("data", {}).get("message")


async def test_nobody_sees_the_lie_before_guessing(visitor):
    author, guesser = await join(visitor, "Teller"), await join(visitor, "Guesser")
    made = await tell(author)
    assert made["game"] == {"claims": CLAIMS, "guesses": 0, "myGuess": None, "lie": 1, "counts": [0, 0, 0]}

    for client, path in ((visitor(), "/messages"), (guesser, "/messages"), (guesser, "/people/Teller/messages")):
        game = (await data(client, path))[0]["game"]
        assert game["claims"] == CLAIMS
        assert game["lie"] is game["counts"] is None
    alone = await data(guesser, f"/messages/{made['id']}")
    assert alone["game"]["lie"] is None

    result = await act(guesser, f"/messages/{made['id']}/guess", claim=0)
    assert result == {"claims": CLAIMS, "guesses": 1, "myGuess": 0, "lie": 1, "counts": [1, 0, 0]}
    assert (await data(guesser, f"/messages/{made['id']}"))["game"] == result
    again = await act(guesser, f"/messages/{made['id']}/guess", claim=1)  # the first guess counts
    assert (again["myGuess"], again["counts"]) == (0, [1, 0, 0])
    assert (await data(author, f"/messages/{made['id']}"))["game"]["counts"] == [1, 0, 0]
    assert (await data(visitor(), f"/messages/{made['id']}"))["game"]["lie"] is None


async def test_who_can_tell_and_who_can_guess(visitor):
    author = await join(visitor, "Teller")
    await tell(visitor(), 401)
    made = await tell(author)
    await act(author, f"/messages/{made['id']}/guess", 400, claim=0)
    await act(visitor(), f"/messages/{made['id']}/guess", 401, claim=0)
    await act(await join(visitor, "Guesser"), f"/messages/{made['id']}/guess", 400, claim=3)
    plain = (await post(author, 201)).json()["data"]["message"]
    await act(await join(visitor, "Other"), f"/messages/{plain['id']}/guess", 404, claim=0)


@pytest.mark.parametrize(
    "changes",
    [
        {"claims": CLAIMS[:2]},
        {"claims": [*CLAIMS[:2], "  "]},
        {"claims": [*CLAIMS[:2], "x" * 121]},
        {"lie": None},
        {"lie": 3},
        {"content": "And something else."},
    ],
)
async def test_claims_that_are_not_a_game(visitor, changes):
    await tell(await join(visitor), 400, **changes)


async def test_claims_are_checked_like_any_message(visitor):
    await tell(await join(visitor), 422, claims=[*CLAIMS[:2], "Call me on +1 415 555 0134"])
    stored = await db.messages.find_one({})
    assert stored["game"] is None
    assert "0134" not in str(stored)


async def test_a_line_break_cannot_add_a_claim(visitor):
    made = await tell(await join(visitor), claims=["I have met\na ghost.", *CLAIMS[1:]])
    assert made["game"]["claims"] == CLAIMS


async def test_two_guesses_at_once_count_once(visitor):
    made = await tell(await join(visitor, "Teller"))
    guesser = await join(visitor, "Guesser")
    await asyncio.gather(*(act(guesser, f"/messages/{made['id']}/guess", claim=2) for _ in range(5)))
    assert (await db.messages.find_one({}))["game"]["counts"] == [0, 0, 1]


async def test_guesses_go_with_their_message(visitor):
    old = now() - timedelta(days=1)
    await db.guesses.insert_one({"messageId": ObjectId(), "profileId": ObjectId(), "claim": 0, "createdAt": old})
    assert await delete_orphans() == 1


# --- Notifications ------------------------------------------------------------


async def test_hears_about_followers_comments_reactions_and_guesses(visitor):
    me, them, guest = await join(visitor, "Myself"), await join(visitor, "Them"), visitor()
    assert (await data(me, "/me"))["news"] == 0
    made = await tell(me)
    await act(them, "/people/Myself/follow")
    await comment(them, made["id"], content="I don't believe the spoons.")
    await comment(guest, made["id"], content="Me neither, honestly.", displayName="Passer-by")
    await act(them, f"/messages/{made['id']}/reactions", type="funny")
    await act(guest, f"/messages/{made['id']}/reactions", type="love")
    await act(them, f"/messages/{made['id']}/guess", claim=0)

    found = await notices(me)
    assert sorted(found, key=str) == sorted(
        [
            ("guess", None, 1),
            ("reaction", None, 2),
            ("comment", None, None),
            ("comment", "Them", None),
            ("follow", "Them", None),
        ],
        key=str,
    )
    assert (await data(me, "/me"))["news"] == 5
    full = {n["kind"] + str(n["name"]): n for n in await data(me, "/me/notices")}
    assert full["commentPasser-by"]["text"] == "Me neither, honestly."
    assert full["commentPasser-by"]["messageId"] == made["id"]
    assert full["followNone"]["isNew"]

    await act(me, "/me/notices/seen", 204)
    assert (await data(me, "/me"))["news"] == 0
    assert not any(n["isNew"] for n in await data(me, "/me/notices"))

    await act(visitor(), f"/messages/{made['id']}/reactions", type="like")  # the same notice is new again
    assert (await data(me, "/me"))["news"] == 1
    assert ("reaction", None, 3) in await notices(me)


async def test_what_is_not_news(visitor):
    me, them = await join(visitor, "Myself"), await join(visitor, "Them")
    made = (await post(me, 201)).json()["data"]["message"]
    await comment(me, made["id"], content="Talking to myself here.")
    await act(me, f"/messages/{made['id']}/reactions", type="love")
    assert await notices(me) == []

    for _ in range(3):  # following again and again is one notice
        await act(them, "/people/Myself/follow")
        await act(them, "/people/Myself/follow", method="DELETE")
    assert await notices(me) == [("follow", "Them", None)]
    await act(me, "/people/Them/block")
    assert await notices(me) == []
    assert (await data(me, "/me"))["news"] == 0


async def test_a_comment_is_news_only_once_it_is_published(visitor, ai, configure):  # noqa: F811
    me = await join(visitor, "Myself")
    made = (await post(me, 201)).json()["data"]["message"]
    ai.handler = server_error
    await comment(visitor(), made["id"], 202, content="Waiting for the checks.")
    assert await notices(me) == []
    waiting = await db.messages.find_one({"status": "PENDING_REVIEW"})
    admin = await sign_in(visitor())
    path = f"/api/admin/messages/{waiting['_id']}/status"
    assert (await admin.patch(path, json={"status": "APPROVED"})).status_code == 200
    assert await notices(me) == [("comment", None, None)]
    await admin.patch(path, json={"status": "REMOVED"})
    assert await notices(me) == []


# --- Surprise chats -----------------------------------------------------------


async def test_two_who_wait_are_matched(visitor):
    one, two = await join(visitor, "One"), await join(visitor, "Two")
    assert (await act(one, "/chats/surprise"))["chatId"] is None
    assert (await act(one, "/chats/surprise"))["chatId"] is None  # never with oneself
    chat = (await act(two, "/chats/surprise"))["chatId"]
    assert (await act(one, "/chats/surprise"))["chatId"] == chat
    assert (await data(one, "/me"))["unread"] == 1

    for client, name in ((one, "Two"), (two, "One")):
        found = await data(client, f"/chats/{chat}")
        assert (found["chat"]["with"]["username"], found["chat"]["state"]) == (name, "OPEN")
        assert found["messages"] == []
    await act(one, f"/chats/{chat}/messages", 201, **submission_text("Hello, stranger."))
    assert (await data(two, f"/chats/{chat}"))["messages"][0]["text"] == "Hello, stranger."

    # They know each other now, so the next surprise is somebody else.
    assert (await act(one, "/chats/surprise"))["chatId"] is None
    assert (await act(two, "/chats/surprise"))["chatId"] is None


async def test_whoever_came_first_can_also_be_the_one_who_picks(visitor):
    one, two = await join(visitor, "One"), await join(visitor, "Two")
    assert (await act(two, "/chats/surprise"))["chatId"] is None
    assert (await act(one, "/chats/surprise"))["chatId"] is None
    assert (await act(two, "/chats/surprise"))["chatId"]  # seconds later, when the page asks again


async def test_whoever_waits_in_line_meets_the_next_one_hours_later(visitor):
    one = await join(visitor, "Early")
    assert (await act(one, "/chats/surprise"))["chatId"] is None
    line = await act(one, "/chats/surprise", method="GET")
    assert line["inLine"] and line["waiting"] == 0
    # The dialog was closed long ago, and Early isn't asking any more.
    await db.waiting.update_one({}, {"$set": {"at": now() - timedelta(hours=20)}})
    late = await join(visitor, "Late")  # a higher id, which would not pick a person still watching
    assert (await act(late, "/chats/surprise", method="GET"))["waiting"] == 1
    chat = (await act(late, "/chats/surprise"))["chatId"]
    assert chat
    assert (await act(one, "/chats/surprise", method="GET"))["inLine"] is None
    news = await data(one, "/me/notices")
    assert [(n["kind"], n["from"]["username"], n["chatId"]) for n in news] == [("surprise", "Late", chat)]
    assert (await data(one, "/chats"))[0]["via"] == "surprise"


async def test_counts_who_is_around(visitor):
    me, here = await join(visitor, "Myself"), await join(visitor, "Here")
    gone = await join(visitor, "Gone")
    await db.profiles.update_one({"username": "Gone"}, {"$set": {"seenAt": now() - timedelta(hours=1)}})
    await act(gone, "/chats/surprise")
    assert await act(me, "/chats/surprise", method="GET") == {"around": 1, "waiting": 1, "inLine": None}
    await act(here, "/people/Myself/block")
    assert (await act(me, "/chats/surprise", method="GET"))["waiting"] == 1
    assert (await act(here, "/chats/surprise", method="GET"))["waiting"] == 1
    await act(me, "/chats/surprise", 204, method="DELETE")
    await act(visitor(), "/chats/surprise", 401, method="GET")


async def test_an_invite_opens_a_chat_with_a_friend(visitor):
    host, friend = await join(visitor, "Host"), await join(visitor, "Friend")
    invite = await act(host, "/me/invite", 201)
    token = invite["token"]
    assert len(token) >= 20 and token not in str(await db.invites.find_one({}))
    assert (await data(visitor(), f"/invites/{token}"))["from"]["username"] == "Host"
    assert (await data(host, f"/invites/{token}"))["isMine"] is True
    assert (await host.post(f"/api/invites/{token}")).status_code == 400
    assert (await visitor().post(f"/api/invites/{token}")).status_code == 401

    chat = (await act(friend, f"/invites/{token}"))["chatId"]
    assert (await act(friend, f"/invites/{token}"))["chatId"] == chat  # twice is the same chat
    for client, name in ((host, "Friend"), (friend, "Host")):
        found = (await data(client, f"/chats/{chat}"))["chat"]
        assert (found["with"]["username"], found["state"], found["via"]) == (name, "OPEN", "invite")
    news = await data(host, "/me/notices")
    assert [(n["kind"], n["from"]["username"], n["chatId"]) for n in news] == [("invite", "Friend", chat)]

    # Others can use the link too, until it runs out.
    third = await join(visitor, "Third")
    assert (await act(third, f"/invites/{token}"))["chatId"] != chat
    await db.invites.update_one({}, {"$set": {"expiresAt": now() - timedelta(seconds=1)}})
    assert (await visitor().get(f"/api/invites/{token}")).status_code == 404
    assert (await visitor().get("/api/invites/not-a-token")).status_code in (400, 404)


async def test_an_invite_does_not_cross_a_block_or_outlive_its_fake(visitor):
    host, friend = await join(visitor, "Host"), await join(visitor, "Friend")
    token = (await act(host, "/me/invite", 201))["token"]
    await act(host, "/people/Friend/block")
    assert (await friend.get(f"/api/invites/{token}")).status_code == 404
    assert (await friend.post(f"/api/invites/{token}")).status_code == 404
    await host.delete("/api/me")
    assert await db.invites.count_documents({}) == 0


def submission_text(text: str) -> dict:
    return {"text": text, "submissionId": submission()["submissionId"]}


async def test_who_is_not_matched(visitor):
    names = ("BlockedByMe", "BlockedMe", "Left", "Expired", "Paused", "Awake")
    others = {name: await join(visitor, name) for name in names}
    me = await join(visitor, "Myself")  # last, as people only pick those who joined before them
    await act(me, "/people/BlockedByMe/block")
    await act(others["BlockedMe"], "/people/Myself/block")
    for name in others:  # as if each were the only one there
        await db.waiting.delete_many({})
        assert (await act(others[name], "/chats/surprise"))["chatId"] is None
        if name == "Left":
            await act(others[name], "/chats/surprise", 204, method="DELETE")
        elif name == "Expired":
            await db.waiting.update_one({}, {"$set": {"expiresAt": now() - timedelta(minutes=1)}})
        elif name == "Paused":
            await db.profiles.update_one({"username": name}, {"$set": {"status": "HIDDEN"}})
        assert ((await act(me, "/chats/surprise"))["chatId"] is not None) == (name == "Awake"), name


async def test_everyone_waiting_at_once_gets_one_partner(visitor):
    people = [await join(visitor, f"Waiter_{letter}") for letter in "abcdef"]
    found: dict = {}
    for _ in range(6):
        left = [p for p in people if p.id not in found]
        answers = await asyncio.gather(*(act(p, "/chats/surprise") for p in left))
        found |= {p.id: a["chatId"] for p, a in zip(left, answers, strict=True) if a["chatId"]}
    assert len(found) == 6
    assert len(set(found.values())) == 3
    assert await db.chats.count_documents({}) == 3


# --- Fake of the week ---------------------------------------------------------


async def test_one_vote_each_that_can_be_moved(visitor):
    one, two = await join(visitor, "One"), await join(visitor, "Two")
    three = await join(visitor, "Three")
    await act(three, "/people/One/vote")
    result = await act(three, "/people/Two/vote")
    assert [(p["username"], p["votes"]) for p in result["leaders"]] == [("Two", 1)]
    assert result["myVote"] == two.id
    assert (await data(three, "/people/Two"))["myVote"] is True
    assert (await data(three, "/people/One"))["myVote"] is False
    assert (await data(visitor(), "/people/Two"))["myVote"] is False

    await act(one, "/people/Two/vote")
    await act(two, "/people/One/vote")
    assert [p["username"] for p in (await data(visitor(), "/crown"))["leaders"]] == ["Two", "One"]
    await act(three, "/people/One/vote", method="DELETE")  # not who the vote is for
    assert (await data(three, "/crown"))["myVote"] == two.id
    assert (await act(three, "/people/Two/vote", method="DELETE"))["myVote"] is None

    await act(one, "/people/One/vote", 400)
    await act(visitor(), "/people/One/vote", 401)
    await act(one, "/people/Nobody/vote", 404)


async def votes_last_week(*people) -> None:
    for at, who in enumerate(people):
        vote = {"week": last_week(), "voterId": ObjectId(), "forId": ObjectId(who.id)}
        await db.votes.insert_one({**vote, "at": now() - timedelta(days=7, seconds=-at)})


async def test_last_weeks_winner_wears_the_crown(visitor):
    one, two = await join(visitor, "One"), await join(visitor, "Two")
    await votes_last_week(one, two, two)
    await post(two, 201)
    job = next(job for job in JOBS if job.name == "crown")
    assert await job.run() == 1
    assert await job.run() == 0
    found = await data(visitor(), "/crown")
    assert (found["winner"]["username"], found["winner"]["votes"]) == ("Two", 2)
    assert found["winner"]["crowned"] is True
    assert found["leaders"] == []
    assert await notices(two) == [("crown", None, None)]
    assert (await data(visitor(), "/people/Two"))["crowned"] is True
    assert (await data(visitor(), "/people/One"))["crowned"] is False

    await db.profiles.update_one({"username": "Two"}, {"$set": {"crownWeek": week_of(now() - timedelta(days=14))}})
    assert (await data(visitor(), "/people/Two"))["crowned"] is False  # only for a week


async def test_a_tie_goes_to_whoever_got_there_first_and_a_banned_fake_never_wins(visitor):
    one, two, bad = await join(visitor, "One"), await join(visitor, "Two"), await join(visitor, "Bad")
    await votes_last_week(one, two, bad, bad)
    await db.profiles.update_one({"username": "Bad"}, {"$set": {"status": "BANNED"}})
    answers = await asyncio.gather(*(data(visitor(), "/crown") for _ in range(4)))
    assert {a["winner"]["username"] for a in answers} == {"One"}
    await one.delete("/api/me")
    assert (await data(visitor(), "/crown"))["winner"] is None


async def test_nobody_wins_a_week_without_votes(visitor):
    assert (await data(visitor(), "/crown"))["winner"] is None


async def test_deleting_a_fake_leaves_nothing_of_it(visitor):
    me, them = await join(visitor, "Myself"), await join(visitor, "Them")
    made = await tell(them)
    await act(me, f"/messages/{made['id']}/guess", claim=0)
    await act(me, "/people/Them/vote")
    await act(me, "/people/Them/follow")
    await act(them, "/people/Myself/vote")
    await act(them, "/people/Myself/follow")
    await act(me, "/chats/surprise")
    await me.delete("/api/me")
    who = ObjectId(me.id)
    for name in await db.raw.list_collection_names():
        async for row in db.raw[name].find({}):
            assert who not in row.values(), name
