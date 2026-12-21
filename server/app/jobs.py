"""Background work that runs inside the API process."""

import asyncio
import contextlib
import logging
import time
from collections.abc import Awaitable, Callable
from datetime import timedelta
from typing import NamedTuple

from .cache import store
from .clock import now
from .logs import log
from .monitoring import capture_error
from .services import crown, reactions
from .services.messages import claim_due_message, delete_orphans, run_moderation


async def process_moderation_queue(maximum: int = 25) -> int:
    """Retries messages whose moderation failed or was interrupted. The queue is the collection itself."""
    for processed in range(maximum):
        message = await claim_due_message()
        if not message:
            return processed
        await run_moderation(message)
    return maximum


class Job(NamedTuple):
    name: str
    every: int  # seconds
    run: Callable[[], Awaitable[int]]
    locked: bool = True  # one instance per interval is enough


JOBS = [
    # Every instance may run this: claiming a message is atomic.
    Job("moderation-retry", 15, process_moderation_queue, locked=False),
    Job("reaction-counts", 15 * 60, lambda: reactions.reconcile_counts(now() - timedelta(minutes=20))),
    Job("orphaned-reactions", 6 * 3600, reactions.delete_orphans),
    Job("crown", 600, crown.crown_winner),
    Job("orphaned-comments-and-photos", 6 * 3600, delete_orphans),
]


async def _run(job: Job, locked: bool) -> None:
    try:
        if locked and not await store.claim(f"job:{job.name}", job.every - 5):
            return
        if count := await job.run():
            log(logging.INFO, "Background job finished", job=job.name, count=count)
    except Exception as error:
        log(logging.ERROR, "Background job failed", job=job.name, exc_info=error)
        capture_error(error, job=job.name)


async def _loop(job: Job, stop: asyncio.Event) -> None:
    while True:
        with contextlib.suppress(TimeoutError):
            await asyncio.wait_for(stop.wait(), job.every)
        if stop.is_set():
            return
        await _run(job, job.locked)


_next_try: dict[str, float] = {}
_taking_turn = asyncio.Lock()


async def run_due_jobs() -> None:
    """Where nothing runs between requests (Vercel), each request may take a turn after it has answered.

    Each instance asks for a job at most once per interval, and the shared claim lets one of them run it.
    """
    if _taking_turn.locked():
        return
    async with _taking_turn:
        for job in JOBS:
            if _next_try.get(job.name, 0) > time.monotonic():
                continue
            _next_try[job.name] = time.monotonic() + job.every
            with contextlib.suppress(TimeoutError):
                await asyncio.wait_for(_run(job, locked=True), 20)


@contextlib.asynccontextmanager
async def running_jobs():
    stop = asyncio.Event()
    tasks = [asyncio.create_task(_loop(job, stop)) for job in JOBS]
    try:
        yield
    finally:
        stop.set()  # a job that is in the middle of something finishes first
        await asyncio.gather(*tasks)
