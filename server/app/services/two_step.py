"""The second sign-in step: 6-digit codes from a phone app (TOTP, RFC 6238), and recovery codes.

The phone's key is derived from SESSION_SECRET and a random value in the database, and never
stored. A copy of the database alone is therefore not enough to make codes.
"""

import base64
import hashlib
import hmac
import re
import secrets
import time
from urllib.parse import quote

import segno
from bson import ObjectId

from ..cache import RateLimit
from ..clock import now
from ..config import settings
from ..database import db
from ..errors import AppError, bad_request
from ..security import keyed_hash, verify_password

_STEP = 30  # seconds each code lasts
_RECOVERY_CODES = 8
# Codes are short, so guesses are limited per administrator, whatever address they come from.
_guesses = RateLimit("two-step", 6, 900)


def _key(seed: str) -> bytes:
    return hmac.new(settings.session_secret.encode(), f"two-step:{seed}".encode(), hashlib.sha256).digest()[:20]


def code_at(key: bytes, step: int) -> str:
    digest = hmac.new(key, step.to_bytes(8), hashlib.sha1).digest()
    offset = digest[-1] & 15
    return f"{(int.from_bytes(digest[offset : offset + 4]) & 0x7FFFFFFF) % 1_000_000:06}"


def _matching_step(seed: str, code: str) -> int | None:
    """One step either side, for phones whose clock is slightly off."""
    current, key = int(time.time()) // _STEP, _key(seed)
    steps = (current, current - 1, current + 1)
    return next((step for step in steps if hmac.compare_digest(code_at(key, step), code)), None)


def _clocks_differ(seed: str, code: str) -> bool:
    """Whether the code belongs to another moment within ten minutes. Only explains a refusal."""
    current, key = int(time.time()) // _STEP, _key(seed)
    return any(hmac.compare_digest(code_at(key, current + off), code) for off in range(-20, 21))


def _recovery_hash(admin_id: ObjectId, code: str) -> str:
    return keyed_hash(f"recovery:{admin_id}", re.sub(r"[^a-z2-7]", "", code.lower()))


def is_on(admin: dict) -> bool:
    return bool(admin.get("twoStep", {}).get("enabledAt"))


def wrong_code() -> AppError:
    return bad_request("CODE_INVALID", "That code didn't work. Wait for the next one on your phone and try again.")


async def use_code(admin: dict, code: str) -> bool:
    """Accepts each phone code and each recovery code once, even when two requests race."""
    await _guesses.consume(str(admin["_id"]))
    same = {"_id": admin["_id"], "twoStep.seed": admin["twoStep"]["seed"]}
    digits = re.sub(r"\s", "", code)
    if re.fullmatch(r"[0-9]{6}", digits):
        step = _matching_step(admin["twoStep"]["seed"], digits)
        if step is None:
            return False
        unused = {**same, "twoStep.lastStep": {"$lt": step}}
        result = await db.admins.update_one(unused, {"$set": {"twoStep.lastStep": step}})
    else:
        hashed = _recovery_hash(admin["_id"], code)
        result = await db.admins.update_one(
            {**same, "twoStep.recovery": hashed}, {"$pull": {"twoStep.recovery": hashed}}
        )
    return result.modified_count == 1


async def _confirm_password(admin_id: ObjectId, password: str) -> dict:
    await _guesses.consume(f"password:{admin_id}")
    admin = await db.admins.find_one({"_id": admin_id})
    if not admin or not await verify_password(admin["passwordHash"], password):
        raise bad_request("INVALID_PASSWORD", "That password is not right.")
    return admin


async def begin(admin_id: ObjectId, password: str) -> dict:
    """Nothing changes for signing in until enable() has seen a working code."""
    admin = await _confirm_password(admin_id, password)
    if is_on(admin):
        raise AppError(409, "TWO_STEP_ON", "Phone codes are already on.")
    seed = secrets.token_hex(16)
    await db.admins.update_one(
        {"_id": admin_id, "twoStep.enabledAt": {"$exists": False}}, {"$set": {"twoStep": {"seed": seed}}}
    )
    key = base64.b32encode(_key(seed)).decode()
    uri = f"otpauth://totp/GoFake:{quote(admin['email'], safe='')}?secret={key}&issuer=GoFake"
    return {"key": key, "qr": segno.make(uri, error="m").svg_data_uri(scale=5, border=4, light="#fff")}


async def enable(admin_id: ObjectId, code: str, session_hash: str) -> list[str]:
    await _guesses.consume(str(admin_id))
    admin = await db.admins.find_one({"_id": admin_id})
    if is_on(admin):
        raise AppError(409, "TWO_STEP_ON", "Phone codes are already on.")
    if not admin.get("twoStep"):
        raise bad_request("TWO_STEP_NOT_STARTED", "Start the setup again.")
    seed = admin["twoStep"]["seed"]
    digits = re.sub(r"\s", "", code)
    step = _matching_step(seed, digits)
    if step is None:
        if _clocks_differ(seed, digits):
            raise bad_request(
                "CLOCK_WRONG",
                "The code is right, but this server's clock and your phone's disagree. "
                "Set both to the correct time, then try a new code.",
            )
        raise wrong_code()
    raw = [base64.b32encode(secrets.token_bytes(10)).decode().lower()[:12] for _ in range(_RECOVERY_CODES)]
    two_step = {
        "seed": seed,
        "enabledAt": now(),
        "lastStep": step,
        "recovery": [_recovery_hash(admin_id, value) for value in raw],
    }
    waiting = {"_id": admin_id, "twoStep.seed": seed, "twoStep.enabledAt": {"$exists": False}}
    if not (await db.admins.update_one(waiting, {"$set": {"twoStep": two_step}})).modified_count:
        raise AppError(409, "TWO_STEP_ON", "This was changed somewhere else. Reload the page.")
    # Anyone who got in with the password alone is signed out.
    await db.admin_sessions.delete_many({"adminId": admin_id, "tokenHash": {"$ne": session_hash}})
    return ["-".join((value[:4], value[4:8], value[8:])) for value in raw]


async def disable(admin_id: ObjectId, password: str, code: str) -> None:
    admin = await _confirm_password(admin_id, password)
    if not is_on(admin):
        return
    if not await use_code(admin, code):
        raise wrong_code()
    await db.admins.update_one({"_id": admin_id}, {"$unset": {"twoStep": ""}})
