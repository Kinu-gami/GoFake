"""Fake of the week. Each fake has one vote a week, and last week's winner wears the crown."""

import asyncio
from datetime import UTC, datetime, timedelta

from bson import ObjectId
from pymongo.errors import DuplicateKeyError

from ..clock import days_from_now, iso, last_week, now, week_of
from ..constants import ProfileStatus
from ..database import db
from ..errors import AppError, bad_request
from .feed import to_author
from .notices import notify
from .profiles import find_profile, is_blocked


def _next_monday() -> datetime:
    today = datetime.combine(now().date(), datetime.min.time(), UTC)
    return today + timedelta(days=7 - today.weekday())


async def _standings(week: str, limit: int) -> list[dict]:
    """Most votes first. If two have the same number, whoever got there first is ahead."""
    rows = await db.votes.aggregate(
        [
            {"$match": {"week": week}},
            {"$group": {"_id": "$forId", "votes": {"$sum": 1}, "last": {"$max": "$at"}}},
            {"$sort": {"votes": -1, "last": 1, "_id": 1}},
            {
                "$lookup": {
                    "from": "profiles",
                    "localField": "_id",
                    "foreignField": "_id",
                    "pipeline": [{"$match": {"status": ProfileStatus.ACTIVE}}],
                    "as": "profile",
                }
            },
            {"$unwind": "$profile"},
            {"$limit": limit},
        ]
    )
    return [row async for row in rows]


async def get_winner() -> dict | None:
    """Last week's winner: { profile, votes }. Worked out once, the first time anyone asks."""
    week = last_week()
    winner = await db.winners.find_one({"_id": week})
    if not winner:
        top = next(iter(await _standings(week, 1)), None)
        winner = {"_id": week, "profileId": top and top["_id"], "votes": top["votes"] if top else 0}
        try:
            await db.winners.insert_one(winner)
            if top:
                await db.profiles.update_one({"_id": top["_id"]}, {"$set": {"crownWeek": week}})
                await notify(top["_id"], "crown", week)
        except DuplicateKeyError:
            winner = await db.winners.find_one({"_id": week})
    if not winner["profileId"]:
        return None
    profile = await db.profiles.find_one({"_id": winner["profileId"], "status": ProfileStatus.ACTIVE})
    return profile and {"profile": profile, "votes": winner["votes"]}


async def crown_winner() -> int:
    """A job, so that the winner hears about it even if nobody looks."""
    return 0 if await db.winners.find_one({"_id": last_week()}) else int(bool(await get_winner()))


def _vote_id(me: dict) -> str:
    return f"{week_of(now())}:{me['_id']}"


async def get_vote(me: dict | None) -> ObjectId | None:
    vote = await db.votes.find_one({"_id": _vote_id(me)}) if me else None
    return vote and vote["forId"]


async def get_crown(me: dict | None) -> dict:
    winner, vote, leaders = await asyncio.gather(get_winner(), get_vote(me), _standings(week_of(now()), 3))
    return {
        "winner": winner and {**to_author(winner["profile"]), "votes": winner["votes"]},
        "leaders": [{**to_author(r["profile"]), "votes": r["votes"]} for r in leaders],
        "myVote": vote and str(vote),
        "endsAt": iso(_next_monday()),
    }


async def vote(me: dict, username: str) -> None:
    """A second vote in the same week replaces the first."""
    them = await find_profile(username, me)
    if them["_id"] == me["_id"]:
        raise bad_request("THAT_IS_YOU", "You can't vote for yourself. Everyone tries.")
    if await is_blocked(me["_id"], them["_id"]):
        raise AppError(409, "YOU_BLOCKED_THEM", "You blocked them. Unblock them first.")
    choice = {"week": week_of(now()), "voterId": me["_id"], "forId": them["_id"], "at": now()}
    await db.votes.update_one({"_id": _vote_id(me)}, {"$set": {**choice, "expiresAt": days_from_now(30)}}, upsert=True)


async def unvote(me: dict, username: str) -> None:
    them = await find_profile(username, me)
    await db.votes.delete_one({"_id": _vote_id(me), "forId": them["_id"]})
