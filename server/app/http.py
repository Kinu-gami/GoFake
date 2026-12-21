"""Everything between the network and the routes: responses, errors, sessions and protection."""

import json
import logging
import re
import time
import uuid
from datetime import datetime
from typing import Any

from bson import ObjectId
from fastapi import Request
from fastapi.exceptions import RequestValidationError
from starlette.datastructures import Headers, MutableHeaders
from starlette.exceptions import HTTPException
from starlette.responses import Response

from .cache import RateLimit
from .clock import iso
from .config import settings
from .errors import AppError, describe_errors, forbidden, not_found
from .logs import log
from .monitoring import capture_error
from .security import keyed_hash, random_token

BODY_LIMIT = 32 * 1024
# A message or comment with its photo. The text has its own ceiling, in services/messages.py.
MESSAGE_BODY_LIMIT = 5 * 1024 * 1024
SESSION_COOKIE = "relief_sid"
_SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}
_SECURITY_HEADERS = {
    # This server returns only JSON, so nothing may load or frame it.
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-site",
    "Referrer-Policy": "no-referrer",
    "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
}


# --- Responses ----------------------------------------------------------------


def _encode(value: Any) -> str:
    if isinstance(value, datetime):
        return iso(value)
    if isinstance(value, ObjectId):
        return str(value)
    raise TypeError(f"Cannot send a {type(value).__name__}")


class Json(Response):
    media_type = "application/json"

    def render(self, content: Any) -> bytes:
        return json.dumps(content, default=_encode, ensure_ascii=False, separators=(",", ":")).encode()


def ok(data: Any, status: int = 200, *, meta: dict | None = None, cache: str | None = None) -> Json:
    body = {"data": data} if meta is None else {"data": data, "meta": meta}
    return Json(body, status, headers={"Cache-Control": cache} if cache else None)


# --- Errors -------------------------------------------------------------------


def error_response(request_id: str, error: AppError) -> Json:
    body = {"code": error.code, "message": error.message, **error.extra}
    if error.details:
        body["details"] = error.details
    return Json({"error": {**body, "requestId": request_id}}, error.status, headers=error.headers)


async def handle_app_error(request: Request, error: AppError) -> Json:
    return error_response(request.state.request_id, error)


async def handle_validation_error(request: Request, error: RequestValidationError) -> Json:
    errors = error.errors()
    if any(e["type"] == "json_invalid" for e in errors):
        problem = AppError(400, "INVALID_JSON", "The request body is not valid JSON.")
    else:
        details = describe_errors(errors)
        problem = AppError(400, "VALIDATION_ERROR", details[0]["message"], details=details)
    return error_response(request.state.request_id, problem)


async def handle_http_error(request: Request, error: HTTPException) -> Json:
    if error.status_code in (404, 405):
        problem = not_found("That endpoint does not exist.")
    else:
        problem = AppError(error.status_code, "BAD_REQUEST", "That request is not valid.")
    return error_response(request.state.request_id, problem)


# --- Middleware ---------------------------------------------------------------


class RequestContext:
    """Outermost: an id for every request, security headers, and one log line.

    The line has no address, headers or query string: a GIF search can be personal too.
    """

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        started = time.perf_counter()
        state = scope.setdefault("state", {})
        state["request_id"] = str(uuid.uuid4())
        state["headers"] = []
        status = 500

        async def send_with_headers(message):
            nonlocal status
            if message["type"] == "http.response.start":
                status = message["status"]
                headers = MutableHeaders(scope=message)
                headers.update(_SECURITY_HEADERS)
                headers["X-Request-Id"] = state["request_id"]
                if scope["path"].startswith("/api/admin"):
                    headers["Cache-Control"] = "no-store"
                    headers["X-Robots-Tag"] = "noindex"
                for name, value in state["headers"]:
                    headers.append(name, value)
            await send(message)

        try:
            await self.app(scope, receive, send_with_headers)
        finally:
            if not scope["path"].startswith("/api/health"):
                log(
                    logging.ERROR if status >= 500 else logging.INFO,
                    "Request",
                    id=state["request_id"],
                    method=scope["method"],
                    path=scope["path"],
                    status=status,
                    ms=round((time.perf_counter() - started) * 1000),
                )


class Guard:
    """Refuses writes from other websites and oversized bodies, and hides unexpected errors."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        request_id = scope["state"]["request_id"]
        started = False

        async def tracked_send(message):
            nonlocal started
            started = started or message["type"] == "http.response.start"
            await send(message)

        try:
            self._check_origin(scope)
            body = await self._read_body(scope, receive)
            if body is None:
                return  # the visitor left before sending it all
            delivered = False

            async def replay():
                nonlocal delivered
                if delivered:
                    return await receive()
                delivered = True
                return {"type": "http.request", "body": body, "more_body": False}

            await self.app(scope, replay, tracked_send)
        except AppError as error:
            await error_response(request_id, error)(scope, receive, tracked_send)
        except Exception as error:
            log(logging.ERROR, "Unhandled error", id=request_id, exc_info=error)
            capture_error(error, request_id=request_id)
            if started:
                raise
            problem = AppError(500, "INTERNAL_ERROR", "Something went wrong on our side. Please try again.")
            await error_response(request_id, problem)(scope, receive, tracked_send)

    @staticmethod
    def _check_origin(scope) -> None:
        """CSRF protection, on top of SameSite cookies and JSON-only bodies. Browsers always send
        Origin on cross-site writes, so a foreign value means another site is making the request."""
        origin = Headers(scope=scope).get("origin")
        if scope["method"] not in _SAFE_METHODS and origin and origin not in settings.client_origins:
            raise forbidden("Requests from this website are not allowed.")

    @staticmethod
    async def _read_body(scope, receive) -> bytes | None:
        posting = re.fullmatch(r"/api/messages(/\w+/comments)?", scope["path"])
        limit = MESSAGE_BODY_LIMIT if posting or scope["path"] == "/api/me" else BODY_LIMIT
        advice = "That's more than we can take in one go. Please post it in parts." if posting else "That is too large."
        too_large = AppError(413, "PAYLOAD_TOO_LARGE", advice)
        declared = Headers(scope=scope).get("content-length", "")
        if declared.isdecimal() and int(declared) > limit:
            raise too_large
        body = bytearray()
        while True:
            message = await receive()
            if message["type"] == "http.disconnect":
                return None
            body += message.get("body", b"")
            if len(body) > limit:
                raise too_large
            if not message.get("more_body"):
                return bytes(body)


# --- Visitors -----------------------------------------------------------------


def client_ip(request: Request) -> str:
    """The visitor's address, believing only as many proxies as TRUST_PROXY says there are."""
    peer = request.client.host if request.client else "unknown"
    if settings.serverless and (real := request.headers.get("x-real-ip")):
        return real  # Vercel sets this itself, whatever the visitor sends
    forwarded = ",".join(request.headers.getlist("x-forwarded-for")).split(",")
    nearest_first = [peer, *reversed([part.strip() for part in forwarded if part.strip()])]
    return nearest_first[min(settings.trust_proxy, len(nearest_first) - 1)]


def limited(name: str, points: int, seconds: int):
    """A dependency that limits requests by address."""
    limit = RateLimit(name, points, seconds)

    async def check(request: Request) -> None:
        left = await limit.consume_address(client_ip(request))
        request.state.headers.append(("RateLimit-Remaining", str(left)))

    return check


def read_session(request: Request) -> str | None:
    """Reads the session if the visitor has one. People who only read never get a cookie."""
    token = request.cookies.get(SESSION_COOKIE, "")
    return keyed_hash("session", token) if re.fullmatch(r"[A-Za-z0-9_-]{43}", token) else None


def ensure_session(request: Request) -> str:
    """Creates a session on first write. The raw token exists only in the visitor's browser."""
    existing = read_session(request)
    if existing:
        return existing
    token = random_token()
    carrier = Response()
    carrier.set_cookie(
        SESSION_COOKIE,
        token,
        max_age=settings.anon_session_days * 86_400,
        path="/api",
        secure=settings.secure_cookies,
        httponly=True,
        samesite="lax",
    )
    request.state.headers.append(("set-cookie", carrier.headers["set-cookie"]))
    return keyed_hash("session", token)
