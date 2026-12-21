"""How many people open GoFake each day. Only the daily total is kept: no address, no identifier.

The browser remembers the day it was last counted, and says so once a day.
"""

from datetime import timedelta

from ..clock import now
from ..database import db


def _day(offset: int = 0) -> str:
    return f"{now() - timedelta(days=offset):%Y-%m-%d}"


async def count_visit() -> None:
    await db.visits.update_one({"_id": _day()}, {"$inc": {"visitors": 1}}, upsert=True)


async def visitor_totals(days: int) -> tuple[dict, dict[str, int]]:
    """Today, the last 7 and 30 days, all time, and the count for each of the last `days` days (UTC)."""
    recent = {row["_id"]: row["visitors"] async for row in db.visits.find({"_id": {"$gte": _day(max(days, 30) - 1)}})}
    everything = await (await db.visits.aggregate([{"$group": {"_id": None, "n": {"$sum": "$visitors"}}}])).to_list()

    def last(n: int) -> int:
        return sum(recent.get(_day(i), 0) for i in range(n))

    totals = {"today": last(1), "week": last(7), "month": last(30), "total": everything[0]["n"] if everything else 0}
    return totals, recent
