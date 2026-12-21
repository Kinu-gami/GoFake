"""Rules that the website and the API must agree on come from shared/rules.json."""

import json
from enum import StrEnum
from pathlib import Path

_RULES = json.loads((Path(__file__).resolve().parents[2] / "shared" / "rules.json").read_text(encoding="utf-8"))

DEFAULT_DISPLAY_NAME: str = _RULES["defaultDisplayName"]
DISPLAY_NAME_MAX: int = _RULES["limits"]["DISPLAY_NAME_MAX"]
USERNAME_MIN: int = _RULES["limits"]["USERNAME_MIN"]
USERNAME_MAX: int = _RULES["limits"]["USERNAME_MAX"]
DESCRIPTION_MAX: int = _RULES["limits"]["DESCRIPTION_MAX"]
LOCATION_MAX: int = _RULES["limits"]["LOCATION_MAX"]
CLAIM_MAX: int = _RULES["limits"]["CLAIM_MAX"]
PASSWORD_MIN: int = _RULES["limits"]["PASSWORD_MIN"]
PASSWORD_MAX: int = _RULES["limits"]["PASSWORD_MAX"]
# How many choices the website draws for each part of a face.
AVATAR_PARTS: dict[str, int] = _RULES["avatar"]
GIF_QUERY_MAX: int = _RULES["limits"]["GIF_QUERY_MAX"]
FEED_PAGE_DEFAULT: int = _RULES["limits"]["FEED_PAGE_DEFAULT"]
FEED_PAGE_MAX: int = _RULES["limits"]["FEED_PAGE_MAX"]
REACTION_TYPES: tuple[str, ...] = tuple(r["type"] for r in _RULES["reactions"])
SELF_HARM_PHRASES: tuple[str, ...] = tuple(_RULES["selfHarmPhrases"])
REPORT_REASONS: tuple[str, ...] = tuple(r["value"] for r in _RULES["reportReasons"])
AD_PLACEMENTS = ("feed", "banner", "sidebar")


class Status(StrEnum):
    PENDING_REVIEW = "PENDING_REVIEW"
    APPROVED = "APPROVED"
    REJECTED = "REJECTED"
    REMOVED = "REMOVED"


class ProfileStatus(StrEnum):
    ACTIVE = "ACTIVE"
    HIDDEN = "HIDDEN"  # reported by several people; waits for an administrator
    BANNED = "BANNED"


class ChatState(StrEnum):
    REQUEST = "REQUEST"  # the other person has not answered yet
    OPEN = "OPEN"
    DECLINED = "DECLINED"


class ReportStatus(StrEnum):
    OPEN = "OPEN"
    RESOLVED = "RESOLVED"
    DISMISSED = "DISMISSED"


class Role(StrEnum):
    ADMIN = "admin"
    MODERATOR = "moderator"
