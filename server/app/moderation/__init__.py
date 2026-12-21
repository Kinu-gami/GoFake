import asyncio
import logging

from ..config import settings
from ..constants import Status
from ..logs import log
from .policy import Decision, Finding, decide
from .providers import ProviderError, get_provider
from .rules import check_gif, check_name, check_text


class ModerationUnavailable(Exception):
    pass


# With the OpenAI provider, these categories are covered only by the rules.
_NOT_COVERED_BY_OPENAI = {"personal_information", "spam", "phishing", "unknown_link", "sensitive_thread"}


async def moderate(
    content: str,
    display_name: str,
    gif: dict | None,
    extra: list[Finding],
    photo: bytes | None = None,
    reply_to: str | None = None,
) -> Decision:
    """Rules first, then AI. Raises ModerationUnavailable if the provider cannot answer."""
    # In a thread, so a very long message does not hold up everyone else.
    in_text = await asyncio.to_thread(check_text, content)
    findings = [*extra, *check_name(display_name), *in_text, *check_gif(gif)]
    if any(f.firm for f in findings):
        return decide(findings)

    provider = get_provider()
    if provider is None:
        if photo:
            findings.append(Finding("photo", 1))
        result = decide(findings)
        if result.status == Status.APPROVED and settings.moderation_rules_only_action == "review":
            result.status = Status.PENDING_REVIEW
        return result

    for attempt in (1, 2):
        try:
            ai = await provider.classify(content, display_name, gif, photo, reply_to)
            break
        except ProviderError as error:
            if error.permanent or attempt == 2:
                log(logging.ERROR, "Moderation provider failed", provider=provider.name, reason=str(error))
                raise ModerationUnavailable from None
            await asyncio.sleep(0.25)

    # The AI has read the context, so soft pattern matches give way to its judgement. Two
    # exceptions: patterns it was not asked about, and possible immediate danger.
    kept = [
        f
        for f in findings
        if f.category in ("self_harm", "self_harm_intent")
        or (provider.name == "openai" and f.category in _NOT_COVERED_BY_OPENAI)
    ]
    return decide([*kept, *ai], provider.name)
