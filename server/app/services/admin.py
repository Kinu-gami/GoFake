import asyncio
import re
from datetime import datetime, timedelta

from bson import ObjectId
from pymongo import ReturnDocument
from pymongo.asynchronous.collection import AsyncCollection

from ..clock import days_from_now, now
from ..config import settings
from ..constants import ProfileStatus, ReportStatus, Status
from ..database import db
from ..errors import AppError, not_found
from ..schemas import AdminFakesQuery, AdminMessagesQuery, AdminReportsQuery, FakeReportsQuery
from .admin_auth import Admin
from .feed import invalidate_feed
from .messages import log_decision
from .notices import notify_comment
from .profiles import to_public as to_public_fake
from .profiles import username_key
from .visits import visitor_totals

# --- Statistics ---------------------------------------------------------------

_DAY = {"$dateToString": {"format": "%Y-%m-%d", "date": "$createdAt"}}


async def _rows(collection: AsyncCollection, *pipeline: dict) -> list[dict]:
    return await (await collection.aggregate(list(pipeline))).to_list()


async def _count_by(collection: AsyncCollection, field: str, match: dict | None = None) -> dict[str, int]:
    group = {"$group": {"_id": f"${field}", "count": {"$sum": 1}}}
    return {row["_id"]: row["count"] for row in await _rows(collection, {"$match": match or {}}, group)}


def _count_if(field: str, value: str) -> dict:
    return {"$sum": {"$cond": [{"$eq": [f"${field}", value]}, 1, 0]}}


def _start_of_range(days: int) -> datetime:
    return (now() - timedelta(days=days - 1)).replace(hour=0, minute=0, second=0, microsecond=0)


def _fill_days(start: datetime, days: int, rows: list[dict], names: tuple[str, ...]) -> list[dict]:
    """One row per UTC day, including days on which nothing happened."""
    by_day = {row["_id"]: row for row in rows}
    dates = [f"{start + timedelta(days=i):%Y-%m-%d}" for i in range(days)]
    return [{"date": d, **{name: by_day.get(d, {}).get(name, 0) for name in names}} for d in dates]


async def get_dashboard() -> dict:
    days = 14
    since = _start_of_range(days)
    recent = {"$match": {"createdAt": {"$gte": since}}}
    per_day = {"_id": _DAY, "messages": {"$sum": 1}, "published": _count_if("status", Status.APPROVED)}
    by_status, reactions, reports, daily, daily_reactions, fake_reports, visits = await asyncio.gather(
        _count_by(db.messages, "status"),
        db.reactions.estimated_document_count(),
        _count_by(db.reports, "status"),
        _rows(db.messages, recent, {"$group": per_day}),
        _rows(db.reactions, recent, {"$group": {"_id": _DAY, "reactions": {"$sum": 1}}}),
        db.profile_reports.count_documents({"status": ReportStatus.OPEN}),
        visitor_totals(days),
    )
    visitors, per_day_visitors, sources = visits
    messages = _fill_days(since, days, daily, ("messages", "published"))
    reacted = _fill_days(since, days, daily_reactions, ("reactions",))
    return {
        "messages": {
            "total": sum(by_status.values()),
            "published": by_status.get(Status.APPROVED, 0),
            "pending": by_status.get(Status.PENDING_REVIEW, 0),
            "rejected": by_status.get(Status.REJECTED, 0),
            "removed": by_status.get(Status.REMOVED, 0),
        },
        "reactions": reactions,
        "reports": {"total": sum(reports.values()), "open": reports.get(ReportStatus.OPEN, 0)},
        "fakeReports": fake_reports,
        "visitors": {**visitors, "sources": sources},
        "daily": [
            {**m, **r, "visitors": per_day_visitors.get(m["date"], 0)} for m, r in zip(messages, reacted, strict=True)
        ],
    }


async def _by_category(match: dict) -> list[dict]:
    rows = await _rows(
        db.moderation_logs,
        {"$match": match},
        {"$unwind": "$categories"},
        {"$group": {"_id": "$categories", "count": {"$sum": 1}}},
        {"$sort": {"count": -1, "_id": 1}},
    )
    return [{"category": row["_id"], "count": row["count"]} for row in rows]


async def get_analytics(days: int) -> dict:
    logs = db.moderation_logs
    since = _start_of_range(days)
    recent = {"createdAt": {"$gte": since}}
    automatic = {**recent, "provider": {"$nin": ["admin", "reports"]}}
    stopped = {"$in": [Status.PENDING_REVIEW, Status.REJECTED]}
    per_day = {
        "_id": _DAY,
        "approved": _count_if("decision", Status.APPROVED),
        "pending": _count_if("decision", Status.PENDING_REVIEW),
        "rejected": _count_if("decision", Status.REJECTED),
    }
    decisions, categories, reviewed, wrong, wrong_by_category, pending, providers, daily = await asyncio.gather(
        _count_by(logs, "decision", automatic),
        _by_category(automatic),
        # Messages the automatic checks stopped that a person has since looked at.
        logs.count_documents({**recent, "provider": "admin", "previousStatus": stopped}),
        logs.count_documents({**recent, "falsePositive": True}),
        _by_category({**recent, "falsePositive": True}),
        db.messages.count_documents({"status": Status.PENDING_REVIEW}),
        _count_by(logs, "provider", recent),
        _rows(logs, {"$match": automatic}, {"$group": per_day}),
    )
    counts = {row["category"]: row["count"] for row in categories}
    return {
        "days": days,
        "decisions": {
            "approved": decisions.get(Status.APPROVED, 0),
            "pending": decisions.get(Status.PENDING_REVIEW, 0),
            "rejected": decisions.get(Status.REJECTED, 0),
        },
        "spam": {
            "spam": counts.get("spam", 0),
            "duplicate": counts.get("duplicate", 0),
            "phishing": counts.get("phishing", 0),
            "maliciousLink": counts.get("malicious_link", 0),
        },
        "categories": categories,
        "falsePositives": {
            "count": wrong,
            "reviewed": reviewed,
            "rate": wrong / reviewed if reviewed else None,
            "categories": wrong_by_category,
        },
        "pendingReview": pending,
        "providers": providers,
        "daily": _fill_days(since, days, daily, ("approved", "pending", "rejected")),
    }


# --- Messages -----------------------------------------------------------------


def _to_admin(m: dict) -> dict:
    gif = None
    if m.get("gifUrl"):
        title = (m.get("gifAttribution") or {}).get("title")
        gif = {"url": m["gifUrl"], "stillUrl": m.get("gifStillUrl"), "title": title}
    return {
        "id": str(m["_id"]),
        "displayName": m["displayName"],
        "content": m["content"],
        "gif": gif,
        "photo": m.get("photo"),
        "parentId": m.get("parentId"),
        "status": m["status"],
        "moderation": m.get("moderationResult"),
        "retryAt": (m.get("moderationJob") or {}).get("nextAttemptAt"),
        "reviewedByAdmin": m.get("reviewedByAdmin", False),
        "reactionCounts": m.get("reactionCounts"),
        "reportCount": m.get("reportCount", 0),
        "createdAt": m.get("createdAt"),
        "publishedAt": m.get("publishedAt"),
    }


async def list_messages(query: AdminMessagesQuery) -> tuple[list[dict], int]:
    match: dict = {}
    if query.status:
        match["status"] = query.status
    if query.category:
        match["moderationResult.categories"] = query.category
    if query.reported:
        match["reportCount"] = {"$gt": 0}
    if query.fake:
        match["profileId"] = query.fake
    if query.q and re.fullmatch(r"[a-fA-F0-9]{24}", query.q):
        match["_id"] = ObjectId(query.q)
    elif query.q:
        pattern = {"$regex": re.escape(query.q), "$options": "i"}  # a search is text, not a pattern
        match["$or"] = [{"content": pattern}, {"displayName": pattern}]
    page = db.messages.find(match).sort("createdAt", -1).skip((query.page - 1) * query.limit).limit(query.limit)
    rows, total = await asyncio.gather(
        page.max_time_ms(8000).to_list(), db.messages.count_documents(match, maxTimeMS=8000)
    )
    return [_to_admin(m) for m in rows], total


async def get_photo(message_id: ObjectId) -> bytes:
    photo = await db.photos.find_one({"_id": message_id})
    if not photo:
        raise not_found("That photo no longer exists.")
    return bytes(photo["data"])


async def set_message_status(message_id: ObjectId, status: str, admin: Admin, note: str | None = None) -> dict:
    current = await db.messages.find_one({"_id": message_id})
    if not current:
        raise not_found("That message no longer exists.")
    before = current["status"]
    if status == Status.REMOVED and before not in (Status.APPROVED, Status.PENDING_REVIEW):
        raise AppError(409, "INVALID_TRANSITION", "Only a published or pending message can be removed.")

    approving = status == Status.APPROVED
    changes = {"status": status, "reviewedByAdmin": True, "updatedAt": now()}
    unset = {"moderationJob": 1}
    if approving:
        unset["expiresAt"] = 1
        if not current.get("publishedAt"):
            changes["publishedAt"] = now()
    else:
        changes["expiresAt"] = days_from_now(settings.retention_rejected_days)
    saved = await db.messages.find_one_and_update(
        {"_id": message_id, "status": before},  # no match if another administrator acted first
        {"$set": changes, "$unset": unset},
        return_document=ReturnDocument.AFTER,
    )
    if not saved:
        raise AppError(409, "CONFLICT", "Someone else just changed this message. Refresh and try again.")

    categories = (current.get("moderationResult") or {}).get("categories") or []
    # Waiting because the AI was down, or because visitors reported it, is not a wrong call by the checks.
    blamed = set(categories) - {"moderation_unavailable", "reported", "self_harm", "photo", "sensitive_thread"}
    stopped_by_checks = before == Status.REJECTED or (before == Status.PENDING_REVIEW and bool(blamed))
    await log_decision(
        message_id,
        status,
        before,
        "admin",
        categories=categories,
        reason=note,
        falsePositive=approving and stopped_by_checks and not current.get("reviewedByAdmin"),
        reviewedBy=admin.id,
    )
    if approving or before == Status.APPROVED:
        await invalidate_feed()
    if approving:
        await notify_comment(saved)
    return _to_admin(saved)


# --- Reports ------------------------------------------------------------------


async def list_reports(query: AdminReportsQuery) -> tuple[list[dict], int]:
    match = {key: value for key, value in (("status", query.status), ("reason", query.reason)) if value}
    skip = (query.page - 1) * query.limit
    rows, total = await asyncio.gather(
        db.reports.find(match).sort("createdAt", -1).skip(skip).limit(query.limit).to_list(),
        db.reports.count_documents(match),
    )
    found = db.messages.find({"_id": {"$in": [r["messageId"] for r in rows]}})
    messages = {m["_id"]: _to_admin(m) async for m in found}
    items = [
        {
            "id": str(r["_id"]),
            "reason": r["reason"],
            "status": r["status"],
            "createdAt": r["createdAt"],
            "reviewedAt": r.get("reviewedAt"),
            "message": messages.get(r["messageId"]),  # None once retention has deleted it
        }
        for r in rows
    ]
    return items, total


async def update_report(report_id: ObjectId, status: str, message_status: str | None, admin: Admin) -> dict:
    report = await db.reports.find_one({"_id": report_id})
    if not report:
        raise not_found("That report no longer exists.")
    match: dict = {"_id": report_id}
    if message_status:
        message = await db.messages.find_one({"_id": report["messageId"]}, ["status"])
        if message and message["status"] != message_status:
            await set_message_status(report["messageId"], message_status, admin)
        # Acting on the message answers every open report about it.
        match = {"messageId": report["messageId"], "status": ReportStatus.OPEN}
    changes = {
        "status": status,
        "reviewedAt": now(),
        "reviewedBy": admin.id,
        "expiresAt": days_from_now(settings.retention_log_days),
    }
    closed = await db.reports.update_many(match, {"$set": changes})
    return {"id": str(report_id), "status": status, "closed": closed.modified_count}


# --- Fakes --------------------------------------------------------------------


async def list_fakes(query: AdminFakesQuery) -> tuple[list[dict], int]:
    """Everyone, the newest first. Their chats, votes and guesses stay out of it."""
    match: dict = {"status": query.status} if query.status else {}
    if query.q:
        match["usernameKey"] = {"$regex": re.escape(username_key(query.q))}
    page = db.profiles.find(match).sort("_id", -1).skip((query.page - 1) * query.limit).limit(query.limit)
    rows, total = await asyncio.gather(page.to_list(), db.profiles.count_documents(match))
    ids = {"$in": [p["_id"] for p in rows]}
    messages, followers, reports = await asyncio.gather(
        _count_by(db.messages, "profileId", {"profileId": ids}),
        _count_by(db.follows, "followedId", {"followedId": ids}),
        _count_by(db.profile_reports, "profileId", {"profileId": ids, "status": ReportStatus.OPEN}),
    )
    items = [
        {
            **to_public_fake(p),
            "status": p["status"],
            "seenAt": p["seenAt"],
            "messages": messages.get(p["_id"], 0),
            "followers": followers.get(p["_id"], 0),
            "openReports": reports.get(p["_id"], 0),
        }
        for p in rows
    ]
    return items, total


async def list_fake_reports(query: FakeReportsQuery) -> tuple[list[dict], int]:
    match = {"status": query.status} if query.status else {}
    cursor = db.profile_reports.find(match).sort("createdAt", -1)
    rows = await cursor.skip((query.page - 1) * query.limit).limit(query.limit).to_list()
    found = {p["_id"]: p async for p in db.profiles.find({"_id": {"$in": [r["profileId"] for r in rows]}})}
    items = []
    for r in rows:
        fake = found.get(r["profileId"])  # None once they have deleted themselves
        items.append(
            {
                "id": str(r["_id"]),
                "reason": r["reason"],
                "status": r["status"],
                "createdAt": r["createdAt"],
                "excerpt": r.get("excerpt"),
                "fake": fake and {**to_public_fake(fake), "status": fake["status"]},
            }
        )
    return items, await db.profile_reports.count_documents(match)


async def decide_fake(report_id: ObjectId, ban: bool, admin: Admin) -> dict:
    report = await db.profile_reports.find_one({"_id": report_id})
    if not report:
        raise not_found("That report no longer exists.")
    closed = await _set_banned(report["profileId"], ban, admin)
    return {"id": str(report_id), "status": closed}


async def set_fake_banned(profile_id: ObjectId, ban: bool, admin: Admin) -> dict:
    if not await db.profiles.find_one({"_id": profile_id}, ["_id"]):
        raise not_found("That fake has since been deleted.")
    await _set_banned(profile_id, ban, admin)
    return {"id": str(profile_id), "status": ProfileStatus.BANNED if ban else ProfileStatus.ACTIVE}


async def _set_banned(who: ObjectId, ban: bool, admin: Admin) -> ReportStatus:
    """Bans someone, or lets them carry on. Either way it answers every open report about them."""
    status = ProfileStatus.BANNED if ban else ProfileStatus.ACTIVE
    await db.profiles.update_one({"_id": who}, {"$set": {"status": status, "reviewedByAdmin": True}})
    if ban:
        await db.profiles.update_one({"_id": who}, {"$set": {"photo": None}})
        await db.faces.delete_many({"profileId": who})
        await db.profile_sessions.delete_many({"profileId": who})
        shown = {"profileId": who, "status": {"$in": [Status.APPROVED, Status.PENDING_REVIEW]}}
        removed = {"status": Status.REMOVED, "expiresAt": days_from_now(settings.retention_rejected_days)}
        await db.messages.update_many(shown, {"$set": removed, "$unset": {"moderationJob": 1}})
    closed = ReportStatus.RESOLVED if ban else ReportStatus.DISMISSED
    answer = {
        "status": closed,
        "reviewedAt": now(),
        "reviewedBy": admin.id,
        "expiresAt": days_from_now(settings.retention_log_days),
    }
    await db.profile_reports.update_many({"profileId": who, "status": ReportStatus.OPEN}, {"$set": answer})
    await invalidate_feed()
    return closed
