from datetime import timedelta
from typing import NamedTuple

from bson import ObjectId

from ..clock import now
from ..config import settings
from ..constants import Role
from ..database import db
from ..errors import AppError
from ..security import keyed_hash, random_token, verify_password
from . import two_step


class Admin(NamedTuple):
    id: ObjectId
    email: str
    role: str
    two_step: bool = False

    def public(self) -> dict:
        return {"id": str(self.id), "email": self.email, "role": self.role, "twoStep": self.two_step}

    @property
    def is_full(self) -> bool:
        return self.role == Role.ADMIN


def _admin(found: dict) -> Admin:
    return Admin(found["_id"], found["email"], found["role"], two_step.is_on(found))


def session_hash(token: str) -> str:
    return keyed_hash("admin-session", token)


async def login(email: str, password: str, code: str | None = None) -> tuple[str, Admin]:
    found = await db.admins.find_one({"email": email})
    if not await verify_password(found and found["passwordHash"], password):
        raise AppError(401, "INVALID_CREDENTIALS", "That email and password do not match.")
    # Asked for only after the right password, so it never reveals which emails exist.
    if two_step.is_on(found):
        if not code:
            raise AppError(401, "CODE_REQUIRED", "Enter the code from your phone.")
        if not await two_step.use_code(found, code):
            raise two_step.wrong_code()
    token = random_token()
    # Sessions live on the server so that signing out, or deleting an admin, takes effect at once.
    await db.admin_sessions.insert_one(
        {
            "tokenHash": session_hash(token),
            "adminId": found["_id"],
            "expiresAt": now() + timedelta(hours=settings.admin_session_hours),
        }
    )
    await db.admins.update_one({"_id": found["_id"]}, {"$set": {"lastLoginAt": now()}})
    return token, _admin(found)


async def resolve_session(token: str | None) -> Admin | None:
    if not token or len(token) != 43:
        return None
    session = await db.admin_sessions.find_one(
        # MongoDB's own expiry may lag by a minute.
        {"tokenHash": session_hash(token), "expiresAt": {"$gt": now()}}
    )
    found = session and await db.admins.find_one({"_id": session["adminId"]}, ["email", "role", "twoStep.enabledAt"])
    return _admin(found) if found else None


async def logout(token: str) -> None:
    await db.admin_sessions.delete_one({"tokenHash": session_hash(token)})
