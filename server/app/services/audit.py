from ..clock import days_from_now, now
from ..config import settings
from ..database import db
from .admin_auth import Admin


async def audit(admin: Admin, action: str, target: tuple[str, object] | None = None, details: dict | None = None):
    entry = {
        "adminId": admin.id,
        "adminEmail": admin.email,  # kept so the record stays readable if the admin is deleted
        "action": action,
        "createdAt": now(),
        "expiresAt": days_from_now(settings.retention_audit_days),
    }
    if target:
        entry |= {"targetType": target[0], "targetId": str(target[1])}
    if details:
        entry["details"] = details
    await db.audit_logs.insert_one(entry)


async def list_audit(page: int, limit: int) -> tuple[list[dict], int]:
    cursor = db.audit_logs.find().sort("createdAt", -1).skip((page - 1) * limit).limit(limit)
    return await cursor.to_list(), await db.audit_logs.estimated_document_count()
