import asyncio
import hashlib
import hmac
import secrets

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError

from .clock import now
from .config import settings

# OWASP's recommended argon2id parameters.
_hasher = PasswordHasher(memory_cost=19_456, time_cost=2, parallelism=1)
# Checked when an email is unknown, so both cases take the same time to answer.
_DUMMY_HASH = _hasher.hash(secrets.token_urlsafe(32))


def random_token() -> str:
    return secrets.token_urlsafe(32)


def keyed_hash(purpose: str, value: str) -> str:
    """Keyed, so a leaked database cannot be matched against guessed values.

    `purpose` keeps hashes from different uses from being comparable with each other.
    """
    return hmac.new(settings.session_secret.encode(), f"{purpose}:{value}".encode(), hashlib.sha256).hexdigest()


def ip_key(ip: str) -> str:
    """The day is part of the input, so an address cannot be followed from one day to the next."""
    return keyed_hash(f"ip:{now():%Y-%m-%d}", ip)[:32]


# Hashing is deliberately slow, so it runs in a thread and other requests carry on.
async def hash_password(password: str) -> str:
    return await asyncio.to_thread(_hasher.hash, password)


async def verify_password(stored: str | None, password: str) -> bool:
    def check() -> bool:
        try:
            return _hasher.verify(stored or _DUMMY_HASH, password) and stored is not None
        except (VerificationError, InvalidHashError):
            return False

    return await asyncio.to_thread(check)
