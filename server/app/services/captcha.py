import logging

import httpx

from ..config import settings
from ..errors import AppError
from ..logs import log
from ..outbound import http_client


async def verify_captcha(token: str | None) -> None:
    """Cloudflare Turnstile. Raises unless the token is valid."""
    if not token:
        raise AppError(403, "CAPTCHA_REQUIRED", "Please confirm you're human to keep posting.")
    try:
        response = await http_client.post(
            settings.turnstile_verify_url, json={"secret": settings.turnstile_secret_key, "response": token}
        )
        success = response.json().get("success") is True
    except (httpx.HTTPError, ValueError, AttributeError) as error:
        log(logging.WARNING, "Turnstile unavailable", reason=type(error).__name__)
        raise AppError(
            503, "CAPTCHA_UNAVAILABLE", "We couldn't check that just now. Please try again in a minute."
        ) from None
    if not success:
        raise AppError(403, "CAPTCHA_REQUIRED", "That check expired. Please try it again.")
