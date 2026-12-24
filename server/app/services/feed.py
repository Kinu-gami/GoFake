import base64
from datetime import UTC, datetime

from bson import ObjectId

from ..cache import store
from ..clock import iso, last_week
from ..constants import FEED_PAGE_DEFAULT, REACTION_TYPES, ProfileStatus, Status
from ..database import db
from ..errors import bad_request, not_found

_FIRST_PAGE = "feed:first"
_FIRST_PAGE_SECONDS = 5
# Messages can be any length. The feed carries the opening of a long one, and the website
# asks for the rest when someone chooses "Read more".
PREVIEW_OVER = 1500
PREVIEW_LENGTH = 900
_FIELDS = [
    "displayName",
    "content",
    "gifUrl",
    "gifStillUrl",
    "gifWidth",
    "gifHeight",
    "gifProvider",
    "gifAttribution",
    "reactionCounts",
    "publishedAt",
    "photo",
    "parentId",
    "profileId",
    "question",
    "game",
    "editedAt",
]
GONE = "This message is no longer available."


def _opening(content: str) -> str:
    cut = content[:PREVIEW_LENGTH]
    # End between words where there are any, which also avoids splitting a joined emoji.
    space = max(cut.rfind(" "), cut.rfind("\n"))
    return cut[: space if space > PREVIEW_LENGTH // 2 else PREVIEW_LENGTH].rstrip()


def to_author(profile: dict) -> dict:
    """What appears beside a message. `photo` is at /faces/{photo}; without one, the avatar is drawn."""
    return {
        "id": str(profile["_id"]),
        "username": profile["username"],
        "avatar": profile["avatar"],
        "photo": str(profile["photo"]) if profile.get("photo") else None,
        "crowned": profile.get("crownWeek") == last_week(),
    }


async def get_authors(messages: list[dict]) -> dict[ObjectId, dict]:
    """The fakes behind these messages, as they look today. Messages posted without one have none."""
    ids = list({m["profileId"] for m in messages if m.get("profileId")})
    if not ids:
        return {}
    found = db.profiles.find(
        {"_id": {"$in": ids}, "status": ProfileStatus.ACTIVE}, ["username", "avatar", "photo", "crownWeek"]
    )
    return {p["_id"]: to_author(p) async for p in found}


async def _without_blocked(items: list[dict], viewer: dict | None) -> list[dict]:
    """Leaves out people the viewer has blocked. Runs after the cache, like everything personal."""
    if not viewer or not any(i["author"] for i in items):
        return items
    blocked = {str(i) for i in await db.blocks.distinct("blockedId", {"blockerId": viewer["_id"]})}
    return [i for i in items if not i["author"] or i["author"]["id"] not in blocked]


def _to_game(message: dict) -> dict | None:
    """Two truths and a lie, without giving anything away. Its claims are the lines of the content."""
    game = message.get("game")
    if not game:
        return None
    claims = message["content"].split("\n")
    return {"claims": claims, "guesses": sum(game["counts"]), "myGuess": None, "lie": None, "counts": None}


def reveal(message: dict, guess: int | None) -> dict:
    """The answer, for someone who has guessed, or wrote it (`guess` is None)."""
    game = message["game"]
    return {**_to_game(message), "myGuess": guess, "lie": game["lie"], "counts": game["counts"]}


def to_public(message: dict, *, preview: bool = False, author: dict | None = None) -> dict:
    """The only shape in which a message leaves the public API."""
    gif = None
    if message.get("gifUrl"):
        credit = message.get("gifAttribution") or {}
        gif = {
            "url": message["gifUrl"],
            "stillUrl": message.get("gifStillUrl"),
            "width": message.get("gifWidth"),
            "height": message.get("gifHeight"),
            "provider": message.get("gifProvider"),
            "title": credit.get("title") or "GIF",
            "sourceUrl": credit.get("sourceUrl"),
        }
    counts = message.get("reactionCounts") or {}
    content = message["content"]
    shortened = preview and len(content) > PREVIEW_OVER and not message.get("game")
    return {
        "id": str(message["_id"]),
        "displayName": author["username"] if author else message["displayName"],
        "author": author,
        "content": _opening(content) if shortened else content,
        "truncated": shortened,
        "gif": gif,
        # Its size. The picture itself is at /messages/{id}/photo.
        "photo": message.get("photo"),
        "question": message.get("question"),
        "game": _to_game(message),
        "publishedAt": iso(message["publishedAt"]) if message.get("publishedAt") else None,
        "edited": bool(message.get("editedAt")),
        "reactionCounts": {t: max(0, counts.get(t, 0)) for t in REACTION_TYPES},
    }


def _encode_cursor(message: dict) -> str:
    raw = f"{round(message['publishedAt'].timestamp() * 1000)}.{message['_id']}"
    return base64.urlsafe_b64encode(raw.encode()).decode().rstrip("=")


def _decode_cursor(cursor: str) -> tuple[datetime, ObjectId]:
    try:
        raw = base64.urlsafe_b64decode(cursor + "=" * (-len(cursor) % 4)).decode("ascii")
        time, message_id = raw.split(".")
        return datetime.fromtimestamp(int(time) / 1000, UTC), ObjectId(message_id)
    except Exception:
        raise bad_request("INVALID_CURSOR", "That page link is not valid.") from None


async def _count_comments(ids: list[ObjectId]) -> dict[ObjectId, int]:
    """Counted when read, so the number can never drift from what visitors see."""
    rows = await db.messages.aggregate(
        [
            {"$match": {"parentId": {"$in": ids}, "status": Status.APPROVED}},
            {"$group": {"_id": "$parentId", "count": {"$sum": 1}}},
        ]
    )
    return {row["_id"]: row["count"] async for row in rows}


async def _query_page(cursor: str | None, limit: int, by: list[ObjectId] | None = None, day: str | None = None) -> dict:
    query: dict = {"parentId": None, "status": Status.APPROVED}
    if by is not None:
        query["profileId"] = {"$in": by}
    if day:
        query["question.day"] = day
    if cursor:
        published_at, message_id = _decode_cursor(cursor)
        # Same order as the index, with the id as tie-breaker, so pages never skip or repeat.
        query["$or"] = [
            {"publishedAt": {"$lt": published_at}},
            {"publishedAt": published_at, "_id": {"$lt": message_id}},
        ]
        query["publishedAt"] = {"$lte": published_at}  # gives the index a tight bound
    rows = await db.messages.find(query, _FIELDS).sort([("publishedAt", -1), ("_id", -1)]).limit(limit + 1).to_list()
    items = rows[:limit]
    comments = await _count_comments([m["_id"] for m in items])
    authors = await get_authors(items)
    return {
        "items": [
            {
                **to_public(m, preview=True, author=authors.get(m.get("profileId"))),
                "commentCount": comments.get(m["_id"], 0),
            }
            for m in items
        ],
        "nextCursor": _encode_cursor(items[-1]) if len(rows) > limit else None,
    }


async def _with_own_reactions(items: list[dict], session_hash: str | None) -> list[dict]:
    """Adds this visitor's own reaction. Runs after the cache, which holds nothing personal."""
    mine: dict[str, str] = {}
    if session_hash and items:
        query = {"messageId": {"$in": [ObjectId(i["id"]) for i in items]}, "anonymousSessionHash": session_hash}
        async for row in db.reactions.find(query, ["messageId", "reactionType"]):
            mine[str(row["messageId"])] = row["reactionType"]
    result = []
    for item in items:
        own = mine.get(item["id"])
        counts = item["reactionCounts"]
        if own:  # a cached count may be seconds behind the visitor's own click
            counts = {**counts, own: max(1, counts[own])}
        result.append({**item, "reactionCounts": counts, "myReaction": own})
    return result


async def _with_answers(items: list[dict], viewer: dict | None) -> list[dict]:
    """Shows the lie to those who have guessed, and to whoever made it up. Also runs after the cache."""
    ids = [ObjectId(i["id"]) for i in items if i["game"]]
    if not viewer or not ids:
        return items
    mine = {"messageId": {"$in": ids}, "profileId": viewer["_id"]}
    guesses = {g["messageId"]: g["claim"] async for g in db.guesses.find(mine)}
    known = {"$or": [{"_id": {"$in": list(guesses)}}, {"_id": {"$in": ids}, "profileId": viewer["_id"]}]}
    answers = {str(m["_id"]): reveal(m, guesses.get(m["_id"])) async for m in db.messages.find(known, _FIELDS)}
    return [{**i, "game": answers.get(i["id"], i["game"])} for i in items]


async def get_feed(
    cursor: str | None,
    limit: int,
    session_hash: str | None,
    viewer: dict | None = None,
    by: list[ObjectId] | None = None,
    day: str | None = None,
) -> tuple[list[dict], str | None]:
    """Everyone's messages, or only those posted by the fakes in `by`, or the answers to one day's question."""
    if not cursor and limit == FEED_PAGE_DEFAULT and by is None and not day:
        page = await store.get_or_set(_FIRST_PAGE, _FIRST_PAGE_SECONDS, lambda: _query_page(None, limit))
    else:
        page = await _query_page(cursor, limit, by, day)
    items = await _with_answers(await _without_blocked(page["items"], viewer), viewer)
    return await _with_own_reactions(items, session_hash), page["nextCursor"]


async def find_public(message_id: ObjectId) -> dict:
    """A message or comment that visitors may see. Comments disappear along with their message."""
    message = await db.messages.find_one({"_id": message_id, "status": Status.APPROVED}, _FIELDS)
    if message and message.get("parentId"):
        parent = {"_id": message["parentId"], "status": Status.APPROVED}
        if not await db.messages.find_one(parent, ["_id"]):
            message = None
    if not message:
        raise not_found(GONE)
    return message


async def get_public_message(message_id: ObjectId, session_hash: str | None, viewer: dict | None) -> dict:
    message = await find_public(message_id)
    comments = await _count_comments([message_id])
    author = (await get_authors([message])).get(message.get("profileId"))
    public = {**to_public(message, author=author), "commentCount": comments.get(message_id, 0)}
    return (await _with_own_reactions(await _with_answers([public], viewer), session_hash))[0]


async def get_photo(message_id: ObjectId) -> bytes:
    message = await find_public(message_id)
    photo = message.get("photo") and await db.photos.find_one({"_id": message_id})
    if not photo:
        raise not_found(GONE)
    return bytes(photo["data"])


async def get_comments(
    message_id: ObjectId,
    cursor: str | None,
    session_hash: str | None = None,
    viewer: dict | None = None,
    limit: int = 20,
) -> tuple[list[dict], str | None]:
    """Oldest first, so a conversation reads downwards."""
    await find_public(message_id)
    query: dict = {"parentId": message_id, "status": Status.APPROVED}
    if cursor:
        published_at, comment_id = _decode_cursor(cursor)
        query["$or"] = [
            {"publishedAt": {"$gt": published_at}},
            {"publishedAt": published_at, "_id": {"$gt": comment_id}},
        ]
    rows = await db.messages.find(query, _FIELDS).sort([("publishedAt", 1), ("_id", 1)]).limit(limit + 1).to_list()
    items = rows[:limit]
    following = _encode_cursor(items[-1]) if len(rows) > limit else None
    authors = await get_authors(items)
    shown = [to_public(m, preview=True, author=authors.get(m.get("profileId"))) for m in items]
    return await _with_own_reactions(await _without_blocked(shown, viewer), session_hash), following


async def invalidate_feed() -> None:
    """Called whenever a message becomes public or stops being public."""
    await store.delete(_FIRST_PAGE)
