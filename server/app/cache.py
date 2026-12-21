"""A small cache and the rate limits, on Redis or on process memory.

Redis is optional in development and required in production (config.py). An outage never
fails a request: cache reads miss, and each instance limits from its own memory.
"""

import contextlib
import json
import logging
import math
import time
from collections.abc import Awaitable, Callable
from typing import Any

from redis.asyncio import Redis
from redis.exceptions import RedisError

from .config import settings
from .errors import AppError
from .logs import log
from .security import ip_key

PREFIX = "relief:"
_MAX_ENTRIES = 2000
_PAUSE = 3  # seconds to leave Redis alone after a failure, so requests do not queue on it
_HIT = """
local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
return {count, redis.call('PTTL', KEYS[1])}
"""


class _RedisDown(Exception):
    pass


class Store:
    def __init__(self) -> None:
        self.redis: Redis | None = None
        self._down_until = 0.0
        self._values: dict[str, tuple[str, float]] = {}
        self._hits: dict[str, tuple[int, float]] = {}

    async def connect(self) -> None:
        if settings.redis_url:
            self.redis = Redis.from_url(
                settings.redis_url, decode_responses=True, socket_timeout=2, socket_connect_timeout=3
            )
            try:
                await self._call(self.redis.ping())
                log(logging.INFO, "Redis connected")
            except _RedisDown:
                pass

    async def close(self) -> None:
        if self.redis:
            await self.redis.aclose()

    def ready(self) -> bool:
        return self.redis is None or time.monotonic() >= self._down_until

    async def _call(self, command: Awaitable) -> Any:
        if time.monotonic() < self._down_until:
            if hasattr(command, "close"):
                command.close()
            raise _RedisDown
        try:
            return await command
        except (RedisError, OSError, TimeoutError) as error:
            self._down_until = time.monotonic() + _PAUSE
            log(logging.ERROR, "Redis is not reachable; using this instance's memory", reason=type(error).__name__)
            raise _RedisDown from None

    # --- Cache ---------------------------------------------------------------

    async def get_json(self, key: str) -> Any:
        if self.redis:
            try:
                raw = await self._call(self.redis.get(PREFIX + key))
            except _RedisDown:
                return None
        else:
            value, expires = self._values.get(key, (None, 0))
            raw = value if expires > time.monotonic() else None
        return None if raw is None else json.loads(raw)

    async def set_json(self, key: str, value: Any, seconds: int) -> None:
        if seconds <= 0:
            return
        raw = json.dumps(value, ensure_ascii=False)
        if self.redis:
            with contextlib.suppress(_RedisDown):
                await self._call(self.redis.set(PREFIX + key, raw, ex=seconds))
        else:
            self._remember(key, raw, seconds)

    def _remember(self, key: str, raw: str, seconds: int) -> None:
        if len(self._values) >= _MAX_ENTRIES:
            self._values.pop(next(iter(self._values)))
        self._values[key] = (raw, time.monotonic() + seconds)

    async def claim(self, key: str, seconds: int) -> bool:
        """True if the key was free. If the cache is down the caller proceeds as if it was."""
        if self.redis:
            try:
                return bool(await self._call(self.redis.set(PREFIX + key, "1", ex=seconds, nx=True)))
            except _RedisDown:
                return True
        if self._values.get(key, ("", 0))[1] > time.monotonic():
            return False
        self._remember(key, "1", seconds)
        return True

    async def delete(self, key: str) -> None:
        self._values.pop(key, None)
        if self.redis:
            with contextlib.suppress(_RedisDown):
                await self._call(self.redis.delete(PREFIX + key))

    async def get_or_set(self, key: str, seconds: int, load: Callable[[], Awaitable[Any]]) -> Any:
        cached = await self.get_json(key)
        if cached is not None:
            return cached
        value = await load()
        await self.set_json(key, value, seconds)
        return value

    # --- Rate limits ---------------------------------------------------------

    async def hit(self, key: str, seconds: int) -> tuple[int, float]:
        """Counts one use. Returns the uses in this window and the seconds until it ends."""
        if self.redis:
            try:
                count, left = await self._call(self.redis.eval(_HIT, 1, f"{PREFIX}rl:{key}", seconds * 1000))
                return count, max(left, 0) / 1000
            except _RedisDown:
                pass
        current = time.monotonic()
        if len(self._hits) >= 10_000:
            self._hits = {k: v for k, v in self._hits.items() if v[1] > current}
        count, ends = self._hits.get(key, (0, 0.0))
        if ends <= current:
            count, ends = 0, current + seconds
        self._hits[key] = (count + 1, ends)
        return count + 1, ends - current

    def clear_memory(self) -> None:
        self._values.clear()
        self._hits.clear()


store = Store()


class RateLimit:
    def __init__(self, name: str, points: int, seconds: int):
        self.name, self.points, self.seconds = name, points, seconds

    async def consume(self, key: str) -> int:
        """Returns the uses left, or raises RATE_LIMITED."""
        allowed = max(1, round(self.points * settings.rate_limit_multiplier))
        count, left = await store.hit(f"{self.name}:{key}", self.seconds)
        if count <= allowed:
            return allowed - count
        seconds = max(1, math.ceil(left))
        wait = f"{seconds} seconds" if seconds < 90 else f"{math.ceil(seconds / 60)} minutes"
        raise AppError(
            429,
            "RATE_LIMITED",
            f"You're going a little fast. Try again in {wait}.",
            headers={"Retry-After": str(seconds)},
        )

    async def consume_address(self, ip: str) -> int:
        """The address is hashed with a key that changes daily and is never stored elsewhere."""
        return await self.consume(ip_key(ip))
