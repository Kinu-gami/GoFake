"""What others did: a new follower, a comment, reactions, guesses, a crown.

Reactions are anonymous, so those and guesses are gathered into one notice without names.
"""

import contextlib

from bson import ObjectId
from pymongo.errors import DuplicateKeyError

from ..clock import days_from_now, iso, now
from ..constants import ProfileStatus, Status
from ..database import db
from .feed import to_author

_KEPT_DAYS = 60
_SHOWN = 60


async def notify(to: ObjectId, kind: str, about, *, again: bool = False, **fields) -> None:
    """One notice for each thing, however often it happens. With `again`, it becomes new each time."""
    fresh = {"at": now(), "expiresAt": days_from_now(_KEPT_DAYS)}
    fixed = {"to": to, "kind": kind, **{key: value for key, value in fields.items() if value is not None}}
    update = {"$set": fresh, "$setOnInsert": fixed} if again else {"$setOnInsert": {**fixed, **fresh}}
    with contextlib.suppress(DuplicateKeyError):  # the same thing twice at the same instant
        await db.notices.update_one({"key": f"{to}:{kind}:{about}"}, update, upsert=True)


async def notify_comment(comment: dict) -> None:
    """Called whenever a message becomes public. Only comments on somebody else's message count."""
    if not comment.get("parentId"):
        return
    parent = await db.messages.find_one({"_id": comment["parentId"]}, ["profileId"])
    author, writer = (parent or {}).get("profileId"), comment.get("profileId")
    if author and author != writer:
        about = {"messageId": comment["parentId"], "commentId": comment["_id"], "fromId": writer}
        await notify(author, "comment", comment["_id"], **about)


async def count_new(me: dict) -> int:
    match: dict = {"to": me["_id"]}
    if seen := me.get("noticesSeenAt"):
        match["at"] = {"$gt": seen}
    return await db.notices.count_documents(match, limit=99)


async def list_notices(me: dict) -> list[dict]:
    """Newest first, without anything whose message or person is gone."""
    rows = await db.notices.find({"to": me["_id"]}).sort("at", -1).limit(_SHOWN).to_list()
    people_ids = [r["fromId"] for r in rows if r.get("fromId")]
    active = {"_id": {"$in": people_ids}, "status": ProfileStatus.ACTIVE}
    people = {p["_id"]: to_author(p) async for p in db.profiles.find(active)}
    message_ids = [r[field] for r in rows for field in ("messageId", "commentId") if r.get(field)]
    published = {"_id": {"$in": message_ids}, "status": Status.APPROVED}
    messages = {m["_id"]: m async for m in db.messages.find(published)}

    result = []
    for row in rows:
        about = [row[field] for field in ("messageId", "commentId") if row.get(field)]
        if (row.get("fromId") and row["fromId"] not in people) or any(i not in messages for i in about):
            continue
        message = messages[about[0]] if about else None
        said = messages[about[-1]] if about else None
        count = None
        if row["kind"] == "reaction":
            count = sum(max(0, n) for n in said["reactionCounts"].values())
        elif row["kind"] == "guess":
            count = sum(message["game"]["counts"])
        if count == 0:  # every reaction was taken back
            continue
        result.append(
            {
                "id": str(row["_id"]),
                "kind": row["kind"],
                "from": people.get(row.get("fromId")),
                "name": said["displayName"] if row["kind"] == "comment" else None,
                "messageId": str(message["_id"]) if message else None,
                "onComment": row["kind"] == "reaction" and bool(row.get("commentId")),
                "text": " ".join(said["content"].split())[:140] if said else "",
                "count": count,
                "chatId": str(row["chatId"]) if row.get("chatId") else None,
                "at": iso(row["at"]),
                "isNew": not me.get("noticesSeenAt") or row["at"] > me["noticesSeenAt"],
            }
        )
    return result


async def mark_seen(me: dict) -> None:
    await db.profiles.update_one({"_id": me["_id"]}, {"$max": {"noticesSeenAt": now()}})
