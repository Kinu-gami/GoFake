"""Private chats between two fakes. The first message is a request: nothing more until it is accepted."""

import random
import secrets
from datetime import datetime, timedelta

from bson import ObjectId
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from ..cache import RateLimit
from ..clock import iso, now
from ..constants import ChatState, ProfileStatus, Status
from ..database import db
from ..errors import AppError, bad_request, forbidden, not_found
from ..moderation.policy import decide
from ..moderation.rules import check_chat, check_text
from ..security import keyed_hash
from ..text import clean_text
from .feed import to_author
from .notices import notify
from .profiles import find_profile, hidden_from, is_blocked

_PAGE = 40
_LISTED = 200
_new_chats = RateLimit("chat:new", 20, 86_400)
_surprises = RateLimit("chat:surprise", 40, 86_400)
_WATCHING = timedelta(seconds=15)  # the open dialog asks again every few seconds
_IN_LINE = timedelta(days=1)  # after that, someone who closed the dialog is no longer waiting
_AROUND = timedelta(minutes=10)  # profiles.seen() writes at most every 5 minutes
_GONE = "This chat is no longer here."


def _clean(text: str) -> str:
    text = clean_text(text)
    if not text:
        raise bad_request("EMPTY_MESSAGE", "Write something first.")
    return text


def _check(text: str) -> bool:
    """Refuses what isn't allowed. Returns whether to show helplines to the writer.

    Only our own rules read private messages. They are never sent to an AI service.
    """
    decision = decide(check_text(text))
    reason = check_chat(text)
    unsure = set(decision.categories) - {"self_harm", "self_harm_intent"}
    if not reason and (decision.status == Status.REJECTED or unsure):
        reason = decision.reason or "That message isn't allowed here. Try putting it another way."
    if reason:
        raise AppError(422, "MESSAGE_REJECTED", reason, extra={"support": decision.support_suggested})
    return decision.support_suggested


def _pair(one: ObjectId, two: ObjectId) -> str:
    return ":".join(sorted((str(one), str(two))))


def _other(chat: dict, me: dict) -> ObjectId:
    return next(m for m in chat["members"] if m != me["_id"])


def _cleared(chat: dict, me: dict) -> datetime | None:
    """When I last deleted this chat. What came before is gone for me."""
    return (chat.get("clearedAt") or {}).get(str(me["_id"]))


def _is_visible(chat: dict, me: dict) -> bool:
    cleared = _cleared(chat, me)
    turned_down = chat["state"] == ChatState.DECLINED and chat["startedBy"] != me["_id"]
    return not turned_down and (cleared is None or chat["lastAt"] > cleared)


def _is_unread(chat: dict, me: dict) -> bool:
    read = (chat.get("readAt") or {}).get(str(me["_id"]))
    return chat["lastBy"] != me["_id"] and (read is None or chat["lastAt"] > read)


def _to_public(chat: dict, me: dict, them: dict) -> dict:
    state = "OPEN"
    if chat["state"] != ChatState.OPEN:  # someone who was turned down sees "waiting", not "no"
        state = "WAITING" if chat["startedBy"] == me["_id"] else "ASKED_ME"
    return {
        "id": str(chat["_id"]),
        "with": to_author(them),
        "state": state,
        "last": {"text": chat["lastText"], "mine": chat["lastBy"] == me["_id"], "at": iso(chat["lastAt"])},
        "unread": _is_unread(chat, me),
        "via": chat.get("via"),
    }


def _message(row: dict, me: dict, chat: dict | None = None) -> dict:
    """`seen` is for the writer only, once the chat is open. It says whether, never when."""
    mine = row["senderId"] == me["_id"]
    message = {"id": str(row["_id"]), "text": row["text"], "mine": mine, "at": iso(row["createdAt"])}
    if mine and chat and chat["state"] == ChatState.OPEN:
        read = (chat.get("readAt") or {}).get(str(_other(chat, me)))
        message["seen"] = read is not None and read >= row["createdAt"]
    return message


async def _people(chats: list[dict], me: dict) -> dict[ObjectId, dict]:
    """The other side of each chat, leaving out anyone gone, hidden, or blocked by me."""
    others = [_other(c, me) for c in chats]
    blocked = set(await db.blocks.distinct("blockedId", {"blockerId": me["_id"], "blockedId": {"$in": others}}))
    ids = [i for i in others if i not in blocked]
    return {p["_id"]: p async for p in db.profiles.find({"_id": {"$in": ids}, "status": ProfileStatus.ACTIVE})}


async def _visible(me: dict) -> list[dict]:
    rows = await db.chats.find({"members": me["_id"]}).sort("lastAt", -1).limit(_LISTED).to_list()
    return [c for c in rows if _is_visible(c, me)]


async def list_chats(me: dict) -> list[dict]:
    chats = await _visible(me)
    people = await _people(chats, me)
    return [_to_public(c, me, people[_other(c, me)]) for c in chats if _other(c, me) in people]


async def count_unread(me: dict) -> int:
    chats = [c for c in await _visible(me) if _is_unread(c, me)]
    people = await _people(chats, me) if chats else {}
    return sum(_other(c, me) in people for c in chats)


async def find_chat_with(me: dict, them: ObjectId) -> str | None:
    chat = await db.chats.find_one({"pair": _pair(me["_id"], them)})
    return str(chat["_id"]) if chat and _is_visible(chat, me) else None


async def _mine(chat_id: ObjectId, me: dict) -> tuple[dict, dict]:
    """A chat I am in, and who it is with."""
    chat = await db.chats.find_one({"_id": chat_id, "members": me["_id"]})
    them = chat and (await _people([chat], me)).get(_other(chat, me))
    if not them or not _is_visible(chat, me):
        raise not_found(_GONE)
    return chat, them


async def get_chat(chat_id: ObjectId, me: dict, before: ObjectId | None = None) -> tuple[dict, list[dict], str | None]:
    """The newest page first, each page in reading order."""
    chat, them = await _mine(chat_id, me)
    match: dict = {"chatId": chat_id}
    if before:
        match["_id"] = {"$lt": before}
    if cleared := _cleared(chat, me):
        match["createdAt"] = {"$gt": cleared}
    rows = await db.chat_messages.find(match).sort("_id", -1).limit(_PAGE + 1).to_list()
    page = rows[:_PAGE]
    older = str(page[-1]["_id"]) if len(rows) > _PAGE else None
    return _to_public(chat, me, them), [_message(r, me, chat) for r in reversed(page)], older


def _submission_key(me: dict, submission_id: str) -> str:
    return keyed_hash("chat-submission", f"{me['_id']}:{submission_id}")


async def _require_allowed(me: dict, them: dict) -> None:
    if await is_blocked(me["_id"], them["_id"]):
        raise AppError(409, "YOU_BLOCKED_THEM", "You blocked them. Unblock them first.")
    if await is_blocked(them["_id"], me["_id"]):
        raise forbidden("You can't write to them.")


async def _write(chat_id: ObjectId, me: dict, text: str, key: str) -> dict:
    row = {"_id": ObjectId(), "chatId": chat_id, "senderId": me["_id"], "text": text, "submissionKey": key}
    row["createdAt"] = now()
    try:
        await db.chat_messages.insert_one(row)
    except DuplicateKeyError:
        return await db.chat_messages.find_one({"submissionKey": key})
    last = {"lastAt": row["createdAt"], "lastText": text[:120], "lastBy": me["_id"]}
    await db.chats.update_one({"_id": chat_id}, {"$set": {**last, f"readAt.{me['_id']}": row["createdAt"]}})
    return row


async def send(chat_id: ObjectId, me: dict, text: str, submission_id: str) -> tuple[dict, bool]:
    chat, them = await _mine(chat_id, me)
    await _require_allowed(me, them)
    text = _clean(text)
    support = _check(text)
    if chat["state"] != ChatState.OPEN:
        mine = chat["startedBy"] == me["_id"]
        message = "They haven't answered yet. You can write more once they accept."
        raise AppError(409, "NOT_ACCEPTED", message if mine else "Accept the chat first.")
    return _message(await _write(chat_id, me, text, _submission_key(me, submission_id)), me, chat), support


async def start(me: dict, username: str, text: str, submission_id: str) -> tuple[str, bool]:
    """Says hi to someone. Returns the chat's id."""
    them = await find_profile(username, me)
    if them["_id"] == me["_id"]:
        raise bad_request("THAT_IS_YOU", "Talking to yourself is fine, just not here.")
    await _require_allowed(me, them)
    text = _clean(text)
    support = _check(text)
    key = _submission_key(me, submission_id)
    # The same hello again, after a lost connection.
    if sent := await db.chat_messages.find_one({"submissionKey": key}):
        return str(sent["chatId"]), support

    pair = _pair(me["_id"], them["_id"])
    chat = await db.chats.find_one({"pair": pair})
    if not chat:
        await _new_chats.consume(str(me["_id"]))
        current = now()
        chat = {
            "_id": ObjectId(),
            "pair": pair,
            "members": [me["_id"], them["_id"]],
            "startedBy": me["_id"],
            "state": ChatState.REQUEST,
            "lastAt": current,
            "lastText": text[:120],
            "lastBy": me["_id"],
            "createdAt": current,
        }
        try:
            await db.chats.insert_one(chat)
            await _write(chat["_id"], me, text, key)
            return str(chat["_id"]), support
        except DuplicateKeyError:  # both said hi at the same instant
            chat = await db.chats.find_one({"pair": pair})
    if chat["state"] != ChatState.OPEN:
        if chat["startedBy"] == me["_id"]:
            raise AppError(409, "NOT_ACCEPTED", "You already said hi. They haven't answered yet.")
        # They asked first, so writing back is accepting.
        await db.chats.update_one({"_id": chat["_id"]}, {"$set": {"state": ChatState.OPEN}})
    await _write(chat["_id"], me, text, key)
    return str(chat["_id"]), support


async def _could_meet(me: dict) -> dict:
    """Who in line I may be matched with: not myself, nobody I already chat with, never across a block."""
    known = await db.chats.distinct("members", {"members": me["_id"]})
    return {"_id": {"$nin": [me["_id"], *known, *await hidden_from(me)]}, "chatId": None, "expiresAt": {"$gt": now()}}


async def surprise(me: dict) -> str | None:
    """Matches me with someone else in line, or puts me in line for a day. Returns the chat's id.

    People who are watching the dialog ask every few seconds, and among them I only pick those with a
    lower id than mine. So two can never pick each other, even if everyone asks at the same instant.
    People who closed the dialog are not asking, so anyone may pick them: the first to come meets them.
    """
    was = await db.waiting.find_one({"_id": me["_id"]})
    if not was:
        await _surprises.consume(str(me["_id"]))
    could = await _could_meet(me)
    idle = {"at": {"$lt": now() - _WATCHING}}
    rows = await db.waiting.find({**could, "$or": [{"_id": {"$lt": me["_id"]}}, idle]}).limit(100).to_list()
    active = set(
        await db.profiles.distinct("_id", {"_id": {"$in": [w["_id"] for w in rows]}, "status": ProfileStatus.ACTIVE})
    )
    watching = [w for w in rows if w["_id"] in active and w["at"] >= now() - _WATCHING]
    random.shuffle(watching)
    away = sorted((w for w in rows if w["_id"] in active and w not in watching), key=lambda w: w["since"])
    ids = [w["_id"] for w in watching + away]
    is_away = {w["_id"] for w in away}
    free = {"chatId": None, "expiresAt": {"$gt": now()}}

    if ids or (was and was["chatId"]):
        # Out of the queue first, so that nobody picks me while I pick someone.
        was = await db.waiting.find_one_and_delete({"_id": me["_id"]})
        if was and was["chatId"]:
            return str(was["chatId"])
    chat_id, current = ObjectId(), now()
    for them in ids:
        matched = {"chatId": chat_id, "expiresAt": current + timedelta(minutes=10)}
        if not await db.waiting.find_one_and_update({"_id": them, **free}, {"$set": matched}):
            continue  # someone else was faster
        await db.chats.insert_one(
            {
                "_id": chat_id,
                "pair": _pair(me["_id"], them),
                "members": [me["_id"], them],
                "startedBy": me["_id"],
                "state": ChatState.OPEN,  # both asked for it
                "lastAt": current,
                "lastText": "",
                "lastBy": None,
                "createdAt": current,
                "via": "surprise",
            }
        )
        if them in is_away:  # someone watching sees it at once
            await notify(them, "surprise", chat_id, fromId=me["_id"], chatId=chat_id)
        return str(chat_id)

    # Leaves a match that arrives at this very moment in place, for the next time I ask.
    line = {"since": current, "chatId": None, "expiresAt": current + _IN_LINE}
    await db.waiting.update_one({"_id": me["_id"]}, {"$set": {"at": current}, "$setOnInsert": line}, upsert=True)
    return None


async def surprise_status(me: dict) -> dict:
    """How many others are here now, how many of them wait in line for me, and whether I do."""
    since = now() - _AROUND
    others = {"_id": {"$ne": me["_id"]}, "status": ProfileStatus.ACTIVE, "seenAt": {"$gt": since}}
    rows = await db.waiting.find(await _could_meet(me), ["_id"]).limit(100).to_list()
    active = {"_id": {"$in": [w["_id"] for w in rows]}, "status": ProfileStatus.ACTIVE}
    mine = await db.waiting.find_one({"_id": me["_id"], "chatId": None, "expiresAt": {"$gt": now()}})
    return {
        "around": await db.profiles.count_documents(others, limit=999),
        "waiting": await db.profiles.count_documents(active),
        "inLine": iso(mine["expiresAt"]) if mine else None,
    }


async def stop_waiting(me: dict) -> None:
    await db.waiting.delete_one({"_id": me["_id"], "chatId": None})


# --- Invites ------------------------------------------------------------------

_INVITE_DAYS = 7
_invites = RateLimit("chat:invite", 20, 86_400)
_NO_INVITE = "This invite has run out. Ask your friend for a new one."


def _invite_key(token: str) -> str:
    return keyed_hash("invite", token)


async def make_invite(me: dict) -> dict:
    """A link that opens a chat with me for whoever has it. Only a scrambled copy is kept."""
    await _invites.consume(str(me["_id"]))
    token, expires = secrets.token_urlsafe(16), now() + timedelta(days=_INVITE_DAYS)
    await db.invites.insert_one({"_id": _invite_key(token), "profileId": me["_id"], "expiresAt": expires})
    return {"token": token, "expiresAt": iso(expires)}


async def _inviter(token: str, viewer: dict | None) -> dict:
    invite = await db.invites.find_one({"_id": _invite_key(token), "expiresAt": {"$gt": now()}})
    them = invite and await db.profiles.find_one({"_id": invite["profileId"], "status": ProfileStatus.ACTIVE})
    if not them or (viewer and viewer["_id"] != them["_id"] and them["_id"] in await hidden_from(viewer)):
        raise not_found(_NO_INVITE)
    return them


async def read_invite(token: str, viewer: dict | None) -> dict:
    them = await _inviter(token, viewer)
    return {"from": to_author(them), "isMine": bool(viewer and viewer["_id"] == them["_id"])}


async def accept_invite(token: str, me: dict) -> str:
    """An open chat with whoever invited me: they asked by sharing the link, and I by following it."""
    them = await _inviter(token, me)
    if them["_id"] == me["_id"]:
        raise bad_request("THAT_IS_YOU", "That's your own invite. Send it to a friend.")
    current = now()
    pair = _pair(me["_id"], them["_id"])
    if found := await db.chats.find_one({"pair": pair}):
        # Already met: open it again for both, without what either of them deleted.
        await db.chats.update_one({"_id": found["_id"]}, {"$set": {"state": ChatState.OPEN, "lastAt": current}})
        return str(found["_id"])
    await _new_chats.consume(str(me["_id"]))
    chat = {
        "_id": ObjectId(),
        "pair": pair,
        "members": [them["_id"], me["_id"]],
        "startedBy": me["_id"],
        "state": ChatState.OPEN,
        "lastAt": current,
        "lastText": "",
        "lastBy": None,
        "createdAt": current,
        "via": "invite",
    }
    try:
        await db.chats.insert_one(chat)
    except DuplicateKeyError:  # the same link, twice at once
        return str((await db.chats.find_one({"pair": pair}))["_id"])
    await notify(them["_id"], "invite", chat["_id"], fromId=me["_id"], chatId=chat["_id"])
    return str(chat["_id"])


async def accept(chat_id: ObjectId, me: dict) -> dict:
    chat, them = await _mine(chat_id, me)
    if chat["state"] == ChatState.REQUEST and chat["startedBy"] != me["_id"]:
        chat = await db.chats.find_one_and_update(
            {"_id": chat_id}, {"$set": {"state": ChatState.OPEN}}, return_document=ReturnDocument.AFTER
        )
    return _to_public(chat, me, them)


async def mark_read(chat_id: ObjectId, me: dict) -> None:
    await db.chats.update_one({"_id": chat_id, "members": me["_id"]}, {"$max": {f"readAt.{me['_id']}": now()}})


async def remove(chat_id: ObjectId, me: dict) -> None:
    """Deletes a chat for me, or turns down a request. Once both have deleted it, it is really gone."""
    chat = await db.chats.find_one({"_id": chat_id, "members": me["_id"]})
    if not chat:
        raise not_found(_GONE)
    changes: dict = {f"clearedAt.{me['_id']}": now()}
    if chat["state"] == ChatState.REQUEST and chat["startedBy"] != me["_id"]:
        changes["state"] = ChatState.DECLINED
    chat = await db.chats.find_one_and_update({"_id": chat_id}, {"$set": changes}, return_document=ReturnDocument.AFTER)
    cleared = chat["clearedAt"]
    if len(cleared) == 2:
        both = min(cleared.values())
        await db.chat_messages.delete_many({"chatId": chat_id, "createdAt": {"$lte": both}})
        # A hello that nobody accepted is remembered, so that it cannot simply be sent again.
        if chat["state"] == ChatState.OPEN:
            await db.chats.delete_one({"_id": chat_id, "lastAt": {"$lte": both}})


async def excerpt(chat_id: ObjectId, me: dict, them: ObjectId) -> list[dict]:
    """The last messages of a chat, copied into a report at the reporter's request."""
    chat, messages, _ = await get_chat(chat_id, me)
    if chat["with"]["id"] != str(them):
        raise not_found(_GONE)
    return [{"text": m["text"], "byReporter": m["mine"], "at": m["at"]} for m in messages[-20:]]
