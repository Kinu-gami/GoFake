"""Two truths and a lie: three claims, and everyone else guesses which one is made up."""

from bson import ObjectId
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from ..clock import now
from ..database import db
from ..errors import bad_request, not_found
from .feed import find_public, reveal
from .notices import notify


async def guess(message_id: ObjectId, me: dict, claim: int) -> dict:
    message = await find_public(message_id)
    if not message.get("game"):
        raise not_found("There is nothing to guess here.")
    if message.get("profileId") == me["_id"]:
        raise bad_request("THAT_IS_YOU", "You can't guess your own. You know too much.")
    mine = {"messageId": message_id, "profileId": me["_id"], "claim": claim, "createdAt": now()}
    try:
        await db.guesses.insert_one(mine)
    except DuplicateKeyError:  # the first guess counts
        claim = (await db.guesses.find_one({"messageId": message_id, "profileId": me["_id"]}))["claim"]
        return reveal(message, claim)
    saved = await db.messages.find_one_and_update(
        {"_id": message_id}, {"$inc": {f"game.counts.{claim}": 1}}, return_document=ReturnDocument.AFTER
    )
    if message.get("profileId"):
        await notify(message["profileId"], "guess", message_id, again=True, messageId=message_id)
    return reveal(saved or message, claim)
