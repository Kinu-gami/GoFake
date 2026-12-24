from datetime import datetime

from bson import ObjectId
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from ..clock import now
from ..constants import REACTION_TYPES, Status
from ..database import db
from ..errors import not_found
from .feed import GONE, to_public
from .notices import notify


async def _require_published(message_id: ObjectId) -> dict:
    message = await db.messages.find_one({"_id": message_id, "status": Status.APPROVED}, ["profileId", "parentId"])
    if not message:
        raise not_found(GONE)
    return message


async def _apply(message_id: ObjectId, changes: dict[str, int]) -> dict:
    """Changes the counters in one atomic update and returns the new totals."""
    if changes:
        message = await db.messages.find_one_and_update(
            {"_id": message_id},
            {"$inc": {f"reactionCounts.{kind}": by for kind, by in changes.items()}},
            return_document=ReturnDocument.AFTER,
        )
    else:
        message = await db.messages.find_one({"_id": message_id})
    if not message:
        raise not_found(GONE)
    return to_public(message)["reactionCounts"]


async def set_reaction(message_id: ObjectId, session_hash: str, kind: str, viewer: dict | None = None) -> dict:
    """Sets this session's single reaction, replacing any earlier one."""
    message = await _require_published(message_id)

    async def upsert():
        current = now()
        return await db.reactions.find_one_and_update(
            {"messageId": message_id, "anonymousSessionHash": session_hash},
            {"$set": {"reactionType": kind, "updatedAt": current}, "$setOnInsert": {"createdAt": current}},
            upsert=True,
            return_document=ReturnDocument.BEFORE,
        )

    try:
        previous = await upsert()
    except DuplicateKeyError:
        previous = await upsert()  # another tab inserted first; this time it is an update
    # The previous document tells us exactly what changed, so double clicks never double count.
    changes = {}
    if not previous:
        changes = {kind: 1}
        author = message.get("profileId")
        if author and (not viewer or viewer["_id"] != author):
            about = {"messageId": message_id}
            if message.get("parentId"):
                about = {"messageId": message["parentId"], "commentId": message_id}
            await notify(author, "reaction", message_id, again=True, **about)
    elif previous["reactionType"] != kind:
        changes = {kind: 1, previous["reactionType"]: -1}
    return {"myReaction": kind, "reactionCounts": await _apply(message_id, changes)}


async def clear_reaction(message_id: ObjectId, session_hash: str | None) -> dict:
    await _require_published(message_id)
    removed = None
    if session_hash:
        removed = await db.reactions.find_one_and_delete(
            {"messageId": message_id, "anonymousSessionHash": session_hash}
        )
    changes = {removed["reactionType"]: -1} if removed else {}
    return {"myReaction": None, "reactionCounts": await _apply(message_id, changes)}


async def reconcile_counts(since: datetime) -> int:
    """Recounts messages whose reactions changed lately.

    Counters are normally exact; this repairs one if a process stopped between writing the
    reaction and updating the total.
    """
    ids = await db.reactions.distinct("messageId", {"updatedAt": {"$gte": since}})
    for message_id in ids:
        totals = dict.fromkeys(REACTION_TYPES, 0)
        rows = await db.reactions.aggregate(
            [{"$match": {"messageId": message_id}}, {"$group": {"_id": "$reactionType", "count": {"$sum": 1}}}]
        )
        async for row in rows:
            totals[row["_id"]] = row["count"]
        await db.messages.update_one({"_id": message_id}, {"$set": {"reactionCounts": totals}})
    return len(ids)


async def delete_orphans() -> int:
    """MongoDB expires messages by itself; this deletes the reactions they leave behind."""
    cursor = await db.reactions.aggregate(
        [
            {"$group": {"_id": "$messageId"}},
            {
                "$lookup": {
                    "from": "messages",
                    "localField": "_id",
                    "foreignField": "_id",
                    "pipeline": [{"$project": {"_id": 1}}],
                    "as": "message",
                }
            },
            {"$match": {"message": {"$size": 0}}},
            {"$limit": 5000},
        ]
    )
    ids = [row["_id"] async for row in cursor]
    if not ids:
        return 0
    return (await db.reactions.delete_many({"messageId": {"$in": ids}})).deleted_count
