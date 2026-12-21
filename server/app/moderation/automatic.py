"""What happens to a message the checks are unsure about: an administrator chooses in the dashboard."""

from ..constants import Status
from ..database import db
from .policy import POLICY, Decision

WAIT, REFUSE, PUBLISH = "wait", "refuse", "publish"

# These wait for a person in every mode. Refusing someone who may be in danger could do harm, and
# the other two mean that nothing has been able to judge the photo, or the comment in its context.
_PERSON = {"self_harm_intent", "photo", "sensitive_thread"}
# Being wrong about these hurts someone, so they are never published on a guess.
_NEVER_PUBLISH = {
    "threats",
    "sexual_minors",
    "self_harm_instructions",
    "personal_information",
    "phishing",
    "malicious_link",
    "unsafe_gif",
}
_REASON = "We couldn't be sure this fits our guidelines. Try putting it another way."


async def get_unclear() -> str:
    saved = await db.moderation_settings.find_one({"_id": "settings"}) or {}
    return saved.get("unclear", WAIT)


async def set_unclear(mode: str) -> None:
    await db.moderation_settings.update_one({"_id": "settings"}, {"$set": {"unclear": mode}}, upsert=True)


def settle(result: Decision, mode: str) -> Decision:
    """Turns "unsure" into yes or no, as chosen. Clear decisions are left alone."""
    unsure = set(result.categories) - {"self_harm"}
    if mode == WAIT or result.status != Status.PENDING_REVIEW or not unsure or "self_harm_intent" in unsure:
        return result
    others = unsure - _PERSON
    unpublishable = others & _NEVER_PUBLISH or others - POLICY.keys()
    if others and (mode == REFUSE or unpublishable):
        result.status, result.reason, result.automatic = Status.REJECTED, _REASON, True
    elif not unsure & _PERSON:
        result.status, result.automatic = Status.APPROVED, True
    return result
