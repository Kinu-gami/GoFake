"""Fakes, following and private chats."""

from typing import Annotated, Literal

from bson import ObjectId
from fastapi import APIRouter, Depends, Path, Query, Request
from starlette.responses import Response

from ..cache import RateLimit
from ..config import settings
from ..constants import FEED_PAGE_DEFAULT, ProfileStatus
from ..errors import AppError, bad_request
from ..http import client_ip, ensure_session, limited, ok, read_session
from ..schemas import (
    ChatMessage,
    ChatPageQuery,
    ComeBack,
    CreateProfile,
    CursorQuery,
    FakePassword,
    Id,
    PeopleQuery,
    ProfileFields,
    ReportProfile,
    StartChat,
)
from ..security import keyed_hash
from ..services import chats, crown, notices, profiles
from ..services.captcha import verify_captcha
from ..services.feed import get_feed

router = APIRouter(prefix="/api")
COOKIE = "gofake"
_COOKIE_OPTIONS = {"path": "/api", "httponly": True, "samesite": "lax"}
read = Depends(limited("read", 240, 60))
_attempts = Depends(limited("profile:code", 10, 900))
# Per name as well, so that many addresses together cannot guess one password. A secret code still works then.
_per_name = RateLimit("profile:password", 20, 900)
_reports = Depends(limited("report", 10, 600))
_new_fakes = RateLimit("profile:new", 10, 86_400)
_before_captcha = RateLimit("profile:captcha", 2, 86_400)
# By fake rather than by address: open chats ask for news often, and a whole college shares one address.
_polls = RateLimit("chat:read", 180, 60)
_sends = RateLimit("chat:send", 40, 60)
_acts = RateLimit("profile:act", 60, 60)
_edits = RateLimit("profile:edit", 20, 3600)


async def _viewer(request: Request) -> dict | None:
    """Who is asking, if they wear a fake."""
    profile = await profiles.resolve_session(request.cookies.get(COOKIE))
    return profile if profile and profile["status"] != ProfileStatus.BANNED else None


Viewer = Annotated[dict | None, Depends(_viewer)]


async def _myself(viewer: Viewer) -> dict:
    if not viewer:
        raise AppError(401, "NEED_A_FAKE", "You need a fake for that. Making one takes a minute.")
    return viewer


Myself = Annotated[dict, Depends(_myself)]


def require_active(profile: dict) -> None:
    if profile["status"] != ProfileStatus.ACTIVE:
        raise AppError(403, "PAUSED", "Several people reported this fake, so it is paused until we've looked at it.")


async def _active(me: Myself) -> dict:
    require_active(me)
    return me


Me = Annotated[dict, Depends(_active)]


def _own(profile: dict) -> dict:
    extra = {"paused": profile["status"] != ProfileStatus.ACTIVE, "hasPassword": bool(profile.get("passwordHash"))}
    return {**profiles.to_public(profile), **extra}


async def _signed_in(profile: dict, response: Response) -> Response:
    token = await profiles.open_session(profile["_id"])
    max_age = profiles.SESSION_DAYS * 86_400
    response.set_cookie(COOKIE, token, max_age=max_age, secure=settings.secure_cookies, **_COOKIE_OPTIONS)
    return response


def _signed_out() -> Response:
    response = Response(status_code=204)
    response.delete_cookie(COOKIE, secure=settings.secure_cookies, **_COOKIE_OPTIONS)
    return response


# --- My fake ------------------------------------------------------------------


@router.get("/me")
async def me(viewer: Viewer):
    if not viewer:
        return ok({"profile": None, "unread": 0, "news": 0}, cache="no-store")
    await _polls.consume(str(viewer["_id"]))
    await profiles.seen(viewer)
    counts = {"unread": await chats.count_unread(viewer), "news": await notices.count_new(viewer)}
    return ok({"profile": _own(viewer), **counts}, cache="no-store")


@router.post("/me")
async def create(request: Request, body: CreateProfile):
    ip = client_ip(request)
    await _acts.consume_address(ip)
    await profiles.require_free(body.username)  # a name that is taken costs nothing
    if settings.captcha_enabled:
        try:
            await _before_captcha.consume_address(ip)
        except AppError:
            await verify_captcha(body.captcha_token)
    await _new_fakes.consume_address(ip)
    profile, code = await profiles.create_profile(body)
    return await _signed_in(profile, ok({"profile": _own(profile), "code": code}, 201, cache="no-store"))


@router.patch("/me")
async def update(me: Me, body: ProfileFields):
    await _edits.consume(str(me["_id"]))
    return ok(_own(await profiles.update_profile(me, body)))


@router.delete("/me")
async def delete(me: Myself):
    await profiles.delete_profile(me["_id"])
    return _signed_out()


@router.post("/me/code")
async def new_code(request: Request, me: Myself):
    await _edits.consume(str(me["_id"]))
    return ok({"code": await profiles.change_code(me["_id"], request.cookies[COOKIE])}, cache="no-store")


@router.put("/me/password")
async def set_password(request: Request, me: Myself, body: FakePassword):
    await _edits.consume(str(me["_id"]))
    await profiles.set_password(me["_id"], body.password, request.cookies[COOKIE])
    return Response(status_code=204)


@router.post("/me/sign-in", dependencies=[_attempts])
async def sign_in(body: ComeBack):
    if body.code:
        profile = await profiles.sign_in(body.code)
    else:
        await _per_name.consume(keyed_hash("sign-in", profiles.username_key(body.username.strip())))
        profile = await profiles.sign_in_with_password(body.username, body.password)
    return await _signed_in(profile, ok({"profile": _own(profile)}))


@router.post("/me/sign-out")
async def sign_out(request: Request):
    if token := request.cookies.get(COOKIE):
        await profiles.close_session(token)
    return _signed_out()


@router.get("/me/blocked")
async def blocked(me: Myself):
    return ok(await profiles.list_blocked(me), cache="no-store")


@router.get("/me/notices")
async def list_notices(me: Myself):
    await _polls.consume(str(me["_id"]))
    return ok(await notices.list_notices(me), cache="no-store")


@router.post("/me/notices/seen")
async def notices_seen(me: Myself):
    await _polls.consume(str(me["_id"]))
    await notices.mark_seen(me)
    return Response(status_code=204)


# --- Other people -------------------------------------------------------------


@router.get("/people", dependencies=[read])
async def people(viewer: Viewer, query: Annotated[PeopleQuery, Query()]):
    items, following = await profiles.list_people(query.q, query.cursor, viewer)
    return ok(items, meta={"nextCursor": following}, cache="private, no-cache")


@router.get("/people/{username}", dependencies=[read])
async def person(username: str, viewer: Viewer):
    profile = await profiles.get_profile(username, viewer)
    chat, my_vote = None, False
    if viewer and not profile["isMe"]:
        chat = await chats.find_chat_with(viewer, ObjectId(profile["id"]))
        my_vote = str(await crown.get_vote(viewer)) == profile["id"]
    return ok({**profile, "chatId": chat, "myVote": my_vote}, cache="private, no-cache")


@router.get("/faces/{photo_id}", dependencies=[read])
async def photo(photo_id: Id):
    # Cached briefly, so that a removed photo does not linger.
    headers = {"Cache-Control": "private, max-age=3600"}
    return Response(await profiles.get_photo(photo_id), media_type="image/webp", headers=headers)


@router.get("/crown", dependencies=[read])
async def get_crown(viewer: Viewer):
    return ok(await crown.get_crown(viewer), cache="private, no-cache")


@router.post("/people/{username}/vote")
async def vote(username: str, me: Me):
    await _acts.consume(str(me["_id"]))
    await crown.vote(me, username)
    return ok(await crown.get_crown(me))


@router.delete("/people/{username}/vote")
async def unvote(username: str, me: Me):
    await _acts.consume(str(me["_id"]))
    await crown.unvote(me, username)
    return ok(await crown.get_crown(me))


@router.get("/people/{username}/messages", dependencies=[read])
async def posts(request: Request, username: str, viewer: Viewer, query: Annotated[CursorQuery, Query()]):
    who = ObjectId((await profiles.get_profile(username, viewer))["id"])
    items, cursor = await get_feed(query.cursor, FEED_PAGE_DEFAULT, read_session(request), viewer, [who])
    return ok(items, meta={"nextCursor": cursor}, cache="private, no-cache")


@router.get("/people/{username}/{side}", dependencies=[read])
async def follows(username: str, side: Literal["followers", "following"], viewer: Viewer, cursor: Id | None = None):
    items, following = await profiles.list_follows(username, side, cursor, viewer)
    return ok(items, meta={"nextCursor": following}, cache="private, no-cache")


@router.post("/people/{username}/follow")
async def follow(username: str, me: Me):
    await _acts.consume(str(me["_id"]))
    return ok(await profiles.follow(me, username))


@router.delete("/people/{username}/follow")
async def unfollow(username: str, me: Me):
    await _acts.consume(str(me["_id"]))
    return ok(await profiles.unfollow(me, username))


@router.post("/people/{username}/block")
async def block(username: str, me: Myself):
    await _acts.consume(str(me["_id"]))
    return ok(await profiles.block(me, username))


@router.delete("/people/{username}/block")
async def unblock(username: str, me: Myself):
    await _acts.consume(str(me["_id"]))
    await profiles.unblock(me, username)
    return Response(status_code=204)


@router.post("/people/{username}/report", dependencies=[_reports])
async def report(request: Request, username: str, viewer: Viewer, body: ReportProfile):
    them = await profiles.find_profile(username, viewer)
    if viewer and viewer["_id"] == them["_id"]:
        raise bad_request("THAT_IS_YOU", "You can't report yourself.")
    part = await chats.excerpt(body.chat_id, viewer, them["_id"]) if body.chat_id and viewer else None
    await profiles.report_profile(them, ensure_session(request), body.reason, part)
    return ok({"received": True}, 201)


# --- Chats --------------------------------------------------------------------


@router.get("/chats")
async def list_chats(me: Myself):
    await _polls.consume(str(me["_id"]))
    return ok(await chats.list_chats(me), cache="no-store")


@router.post("/chats")
async def start_chat(me: Me, body: StartChat):
    await _sends.consume(str(me["_id"]))
    chat_id, support = await chats.start(me, body.to, body.text, str(body.submission_id))
    return ok({"id": chat_id, "support": support}, 201)


@router.post("/chats/surprise")
async def surprise_chat(me: Me):
    """Asked again every few seconds while someone waits. `chatId` is null until there is a match."""
    await _polls.consume(str(me["_id"]))
    return ok({"chatId": await chats.surprise(me)}, cache="no-store")


@router.get("/chats/surprise")
async def surprise_status(me: Me):
    await _polls.consume(str(me["_id"]))
    return ok(await chats.surprise_status(me), cache="no-store")


@router.post("/me/invite")
async def make_invite(me: Me):
    return ok(await chats.make_invite(me), 201, cache="no-store")


_TOKEN = Path(pattern=r"^[A-Za-z0-9_-]{16,64}$")


@router.get("/invites/{token}", dependencies=[read])
async def read_invite(viewer: Viewer, token: Annotated[str, _TOKEN]):
    return ok(await chats.read_invite(token, viewer), cache="no-store")


@router.post("/invites/{token}")
async def accept_invite(me: Me, token: Annotated[str, _TOKEN]):
    return ok({"chatId": await chats.accept_invite(token, me)})


@router.delete("/chats/surprise")
async def stop_waiting(me: Myself):
    await chats.stop_waiting(me)
    return Response(status_code=204)


@router.get("/chats/{chat_id}")
async def get_chat(me: Myself, chat_id: Id, query: Annotated[ChatPageQuery, Query()]):
    await _polls.consume(str(me["_id"]))
    chat, messages, older = await chats.get_chat(chat_id, me, query.before)
    return ok({"chat": chat, "messages": messages}, meta={"nextCursor": older}, cache="no-store")


@router.post("/chats/{chat_id}/messages")
async def send_message(me: Me, chat_id: Id, body: ChatMessage):
    await _sends.consume(str(me["_id"]))
    message, support = await chats.send(chat_id, me, body.text, str(body.submission_id))
    return ok({"message": message, "support": support}, 201)


@router.post("/chats/{chat_id}/accept")
async def accept_chat(me: Me, chat_id: Id):
    return ok(await chats.accept(chat_id, me))


@router.post("/chats/{chat_id}/read")
async def read_chat(me: Myself, chat_id: Id):
    await _polls.consume(str(me["_id"]))
    await chats.mark_read(chat_id, me)
    return Response(status_code=204)


@router.delete("/chats/{chat_id}")
async def delete_chat(me: Myself, chat_id: Id):
    await chats.remove(chat_id, me)
    return Response(status_code=204)
