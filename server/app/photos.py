"""Photos from visitors. Every one is decoded and drawn again before it is stored.

That removes the place, time and device hidden in phone photos, and means the bytes sent to
other visitors are always ours and never a disguised file.
"""

import asyncio
import base64
import binascii
import io
from typing import NamedTuple

from PIL import Image, ImageOps

from .errors import AppError, bad_request

MAX_BYTES = 3 * 1024 * 1024
MAX_BASE64 = MAX_BYTES * 4 // 3 + 4
_MAX_PIXELS = 25_000_000  # checked before decoding: a tiny file can claim to be enormous
_LONGEST_SIDE = 1600
_FACE_SIDE = 400
_decoding = asyncio.Semaphore(2)  # decoding one can take 100 MB


class Photo(NamedTuple):
    data: bytes  # WebP
    width: int
    height: int


def _redraw(raw: bytes, face: bool) -> Photo:
    with Image.open(io.BytesIO(raw), formats=["JPEG", "PNG", "WEBP"]) as image:
        if image.width * image.height > _MAX_PIXELS:
            raise ValueError("too many pixels")
        upright = ImageOps.exif_transpose(image).convert("RGBA")
    if face:
        upright = ImageOps.fit(upright, (_FACE_SIDE, _FACE_SIDE))
    else:
        upright.thumbnail((_LONGEST_SIDE, _LONGEST_SIDE))
    clean = Image.new("RGB", upright.size, "white")
    clean.paste(upright, mask=upright.getchannel("A"))
    out = io.BytesIO()
    clean.save(out, "WEBP", quality=82)
    return Photo(out.getvalue(), clean.width, clean.height)


async def read_photo(encoded: str, *, face: bool = False) -> Photo:
    """With `face`, its middle as a small square, for a profile."""
    unreadable = bad_request("INVALID_PHOTO", "That photo couldn't be read. Please try another one.")
    try:
        raw = base64.b64decode(encoded, validate=True)
    except (binascii.Error, ValueError):
        raise unreadable from None
    if len(raw) > MAX_BYTES:
        raise AppError(413, "PAYLOAD_TOO_LARGE", "That photo is too large. Please pick a smaller one.")
    try:
        async with _decoding:
            return await asyncio.to_thread(_redraw, raw, face)
    except Exception:  # Pillow raises many kinds of errors for damaged files
        raise unreadable from None
