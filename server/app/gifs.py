"""GIF search through GIPHY. (Google closed the Tenor API on 30 June 2026.)"""

import asyncio
import logging
import re
from urllib.parse import quote, urlsplit

import httpx

from .cache import store
from .config import settings
from .errors import AppError, bad_request
from .logs import log
from .outbound import http_client

ATTRIBUTION = "Powered by GIPHY"
_PAGE = 24
_RATINGS = ["g", "pg", "pg-13", "r"]


class _ProviderError(Exception):
    pass


def _is_media_url(value) -> bool:
    if not isinstance(value, str):
        return False
    try:
        url = urlsplit(value)
        return url.scheme == "https" and bool(re.search(r"(?:^|\.)giphy\.com\Z", url.hostname or ""))
    except ValueError:
        return False


async def _request(path: str, params: dict) -> dict | None:
    try:
        response = await http_client.get(
            settings.giphy_base_url + path, params={**params, "api_key": settings.giphy_api_key}
        )
    except httpx.HTTPError as error:
        # The address holds the key, so only the kind of failure is passed on.
        raise _ProviderError(f"request failed ({type(error).__name__})") from None
    if response.status_code == 404:
        return None
    if not response.is_success:
        raise _ProviderError(f"status {response.status_code}")
    try:
        body = response.json()
    except ValueError:
        raise _ProviderError("unreadable body") from None
    return body if isinstance(body, dict) else {}


def _number(value, fallback: int) -> int:
    try:
        return int(value) or fallback
    except (TypeError, ValueError):
        return fallback


def _normalise(item: dict | None) -> dict | None:
    """Keeps only what we show. Anything unrated, over the limit or not on GIPHY's hosts is dropped."""
    item = item or {}
    images = item.get("images") or {}
    full = images.get("downsized") or {}
    if not full.get("url"):
        full = images.get("original") or {}
    preview = images.get("fixed_width") or {}
    if not preview.get("url"):
        preview = full
    still = images.get("fixed_width_still") or images.get("original_still") or {}
    allowed = _RATINGS[: _RATINGS.index(settings.gif_rating) + 1]
    if not item.get("id") or item.get("rating") not in allowed:
        return None
    if not _is_media_url(full.get("url")) or not _is_media_url(preview.get("url")):
        return None
    username = (item.get("user") or {}).get("display_name") or item.get("username") or ""
    return {
        "provider": "giphy",
        "id": str(item["id"]),
        "url": full["url"],
        "previewUrl": preview["url"],
        "stillUrl": still["url"] if _is_media_url(still.get("url")) else None,
        "width": _number(full.get("width"), 480),
        "height": _number(full.get("height"), 270),
        "title": (item.get("title") or "GIF")[:200],
        "username": username[:100],
        "sourceUrl": item["url"] if _is_media_url(item.get("url")) else "https://giphy.com",
    }


async def _search(query: str, offset: int) -> dict:
    params = {
        "q": query,
        "offset": offset,
        "limit": _PAGE,
        "rating": settings.gif_rating,
        "bundle": "messaging_non_clips",
    }
    body = await _request("/v1/gifs/search", params) or {}
    paging = body.get("pagination") or {}
    following = offset + (paging.get("count") or 0)
    more = offset < following < min(paging.get("total_count") or 0, 500)
    gifs = [gif for gif in map(_normalise, body.get("data") or []) if gif]
    # Attaching a GIF that was just found then costs no second call.
    await asyncio.gather(*(store.set_json(f"gif:{g['id']}", g, settings.gif_cache_seconds * 2) for g in gifs))
    return {"gifs": gifs, "nextOffset": following if more else None}


async def _from_provider(key: str, seconds: int, load):
    if not settings.gifs_enabled:
        raise AppError(503, "GIFS_NOT_CONFIGURED", "GIF search isn't available right now.")
    try:
        return await store.get_or_set(key, seconds, load)
    except _ProviderError as error:
        log(logging.WARNING, "GIPHY failed", reason=str(error))
        raise AppError(
            502, "GIF_PROVIDER_ERROR", "GIFs aren't loading right now. You can still post your message without one."
        ) from None


async def search_gifs(query: str, offset: int) -> dict:
    key = f"gifs:{settings.gif_rating}:{query.lower()}:{offset}"
    return await _from_provider(key, settings.gif_cache_seconds, lambda: _search(query, offset))


async def resolve_gif(provider: str, gif_id: str) -> dict:
    """Turns a visitor's selection into details we trust."""

    async def load():
        body = await _request(f"/v1/gifs/{quote(gif_id, safe='')}", {"rating": settings.gif_rating})
        return _normalise(body.get("data")) if body else None

    if provider != "giphy":
        raise bad_request("INVALID_GIF", "That GIF is not supported.")
    gif = await _from_provider(f"gif:{gif_id}", settings.gif_cache_seconds * 2, load)
    if not gif:
        raise bad_request("INVALID_GIF", "That GIF isn't available any more. Please pick another one.")
    return gif
