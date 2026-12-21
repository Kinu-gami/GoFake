"""Optional error reports to Sentry."""

import sentry_sdk

from .config import settings


def _strip(event, _hint):
    # Reports must not carry message text, cookies or addresses to a third party.
    for key in ("user", "request", "breadcrumbs"):
        event.pop(key, None)
    return event


def init_monitoring() -> None:
    if settings.sentry_dsn:
        sentry_sdk.init(
            dsn=settings.sentry_dsn,
            environment=settings.app_env,
            send_default_pii=False,
            include_local_variables=False,  # these would hold what people wrote
            default_integrations=False,
            auto_enabling_integrations=False,
            before_send=_strip,
        )


def capture_error(error: BaseException, **context) -> None:
    if settings.sentry_dsn:
        sentry_sdk.capture_exception(error, extras=context)
