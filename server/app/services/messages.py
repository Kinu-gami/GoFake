import hashlib
import logging
from datetime import timedelta

from bson import ObjectId
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from ..cache import store
from ..clock import days_from_now, now
from ..config import settings
from ..constants import DEFAULT_DISPLAY_NAME, REACTION_TYPES, Status
from ..database import db
from ..errors import AppError, bad_request, forbidden, not_found
from ..gifs import resolve_gif
from ..logs import log
from ..moderation import Decision, Finding, ModerationUnavailable, moderate
from ..moderation.automatic import WAIT, get_unclear, settle
from ..moderation.pii import mask_personal_information
from ..photos import read_photo
from ..questions import still_open
from ..schemas import CreateMessage
from ..security import keyed_hash
from ..text import clean_name, clean_text, content_fingerprint
from .feed import GONE, find_public, invalidate_feed
from .notices import notify_comment

# Messages have no character limit. This only stops uploads meant to exhaust the server: it is
# about half a million letters, or a long novel.
TEXT_LIMIT = 512 * 1024
_LEASE = timedelta(seconds=90)
_RETRY_MINUTES = [1, 5, 15, 60, 180]


async def log_decision(message_id: ObjectId, decision: str, previous: str, provider: str, **fields) -> None:
    await db.moderation_logs.insert_one(
        {
            "messageId": message_id,
            "decision": decision,
            "previousStatus": previous,
            "provider": provider,  # anthropic | openai | rules | reports | admin
            # True when an administrator approved something the automatic checks had stopped.
            "falsePositive": False,
            **{key: value for key, value in fields.items() if value is not None},
            "createdAt": now(),
            "expiresAt": days_from_now(settings.retention_log_days),
        }
    )


async def _duplicate_findings(message: dict) -> list[Finding]:
    """Copies of one text posted by anyone in the last day. Short everyday lines may repeat."""
    if not message.get("contentFingerprint") or len(message["content"]) < 30:
        return []
    copies = await db.messages.count_documents(
        {
            "contentFingerprint": message["contentFingerprint"],
            "createdAt": {"$gte": now() - timedelta(days=1)},
            "_id": {"$ne": message["_id"]},
            "status": {"$ne": Status.REJECTED},
        }
    )
    if copies >= 3:
        return [Finding("duplicate", 1, firm=True)]
    return [Finding("duplicate", 0.6)] if copies else []


def _review(result: Decision) -> dict:
    return {
        "decision": result.status,
        "categories": result.categories,
        "scores": result.scores,
        "provider": result.provider,
        "reason": result.reason,
        "supportSuggested": result.support_suggested,
        "automatic": result.automatic,
    }


def _outcome(message: dict, result: Decision) -> dict:
    changes: dict = {"status": result.status, "updatedAt": now(), "moderationResult": _review(result)}
    if result.status == Status.APPROVED:
        changes["publishedAt"] = now()
    if result.status == Status.REJECTED:
        changes["expiresAt"] = days_from_now(settings.retention_rejected_days)
        if "personal_information" in result.categories:
            changes["content"] = mask_personal_information(message["content"])
            changes["game"] = None  # its claims were the lines of the content
    return changes


async def _judge(message: dict) -> Decision:
    """What the checks say about this text, with its name, picture and what it answers."""
    gif = None
    if message.get("gifUrl"):
        gif = {**(message.get("gifAttribution") or {}), "stillUrl": message.get("gifStillUrl")}
    findings = await _duplicate_findings(message)
    photo = reply_to = None
    if message.get("photo"):
        photo = bytes((await db.photos.find_one({"_id": message["_id"]}))["data"])
    if message.get("parentId"):
        parent = await db.messages.find_one({"_id": message["parentId"]}, ["content", "moderationResult"]) or {}
        reply_to = parent.get("content", "")[:2000]
        if (parent.get("moderationResult") or {}).get("supportSuggested"):
            findings.append(Finding("sensitive_thread", 0.6))
    result = await moderate(message["content"], message["displayName"], gif, findings, photo, reply_to)
    return settle(result, await get_unclear())


async def run_moderation(message: dict) -> dict:
    """Moderates a stored message and records the outcome.

    The message is private until the update at the end, so a crash or an outage at any point
    leaves it unpublished.
    """
    try:
        result = await _judge(message)
    except ModerationUnavailable:
        return await _postpone(message)

    # Matching on the job means that if an administrator decided meanwhile, their decision stands.
    saved = await db.messages.find_one_and_update(
        {
            "_id": message["_id"],
            "status": Status.PENDING_REVIEW,
            "moderationJob.nextAttemptAt": {"$exists": True},
        },
        {"$set": _outcome(message, result), "$unset": {"moderationJob": 1}},
        return_document=ReturnDocument.AFTER,
    )
    if not saved:
        return await db.messages.find_one({"_id": message["_id"]})
    await log_decision(
        saved["_id"],
        result.status,
        Status.PENDING_REVIEW,
        result.provider,
        categories=result.categories,
        reason=result.reason,
    )
    if saved["status"] == Status.APPROVED:
        await invalidate_feed()
        await notify_comment(saved)
    return saved


async def _postpone(message: dict) -> dict:
    attempts = (message.get("moderationJob") or {}).get("attempts", 0) + 1
    changes: dict = {
        "moderationResult.decision": Status.PENDING_REVIEW,
        "moderationResult.categories": ["moderation_unavailable"],
        "moderationResult.provider": settings.moderation_provider,
    }
    update: dict = {"$set": changes}
    # Where unclear messages are settled automatically, nobody is watching the queue: keep trying.
    if attempts >= settings.moderation_max_attempts and await get_unclear() == WAIT:
        update["$unset"] = {"moderationJob": 1}
        log(logging.ERROR, "Moderation gave up; waiting for an administrator", message_id=message["_id"])
    else:
        delay = timedelta(minutes=_RETRY_MINUTES[min(attempts, len(_RETRY_MINUTES)) - 1])
        changes["moderationJob"] = {"attempts": attempts, "nextAttemptAt": now() + delay}
    saved = await db.messages.find_one_and_update(
        {"_id": message["_id"], "status": Status.PENDING_REVIEW}, update, return_document=ReturnDocument.AFTER
    )
    return saved or await db.messages.find_one({"_id": message["_id"]})


async def recheck_waiting(*, only_outdated: bool = False) -> int:
    """Puts messages that wait for a person back in the queue, to be checked under the current settings.

    With `only_outdated`, just those another provider looked at, such as photos from before there
    was an AI. Messages hidden by reports stay: people saw a problem that the checks did not.
    """
    query: dict = {
        "status": Status.PENDING_REVIEW,
        "moderationJob": {"$exists": False},
        "moderationResult.categories": {"$ne": "reported"},
    }
    if only_outdated:
        if settings.moderation_provider == "rules":
            return 0
        query["moderationResult.provider"] = {"$ne": settings.moderation_provider}
    job = {"moderationJob": {"attempts": 0, "nextAttemptAt": now()}}
    return (await db.messages.update_many(query, {"$set": job})).modified_count


async def claim_due_message() -> dict | None:
    """Claims one message whose moderation is due. Safe to run on many instances at once."""
    current = now()
    return await db.messages.find_one_and_update(
        {"status": Status.PENDING_REVIEW, "moderationJob.nextAttemptAt": {"$lte": current}},
        {"$set": {"moderationJob.nextAttemptAt": current + _LEASE}},
        sort=[("moderationJob.nextAttemptAt", 1)],
        return_document=ReturnDocument.AFTER,
    )


async def create_message(
    body: CreateMessage, session_hash: str, parent_id: ObjectId | None = None, profile: dict | None = None
) -> dict:
    """Publishes a message, or a comment when `parent_id` is given. Both go through the same checks.

    With a `profile` it is posted as that fake, and otherwise under whatever name was typed.
    """
    if parent_id:
        parent = await find_public(parent_id)
        if parent.get("parentId"):
            raise bad_request("NOT_A_MESSAGE", "You can comment on messages, not on other comments.")
        author = parent.get("profileId")
        if profile and author and await db.blocks.find_one({"blockerId": author, "blockedId": profile["_id"]}):
            raise forbidden("You can't comment on this message.")
    if (body.claims or body.question) and parent_id:
        raise bad_request("NOT_A_COMMENT", "That can only be a message of its own.")
    if body.claims and not profile:
        raise AppError(401, "NEED_A_FAKE", "You need a fake for that. Making one takes a minute.")
    question = still_open(body.question) if body.question else None
    if body.question and not question:
        raise bad_request("QUESTION_CLOSED", "That question is closed. There's a new one every day.")
    # The key lets a retried request find its first attempt. The submission id is random and
    # used once, so this does not tie a person's messages together.
    submission_key = keyed_hash("submission", str(body.submission_id))
    existing = await db.messages.find_one({"submissionKey": submission_key})
    if existing:
        return existing

    if len(body.content.encode("utf-8", "surrogatepass")) > TEXT_LIMIT:
        advice = "That's more than we can take in one go. Please post it in parts."
        raise AppError(413, "PAYLOAD_TOO_LARGE", advice)
    content = "\n".join(map(clean_name, body.claims)) if body.claims else clean_text(body.content)
    if not content and not body.gif and not body.photo:
        raise bad_request("EMPTY_MESSAGE", "Write something, or add a GIF or photo first.")
    if body.gif and body.photo:
        raise bad_request("ONE_PICTURE", "Add a GIF or a photo, not both.")
    photo = await read_photo(body.photo) if body.photo else None
    gif = await resolve_gif(body.gif.provider, body.gif.id) if body.gif else None
    picture = hashlib.sha256(photo.data).hexdigest() if photo else gif and gif["id"]
    fingerprint = content_fingerprint(content, picture)

    # The same person posting the same thing twice within ten minutes. This lives only in the cache.
    repeat_key = "repeat:" + keyed_hash("repeat", f"{session_hash}:{parent_id or ''}:{fingerprint}")
    if not await store.claim(repeat_key, 600):
        raise bad_request(
            "DUPLICATE_MESSAGE", "You've just posted this. Give it a little while, or write something new."
        )

    current = now()
    message = {
        "_id": ObjectId(),
        "displayName": profile["username"] if profile else clean_name(body.display_name) or DEFAULT_DISPLAY_NAME,
        "content": content,
        "submissionKey": submission_key,
        "contentFingerprint": fingerprint,
        # Messages start private. Only moderation or an administrator changes this.
        "status": Status.PENDING_REVIEW,
        "moderationJob": {"attempts": 0, "nextAttemptAt": current + _LEASE},
        "reviewedByAdmin": False,
        "reactionCounts": dict.fromkeys(REACTION_TYPES, 0),
        "reportCount": 0,
        "createdAt": current,
        "updatedAt": current,
    }
    if gif:
        message |= {
            "gifUrl": gif["url"],
            "gifStillUrl": gif["stillUrl"],
            "gifWidth": gif["width"],
            "gifHeight": gif["height"],
            "gifProvider": gif["provider"],
            "gifProviderId": gif["id"],
            "gifAttribution": {key: gif[key] for key in ("title", "sourceUrl", "username")},
        }
    if question:
        message["question"] = question
    if body.claims:
        message["game"] = {"lie": body.lie, "counts": [0, 0, 0]}
    if profile:
        message["profileId"] = profile["_id"]
    if parent_id:
        message["parentId"] = parent_id
    if photo:
        message["photo"] = {"width": photo.width, "height": photo.height}
    try:
        if photo:  # first, so that a message never waits for a photo that was not stored
            await db.photos.insert_one({"_id": message["_id"], "data": photo.data, "createdAt": current})
        await db.messages.insert_one(message)
    except DuplicateKeyError:  # two taps at the same instant
        await db.photos.delete_one({"_id": message["_id"]})
        return await db.messages.find_one({"submissionKey": submission_key})
    except Exception:
        await store.delete(repeat_key)
        raise

    result = await run_moderation(message)
    if result["status"] == Status.REJECTED:
        await store.delete(repeat_key)  # let people fix a rejected message and send it again
    return result


async def edit_message(message_id: ObjectId, me: dict, text: str) -> bool:
    """Changes the text of my own message or comment. Returns whether to show helplines.

    The new text is checked before anyone sees it. Until it passes, and whenever it doesn't, the
    message stays exactly as it was. The old text is not kept.
    """
    message = await db.messages.find_one({"_id": message_id, "profileId": me["_id"], "status": Status.APPROVED})
    if not message:
        raise not_found(GONE)
    if message.get("game"):
        raise bad_request("NOT_EDITABLE", "People may have guessed already, so this one can only be deleted.")
    if len(text.encode("utf-8", "surrogatepass")) > TEXT_LIMIT:
        raise AppError(413, "PAYLOAD_TOO_LARGE", "That's more than we can take in one go.")
    content = clean_text(text)
    if not content and not message.get("gifUrl") and not message.get("photo"):
        raise bad_request("EMPTY_MESSAGE", "Write something, or delete it instead.")
    if content == message["content"]:
        return False

    picture = message.get("gifProviderId")
    if message.get("photo"):
        picture = hashlib.sha256(bytes((await db.photos.find_one({"_id": message_id}))["data"])).hexdigest()
    changed = {**message, "content": content, "contentFingerprint": content_fingerprint(content, picture)}
    try:
        result = await _judge(changed)
    except ModerationUnavailable:
        advice = "We can't check changes right now, so nothing was changed. Try again in a few minutes."
        raise AppError(503, "UNAVAILABLE", advice) from None
    if result.status != Status.APPROVED:
        refused = result.status == Status.REJECTED and result.reason
        reason = refused or "We can't accept that change, so nothing was changed. Try putting it another way."
        raise AppError(422, "MESSAGE_REJECTED", reason, extra={"support": result.support_suggested})

    current = now()
    saved = await db.messages.update_one(
        # If it was hidden, removed or changed elsewhere meanwhile, that stands.
        {"_id": message_id, "status": Status.APPROVED, "content": message["content"]},
        {
            "$set": {
                "content": content,
                "contentFingerprint": changed["contentFingerprint"],
                "moderationResult": _review(result),
                "reviewedByAdmin": False,  # an administrator approved other words
                "editedAt": current,
                "updatedAt": current,
            }
        },
    )
    if not saved.matched_count:
        raise AppError(409, "CHANGED_MEANWHILE", "This changed in the meantime. Reload the page and try again.")
    await invalidate_feed()
    return result.support_suggested


async def delete_message(message_id: ObjectId, me: dict) -> None:
    """Deletes my own message with its comments, or my own comment. A job clears what else belonged to them."""
    deleted = await db.messages.delete_one({"_id": message_id, "profileId": me["_id"]})
    if not deleted.deleted_count:
        raise not_found(GONE)
    await db.photos.delete_one({"_id": message_id})
    await db.messages.delete_many({"parentId": message_id})
    await invalidate_feed()


async def delete_orphans() -> int:
    """MongoDB expires messages by itself; this deletes the comments, photos and guesses they leave behind."""
    deleted = 0
    for collection, field in ((db.messages, "parentId"), (db.photos, "_id"), (db.guesses, "messageId")):
        cursor = await collection.aggregate(
            [
                # A photo is stored a moment before its message.
                {"$match": {field: {"$ne": None}, "createdAt": {"$lt": now() - timedelta(hours=1)}}},
                {"$project": {field: 1}},
                {
                    "$lookup": {
                        "from": "messages",
                        "localField": field,
                        "foreignField": "_id",
                        "pipeline": [{"$project": {"_id": 1}}],
                        "as": "message",
                    }
                },
                {"$match": {"message": {"$size": 0}}},
                {"$limit": 5000},
                {"$project": {"_id": 1}},
            ]
        )
        ids = [row["_id"] async for row in cursor]
        if ids:
            deleted += (await collection.delete_many({"_id": {"$in": ids}})).deleted_count
    return deleted
