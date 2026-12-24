from datetime import date
from typing import Annotated

from bson import ObjectId
from fastapi import APIRouter, Depends, Query, Request
from starlette.responses import Response

from ..cache import RateLimit
from ..clock import now
from ..config import settings
from ..constants import Status
from ..database import db
from ..errors import AppError, not_found
from ..gifs import ATTRIBUTION, search_gifs
from ..http import client_ip, ensure_session, limited, ok, read_session
from ..questions import question_for
from ..schemas import (
    CreateMessage,
    CreateReport,
    CursorQuery,
    EditMessage,
    FeedQuery,
    GifQuery,
    Guess,
    Id,
    React,
    Visit,
)
from ..services.ads import get_public_ads
from ..services.captcha import verify_captcha
from ..services.feed import get_authors, get_comments, get_feed, get_photo, get_public_message, reveal, to_public
from ..services.games import guess
from ..services.messages import create_message, delete_message, edit_message
from ..services.reactions import clear_reaction, set_reaction
from ..services.reports import report_message
from ..services.visits import count_visit
from .people import Me, Myself, Viewer, require_active

router = APIRouter(prefix="/api")
Session = Annotated[str | None, Depends(read_session)]
read = Depends(limited("read", 240, 60))
visit = Depends(limited("visit", 6, 86_400))  # a browser says so once a day; a few more for shared addresses
react = Depends(limited("react", 60, 60))
report = Depends(limited("report", 10, 600))
gifs = Depends(limited("gifs", 40, 60))


# Limits on posting. Address limits are looser because schools, offices and mobile networks
# share one address. Past the fifth post in ten minutes a CAPTCHA is asked for, if configured.
# Comments are shorter and come faster, so they have their own, looser limits.
class _PostingLimits:
    def __init__(self, name: str, session: int, address: int, daily: int, captcha_after: int):
        self.session = RateLimit(f"{name}:session", session, 600)
        self.address = RateLimit(f"{name}:ip", address, 600)
        self.daily = RateLimit(f"{name}:ip:day", daily, 86_400)
        self.before_captcha = RateLimit(f"{name}:captcha", captcha_after, 600)

    async def check(self, ip: str, session_hash: str, captcha_token: str | None) -> None:
        await self.session.consume(session_hash)
        await self.address.consume_address(ip)
        await self.daily.consume_address(ip)
        if settings.captcha_enabled:
            try:
                await self.before_captcha.consume_address(ip)
            except AppError:
                await verify_captcha(captcha_token)


_messages = _PostingLimits("post", session=8, address=20, daily=100, captcha_after=5)
_edits = RateLimit("edit", 20, 600)  # each is checked like something new
_comments = _PostingLimits("comment", session=20, address=50, daily=300, captcha_after=10)


@router.get("/config", dependencies=[read])
async def config():
    """What this deployment has switched on. Holds public values only."""
    data = {
        "gifsEnabled": settings.gifs_enabled,
        "captchaSiteKey": settings.turnstile_site_key,
        "facePhotos": settings.moderation_provider != "rules",  # only an AI can check them
    }
    return ok(data, cache="public, max-age=300")


@router.get("/ads", dependencies=[read])
async def ads():
    return ok(await get_public_ads(), cache="public, max-age=60")


@router.get("/gifs/search", dependencies=[gifs])
async def gif_search(query: Annotated[GifQuery, Query()]):
    found = await search_gifs(query.q, query.offset)
    return ok(found["gifs"], meta={"nextOffset": found["nextOffset"], "attribution": ATTRIBUTION})


@router.get("/messages", dependencies=[read])
async def list_messages(query: Annotated[FeedQuery, Query()], session: Session, viewer: Viewer):
    by = None
    if query.following:
        by = await db.follows.distinct("followedId", {"followerId": viewer["_id"]}) if viewer else []
    day = query.question and query.question.isoformat()
    items, cursor = await get_feed(query.cursor, query.limit, session, viewer, by, day)
    return ok(items, meta={"nextCursor": cursor}, cache="private, no-cache")


async def _question(day: date) -> dict:
    question = question_for(day)
    answers = {"question.day": question["day"], "status": Status.APPROVED}
    count = await db.messages.count_documents(answers)
    return {**question, "answers": count, "isToday": day == now().date()}


@router.get("/question", dependencies=[read])
async def todays_question():
    return ok(await _question(now().date()), cache="private, no-cache")


@router.get("/question/{day}", dependencies=[read])
async def question(day: date):
    if not date(2026, 1, 1) <= day <= now().date():
        raise not_found("There is no question for that day.")
    return ok(await _question(day), cache="private, no-cache")


async def _publish(
    request: Request,
    body: CreateMessage,
    limits: _PostingLimits,
    viewer: dict | None,
    parent_id: ObjectId | None = None,
):
    if viewer:
        require_active(viewer)
    session_hash = ensure_session(request)
    await limits.check(client_ip(request), session_hash, body.captcha_token)
    message = await create_message(body, session_hash, parent_id, viewer)

    review = message.get("moderationResult") or {}
    support = bool(review.get("supportSuggested"))
    if message["status"] == Status.APPROVED:
        author = (await get_authors([message])).get(message.get("profileId"))
        public = {**to_public(message, author=author), "commentCount": 0, "myReaction": None}
        if message.get("game"):
            public["game"] = reveal(message, None)
        return ok({"status": "APPROVED", "message": public, "support": support}, 201)
    if message["status"] == Status.REJECTED:
        raise AppError(
            422,
            "MESSAGE_REJECTED",
            review.get("reason") or "This message doesn't follow our content guidelines.",
            extra={"categories": review.get("categories") or [], "support": support},
        )
    return ok({"status": "PENDING_REVIEW", "message": None, "support": support}, 202)


@router.post("/messages")
async def post_message(request: Request, body: CreateMessage, viewer: Viewer):
    return await _publish(request, body, _messages, viewer)


@router.get("/messages/{message_id}/comments", dependencies=[read])
async def list_comments(message_id: Id, query: Annotated[CursorQuery, Query()], session: Session, viewer: Viewer):
    items, cursor = await get_comments(message_id, query.cursor, session, viewer)
    return ok(items, meta={"nextCursor": cursor}, cache="private, no-cache")


@router.post("/messages/{message_id}/comments")
async def post_comment(request: Request, message_id: Id, body: CreateMessage, viewer: Viewer):
    return await _publish(request, body, _comments, viewer, message_id)


@router.get("/messages/{message_id}/photo", dependencies=[read])
async def message_photo(message_id: Id):
    # Cached briefly, so that a removed photo does not linger.
    headers = {"Cache-Control": "private, max-age=600"}
    return Response(await get_photo(message_id), media_type="image/webp", headers=headers)


@router.get("/messages/{message_id}", dependencies=[read])
async def get_message(message_id: Id, session: Session, viewer: Viewer):
    return ok(await get_public_message(message_id, session, viewer), cache="private, no-cache")


@router.patch("/messages/{message_id}")
async def patch_message(message_id: Id, body: EditMessage, session: Session, me: Me):
    """Only one's own, posted as a fake. We don't know who posted the others."""
    await _edits.consume(str(me["_id"]))
    support = await edit_message(message_id, me, body.content)
    return ok({"message": await get_public_message(message_id, session, me), "support": support})


@router.delete("/messages/{message_id}", dependencies=[react])
async def remove_message(message_id: Id, me: Myself):
    await delete_message(message_id, me)
    return Response(status_code=204)


@router.post("/messages/{message_id}/reactions", dependencies=[react])
async def put_reaction(request: Request, message_id: Id, body: React, viewer: Viewer):
    return ok(await set_reaction(message_id, ensure_session(request), body.type, viewer))


@router.post("/messages/{message_id}/guess", dependencies=[react])
async def post_guess(message_id: Id, me: Me, body: Guess):
    return ok(await guess(message_id, me, body.claim))


@router.delete("/messages/{message_id}/reactions", dependencies=[react])
async def remove_reaction(message_id: Id, session: Session):
    return ok(await clear_reaction(message_id, session))


@router.post("/messages/{message_id}/report", dependencies=[report])
async def post_report(request: Request, message_id: Id, body: CreateReport):
    await report_message(message_id, ensure_session(request), body.reason)
    return ok({"received": True}, 201)


@router.post("/visit", dependencies=[visit])
async def visited(request: Request, body: Visit | None = None):
    """Counts one visitor for today, under where they came from. Nothing about the visitor is stored."""
    body = body or Visit()
    agent = request.headers.get("user-agent", "")[:500]
    await count_visit(body.referrer, body.ref, body.invite, body.app, agent)
    return Response(status_code=204)
