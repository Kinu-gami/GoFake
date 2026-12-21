from bson import ObjectId
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from ..clock import now
from ..config import settings
from ..constants import ReportStatus, Status
from ..database import db
from ..errors import AppError, not_found
from .feed import GONE, invalidate_feed
from .messages import log_decision


async def report_message(message_id: ObjectId, reporter_hash: str, reason: str) -> None:
    if not await db.messages.find_one({"_id": message_id, "status": Status.APPROVED}, ["_id"]):
        raise not_found(GONE)
    try:
        await db.reports.insert_one(
            {
                "messageId": message_id,
                "reason": reason,
                "anonymousReporterHash": reporter_hash,
                "status": ReportStatus.OPEN,
                "createdAt": now(),
            }
        )
    except DuplicateKeyError:
        raise AppError(409, "ALREADY_REPORTED", "You've already reported this message. Thank you.") from None
    message = await db.messages.find_one_and_update(
        {"_id": message_id}, {"$inc": {"reportCount": 1}}, return_document=ReturnDocument.AFTER
    )

    # Enough separate reports hide a message until a person looks at it. Messages that an
    # administrator already approved are exempt, so a group cannot silence someone by reporting.
    if not message or message["reportCount"] < settings.report_auto_hide_threshold:
        return
    hidden = await db.messages.find_one_and_update(
        {"_id": message_id, "status": Status.APPROVED, "reviewedByAdmin": False},
        {"$set": {"status": Status.PENDING_REVIEW, "moderationResult.categories": ["reported"]}},
    )
    if hidden:
        await log_decision(message_id, Status.PENDING_REVIEW, Status.APPROVED, "reports", categories=["reported"])
        await invalidate_feed()
