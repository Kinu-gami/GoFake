"""Creates an administrator, or resets an existing one's password and role.

A reset also turns off phone codes, for someone who lost both the phone and the recovery codes.

npm run admin:create                                    asks for everything
ADMIN_EMAIL, ADMIN_PASSWORD, ADMIN_ROLE in the environment    asks for nothing
"""

import asyncio
import getpass
import os
import re
import sys
from collections.abc import Callable
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from pymongo.errors import PyMongoError

from app.clock import now
from app.constants import Role
from app.database import db
from app.security import hash_password

ROLES = [role.value for role in Role]


def obtain(variable: str, ask: Callable[[], str], check: Callable[[str], str | None], default: str = "") -> str:
    """Takes the value from the environment, or asks until the answer is valid."""
    given = os.environ.get(variable)
    while True:
        value = given or ask().strip() or default
        problem = check(value)
        if not problem:
            return value
        print(problem, file=sys.stderr)
        if given:
            sys.exit(1)


def check_email(value: str) -> str | None:
    valid = len(value) <= 254 and re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", value)
    return None if valid else "That email address is not valid. Try again."


def check_password(value: str) -> str | None:
    if len(value) < 12:
        return f"The password needs at least 12 characters; that was {len(value)}. Try again."
    return "The password can be up to 200 characters. Try again." if len(value) > 200 else None


def check_role(value: str) -> str | None:
    return None if value in ROLES else f"Type {' or '.join(ROLES)}."


async def save(email: str, password: str, role: str) -> None:
    await db.connect()
    fields = {"passwordHash": await hash_password(password), "role": role, "updatedAt": now()}
    admin = await db.admins.find_one_and_update(
        {"email": email},
        {"$set": fields, "$unset": {"twoStep": ""}, "$setOnInsert": {"createdAt": now()}},
        upsert=True,
        return_document=True,
    )
    await db.admin_sessions.delete_many({"adminId": admin["_id"]})  # a password reset signs out everywhere
    await db.close()


def main() -> None:
    email = obtain("ADMIN_EMAIL", lambda: input("Email: "), check_email).lower()
    hidden = "Password (12+ characters, hidden while you type): "
    password = obtain("ADMIN_PASSWORD", lambda: getpass.getpass(hidden), check_password)
    role = obtain(
        "ADMIN_ROLE", lambda: input(f"Role, {' or '.join(ROLES)} [press Enter for admin]: "), check_role, Role.ADMIN
    )
    try:
        asyncio.run(save(email, password, role))
    except PyMongoError as error:
        sys.exit(f"Could not reach MongoDB ({type(error).__name__}). Check that it is running. Nothing was saved.")
    print(f"Saved {role}: {email}")


if __name__ == "__main__":
    try:
        main()
    except (KeyboardInterrupt, EOFError):
        sys.exit("\nCancelled. Nothing was saved.")
