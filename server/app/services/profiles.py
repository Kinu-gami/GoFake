"""Fakes: made-up characters people post, follow and chat as.

They have no email. A name and password open one, and a secret code does if the password is forgotten."""

import contextlib
import re
import secrets
import unicodedata
from datetime import timedelta

from bson import ObjectId
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from ..clock import days_from_now, iso, now
from ..config import settings
from ..constants import ProfileStatus, ReportStatus, Status
from ..database import db
from ..errors import AppError, bad_request, not_found
from ..moderation import ModerationUnavailable, moderate
from ..moderation.rules import check_name, has_link, split_username
from ..photos import read_photo
from ..schemas import CreateProfile, ProfileFields
from ..security import hash_password, keyed_hash, random_token, verify_password
from ..text import clean_name, clean_text
from .feed import invalidate_feed, to_author
from .notices import notify

SESSION_DAYS = 365
_PAGE = 24
# Without letters and digits that look alike, because people copy these by hand.
_CODE_LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
NOBODY = "Nobody here by that name. They may have changed it or left."


def username_key(username: str) -> str:
    return unicodedata.normalize("NFKC", username).casefold()


def _new_code() -> str:
    """20 of 31 characters: about 99 bits, so it cannot be guessed."""
    return "-".join("".join(secrets.choice(_CODE_LETTERS) for _ in range(5)) for _ in range(4))


def _code_hash(code: str) -> str:
    return keyed_hash("profile-code", re.sub(r"[^A-Z0-9]", "", code.upper()))


def _token_hash(token: str) -> str:
    return keyed_hash("profile-session", token)


def to_public(profile: dict) -> dict:
    return {
        **to_author(profile),
        "description": profile["description"],
        "location": profile["location"],
        "joinedAt": iso(profile["createdAt"]),
    }


# --- Signing in ---------------------------------------------------------------


async def open_session(profile_id: ObjectId) -> str:
    token = random_token()
    await db.profile_sessions.insert_one(
        {"tokenHash": _token_hash(token), "profileId": profile_id, "expiresAt": days_from_now(SESSION_DAYS)}
    )
    return token


async def resolve_session(token: str | None) -> dict | None:
    """The fake this browser is wearing, in any status."""
    if not token or not re.fullmatch(r"[A-Za-z0-9_-]{43}", token):
        return None
    session = await db.profile_sessions.find_one({"tokenHash": _token_hash(token), "expiresAt": {"$gt": now()}})
    return await db.profiles.find_one({"_id": session["profileId"]}) if session else None


async def close_session(token: str) -> None:
    await db.profile_sessions.delete_one({"tokenHash": _token_hash(token)})


async def sign_in(code: str) -> dict:
    profile = await db.profiles.find_one({"codeHash": _code_hash(code)})
    if not profile:
        raise AppError(401, "WRONG_CODE", "That code doesn't open any fake. Check it and try again.")
    return _not_banned(profile)


async def sign_in_with_password(username: str, password: str) -> dict:
    profile = await db.profiles.find_one({"usernameKey": username_key(username.strip())})
    stored = profile and profile.get("passwordHash")  # fakes made before there were passwords have none
    if not await verify_password(stored, unicodedata.normalize("NFKC", password)):
        raise AppError(401, "WRONG_PASSWORD", "That name and password don't go together. Try again, or use your code.")
    return _not_banned(profile)


def _not_banned(profile: dict) -> dict:
    if profile["status"] == ProfileStatus.BANNED:
        raise AppError(403, "BANNED", "This fake broke the rules and can't be used any more.")
    return profile


async def _sign_out_others(profile_id: ObjectId, keep_token: str) -> None:
    await db.profile_sessions.delete_many({"profileId": profile_id, "tokenHash": {"$ne": _token_hash(keep_token)}})


async def change_code(profile_id: ObjectId, keep_token: str) -> str:
    """A new code, for when the old one was lost or seen. Other devices have to sign in again."""
    code = _new_code()
    await db.profiles.update_one({"_id": profile_id}, {"$set": {"codeHash": _code_hash(code)}})
    await _sign_out_others(profile_id, keep_token)
    return code


async def set_password(profile_id: ObjectId, password: str, keep_token: str) -> None:
    """Without asking for the old one: whoever forgot it, and is still signed in, can save their fake here."""
    changes = {"passwordHash": await hash_password(password)}
    await db.profiles.update_one({"_id": profile_id}, {"$set": changes})
    await _sign_out_others(profile_id, keep_token)


async def seen(profile: dict) -> None:
    """Puts people who are around first in the list, without writing on every request."""
    if now() - profile["seenAt"] > timedelta(minutes=5):
        await db.profiles.update_one({"_id": profile["_id"]}, {"$set": {"seenAt": now()}})


# --- Making and changing a fake -----------------------------------------------


async def _require_fine(unsure: str, words: str = "", spoken: str = "", photo: bytes | None = None) -> None:
    try:
        result = await moderate(words, spoken, None, [], photo)
    except ModerationUnavailable:
        message = "We can't check fakes right now. Please try again soon."
        raise AppError(503, "CHECKS_UNAVAILABLE", message) from None
    if result.status != Status.APPROVED:
        raise AppError(422, "PROFILE_REJECTED", (not photo and result.reason) or unsure)


async def _checked_photo(fields: ProfileFields) -> bytes | None:
    if not fields.photo:
        return None
    if settings.moderation_provider == "rules":  # nothing here can look at pictures
        raise AppError(422, "PROFILE_REJECTED", "Profile photos aren't available here. Your drawn face is.")
    photo = (await read_photo(fields.photo, face=True)).data
    await _require_fine("That photo may not fit our rules. Try another one, or keep your drawn face.", photo=photo)
    return photo


async def _store_photo(profile_id: ObjectId, photo: bytes | None) -> ObjectId | None:
    """A new photo gets a new address, so nobody keeps seeing the old one."""
    if not photo:
        return None
    face = {"_id": ObjectId(), "profileId": profile_id, "data": photo, "createdAt": now()}
    await db.faces.insert_one(face)
    return face["_id"]


async def get_photo(photo_id: ObjectId) -> bytes:
    face = await db.faces.find_one({"_id": photo_id})
    if not face:
        raise not_found("That photo is gone.")
    return bytes(face["data"])


async def _checked(fields: ProfileFields) -> dict:
    """Profiles are public at once, so anything the checks are unsure about is refused."""
    spoken = split_username(fields.username)
    if found := check_name(spoken):
        raise AppError(422, "PROFILE_REJECTED", found[0].reason or "Please pick another name.")
    description, location = clean_text(fields.description), clean_name(fields.location)
    words = "\n".join(part for part in (description, location) if part)
    if has_link(words):
        raise AppError(422, "PROFILE_REJECTED", "Profiles can't include links or handles from other sites.")
    await _require_fine("We couldn't be sure this fits our rules. Try changing the name or description.", words, spoken)
    return {
        "username": fields.username,
        "usernameKey": username_key(fields.username),
        "description": description,
        "location": location,
        "avatar": fields.avatar.model_dump(),
        "updatedAt": now(),
    }


def _taken() -> AppError:
    return AppError(409, "USERNAME_TAKEN", "Someone already goes by that name. Try another one.")


async def require_free(username: str) -> None:
    if await db.profiles.find_one({"usernameKey": username_key(username)}, ["_id"]):
        raise _taken()


async def create_profile(fields: CreateProfile) -> tuple[dict, str]:
    checked, photo = await _checked(fields), await _checked_photo(fields)
    code, current, profile_id = _new_code(), now(), ObjectId()
    profile = {
        "_id": profile_id,
        **checked,
        "photo": await _store_photo(profile_id, photo),
        "codeHash": _code_hash(code),
        "passwordHash": await hash_password(fields.password),
        "status": ProfileStatus.ACTIVE,
        "reviewedByAdmin": False,
        "createdAt": current,
        "seenAt": current,
    }
    try:
        await db.profiles.insert_one(profile)
    except DuplicateKeyError:
        await db.faces.delete_many({"profileId": profile_id})
        raise _taken() from None
    return profile, code


async def update_profile(profile: dict, fields: ProfileFields) -> dict:
    changes = await _checked(fields)
    if "photo" in fields.model_fields_set:
        changes["photo"] = await _store_photo(profile["_id"], await _checked_photo(fields))
    try:
        saved = await db.profiles.find_one_and_update(
            {"_id": profile["_id"]}, {"$set": changes}, return_document=ReturnDocument.AFTER
        )
    except DuplicateKeyError:
        if changes.get("photo"):
            await db.faces.delete_one({"_id": changes["photo"]})
        raise _taken() from None
    if "photo" in changes:
        await db.faces.delete_many({"profileId": profile["_id"], "_id": {"$ne": changes["photo"]}})
    await invalidate_feed()
    return saved


async def delete_profile(profile_id: ObjectId) -> None:
    """Everything the fake did goes with it. Comments and photos left behind are cleared by a job."""
    await db.profile_sessions.delete_many({"profileId": profile_id})
    await db.profiles.delete_one({"_id": profile_id})
    chats = await db.chats.distinct("_id", {"members": profile_id})
    await db.chat_messages.delete_many({"chatId": {"$in": chats}})
    await db.chats.delete_many({"members": profile_id})
    await db.follows.delete_many({"$or": [{"followerId": profile_id}, {"followedId": profile_id}]})
    await db.blocks.delete_many({"$or": [{"blockerId": profile_id}, {"blockedId": profile_id}]})
    await db.faces.delete_many({"profileId": profile_id})
    await db.notices.delete_many({"$or": [{"to": profile_id}, {"fromId": profile_id}]})
    await db.guesses.delete_many({"profileId": profile_id})
    await db.votes.delete_many({"$or": [{"voterId": profile_id}, {"forId": profile_id}]})
    await db.waiting.delete_one({"_id": profile_id})
    await db.invites.delete_many({"profileId": profile_id})
    await db.messages.delete_many({"profileId": profile_id})
    await invalidate_feed()


# --- Looking at others --------------------------------------------------------


async def is_blocked(blocker: ObjectId, blocked: ObjectId) -> bool:
    return await db.blocks.find_one({"blockerId": blocker, "blockedId": blocked}, ["_id"]) is not None


async def hidden_from(viewer: dict | None) -> list[ObjectId]:
    """People the viewer blocked, and people who blocked the viewer."""
    if not viewer:
        return []
    me = viewer["_id"]
    return [
        *await db.blocks.distinct("blockedId", {"blockerId": me}),
        *await db.blocks.distinct("blockerId", {"blockedId": me}),
    ]


async def find_profile(username: str, viewer: dict | None) -> dict:
    """Someone others may see. To a person they blocked, they don't exist."""
    profile = await db.profiles.find_one({"usernameKey": username_key(username), "status": ProfileStatus.ACTIVE})
    if not profile or (viewer and await is_blocked(profile["_id"], viewer["_id"])):
        raise not_found(NOBODY)
    return profile


async def get_profile(username: str, viewer: dict | None) -> dict:
    """With the numbers, and what the viewer is to them."""
    if viewer and viewer["usernameKey"] == username_key(username):
        profile = viewer  # also while hidden from others
    else:
        profile = await find_profile(username, viewer)
    who = profile["_id"]
    is_me = bool(viewer and viewer["_id"] == who)
    i_follow = follows_me = i_blocked = False
    if viewer and not is_me:
        me = viewer["_id"]
        i_follow = await db.follows.find_one({"followerId": me, "followedId": who}) is not None
        follows_me = await db.follows.find_one({"followerId": who, "followedId": me}) is not None
        i_blocked = await is_blocked(me, who)
    return {
        **to_public(profile),
        "followers": await db.follows.count_documents({"followedId": who}),
        "following": await db.follows.count_documents({"followerId": who}),
        "isMe": is_me,
        "iFollow": i_follow,
        "followsMe": follows_me,
        "iBlocked": i_blocked,
    }


async def list_people(query: str | None, skip: int, viewer: dict | None) -> tuple[list[dict], int | None]:
    """Whoever was around last comes first."""
    match: dict = {"status": ProfileStatus.ACTIVE}
    if viewer:
        match["_id"] = {"$nin": [viewer["_id"], *await hidden_from(viewer)]}
    if query:
        match["usernameKey"] = {"$regex": re.escape(username_key(query))}
    rows = await db.profiles.find(match).sort([("seenAt", -1), ("_id", -1)]).skip(skip).limit(_PAGE + 1).to_list()
    items = rows[:_PAGE]
    followed = set()
    if viewer:
        ids = [p["_id"] for p in items]
        followed = set(
            await db.follows.distinct("followedId", {"followerId": viewer["_id"], "followedId": {"$in": ids}})
        )
    people = [{**to_public(p), "iFollow": p["_id"] in followed} for p in items]
    return people, skip + _PAGE if len(rows) > _PAGE else None


# --- Following and blocking ---------------------------------------------------


async def list_follows(
    username: str, side: str, before: ObjectId | None, viewer: dict | None
) -> tuple[list[dict], str | None]:
    """`side` is "followers" or "following". The newest comes first."""
    who = ObjectId((await get_profile(username, viewer))["id"])
    here, there = ("followedId", "followerId") if side == "followers" else ("followerId", "followedId")
    match: dict = {here: who, there: {"$nin": await hidden_from(viewer)}}
    if before:
        match["_id"] = {"$lt": before}
    rows = await db.follows.find(match).sort("_id", -1).limit(_PAGE + 1).to_list()
    page = rows[:_PAGE]
    ids = [r[there] for r in page]
    found = {p["_id"]: p async for p in db.profiles.find({"_id": {"$in": ids}, "status": ProfileStatus.ACTIVE})}
    people = [to_public(found[i]) for i in ids if i in found]
    return people, str(page[-1]["_id"]) if len(rows) > _PAGE else None


async def follow(me: dict, username: str) -> dict:
    them = await find_profile(username, me)
    if them["_id"] == me["_id"]:
        raise bad_request("THAT_IS_YOU", "You can't follow yourself. Nice try.")
    if await is_blocked(me["_id"], them["_id"]):
        raise AppError(409, "YOU_BLOCKED_THEM", "You blocked them. Unblock them first.")
    pair = {"followerId": me["_id"], "followedId": them["_id"]}
    with contextlib.suppress(DuplicateKeyError):  # two taps at the same instant
        await db.follows.update_one(pair, {"$setOnInsert": {"createdAt": now()}}, upsert=True)
    await notify(them["_id"], "follow", me["_id"], fromId=me["_id"])
    return await get_profile(username, me)


async def unfollow(me: dict, username: str) -> dict:
    them = await find_profile(username, me)
    await db.follows.delete_one({"followerId": me["_id"], "followedId": them["_id"]})
    return await get_profile(username, me)


async def block(me: dict, username: str) -> dict:
    them = await find_profile(username, me)
    if them["_id"] == me["_id"]:
        raise bad_request("THAT_IS_YOU", "You can't block yourself.")
    pair = {"blockerId": me["_id"], "blockedId": them["_id"]}
    with contextlib.suppress(DuplicateKeyError):
        await db.blocks.update_one(pair, {"$setOnInsert": {"createdAt": now()}}, upsert=True)
    both = [me["_id"], them["_id"]]
    await db.follows.delete_many({"followerId": {"$in": both}, "followedId": {"$in": both}})
    await db.notices.delete_many({"to": {"$in": both}, "fromId": {"$in": both}})
    return await get_profile(username, me)


async def unblock(me: dict, username: str) -> None:
    # By name alone: someone who has blocked you back, or is hidden, can still be unblocked.
    them = await db.profiles.find_one({"usernameKey": username_key(username)}, ["_id"])
    if them:
        await db.blocks.delete_one({"blockerId": me["_id"], "blockedId": them["_id"]})


async def list_blocked(me: dict) -> list[dict]:
    ids = await db.blocks.distinct("blockedId", {"blockerId": me["_id"]})
    return [to_author(p) async for p in db.profiles.find({"_id": {"$in": ids}}).sort("username", 1)]


# --- Reports ------------------------------------------------------------------


async def report_profile(them: dict, reporter_hash: str, reason: str, excerpt: list[dict] | None) -> None:
    """`excerpt` is the end of their chat, only when the reporter chose to include it."""
    report = {
        "profileId": them["_id"],
        "reporterHash": reporter_hash,
        "reason": reason,
        "status": ReportStatus.OPEN,
        "createdAt": now(),
    }
    if excerpt:
        report["excerpt"] = excerpt
    try:
        await db.profile_reports.insert_one(report)
    except DuplicateKeyError:
        raise AppError(409, "ALREADY_REPORTED", "You've already reported them. Thank you.") from None
    # As with messages: enough separate reports hide someone until an administrator looks, unless one
    # already has, so that a group cannot silence a person by reporting.
    if await db.profile_reports.count_documents({"profileId": them["_id"]}) >= settings.report_auto_hide_threshold:
        await db.profiles.update_one(
            {"_id": them["_id"], "status": ProfileStatus.ACTIVE, "reviewedByAdmin": False},
            {"$set": {"status": ProfileStatus.HIDDEN}},
        )
        await invalidate_feed()
