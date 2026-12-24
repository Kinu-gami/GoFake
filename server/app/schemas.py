"""The shape of every request. Unknown fields are refused."""

import re
import unicodedata
from datetime import UTC, date, datetime
from typing import Annotated, Literal
from urllib.parse import urlsplit
from uuid import UUID

import regex
from bson import ObjectId
from pydantic import (
    AfterValidator,
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    StringConstraints,
    create_model,
    model_validator,
)
from pydantic.alias_generators import to_camel

from .constants import (
    AD_PLACEMENTS,
    AVATAR_PARTS,
    CLAIM_MAX,
    DESCRIPTION_MAX,
    DISPLAY_NAME_MAX,
    FEED_PAGE_DEFAULT,
    FEED_PAGE_MAX,
    GIF_QUERY_MAX,
    LOCATION_MAX,
    PASSWORD_MAX,
    PASSWORD_MIN,
    REACTION_TYPES,
    REPORT_REASONS,
    USERNAME_MAX,
    USERNAME_MIN,
    ProfileStatus,
    ReportStatus,
    Status,
)
from .photos import MAX_BASE64
from .text import count_characters


class Body(BaseModel):
    """JSON uses camelCase; Python uses snake_case."""

    model_config = ConfigDict(extra="forbid", alias_generator=to_camel)


def _short_name(value: str) -> str:
    # One visible character can stack unlimited combining marks, so a raw ceiling also applies.
    if len(value) > DISPLAY_NAME_MAX * 8 or count_characters(value.strip()) > DISPLAY_NAME_MAX:
        raise ValueError(f"Names can be up to {DISPLAY_NAME_MAX} characters.")
    return value


def _up_to(maximum: int, what: str) -> AfterValidator:
    def check(value: str) -> str:
        if len(value) > maximum * 8 or count_characters(value.strip()) > maximum:
            raise ValueError(f"{what} can be up to {maximum} characters.")
        return value

    return AfterValidator(check)


def _username(value: str) -> str:
    value = unicodedata.normalize("NFKC", value.strip())
    if not regex.fullmatch(r"[\p{L}\p{M}\p{N}_]+", value) or not regex.search(r"\p{L}", value):
        raise ValueError("Names can have letters, numbers and _, without spaces.")
    if len(value) > USERNAME_MAX * 3 or not USERNAME_MIN <= count_characters(value) <= USERNAME_MAX:
        raise ValueError(f"Names need {USERNAME_MIN} to {USERNAME_MAX} characters.")
    return value


def _is_adult(value: bool) -> bool:
    if not value:
        raise ValueError("GoFake is for people who are 18 or older.")
    return value


def _object_id(value: str) -> ObjectId:
    if not re.fullmatch(r"[a-fA-F0-9]{24}", value):
        raise ValueError("Invalid id")
    return ObjectId(value)


def _email(value: str) -> str:
    if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", value):
        raise ValueError("That email address is not valid.")
    return value.lower()


def _https_url(value: str) -> str:
    try:
        url = urlsplit(value)
        valid = url.scheme == "https" and bool(url.hostname) and not re.search(r"[\s<>\"\\\x00-\x1f]", value)
    except ValueError:
        valid = False
    if not valid:
        raise ValueError("Must be an https:// URL")
    return value


def _utc(value: datetime) -> datetime:
    return (value if value.tzinfo else value.replace(tzinfo=UTC)).astimezone(UTC)


def _blank_is_none(value):
    return None if value == "" else value


Id = Annotated[str, AfterValidator(_object_id)]
Page = Annotated[int, Field(ge=1, le=10_000)]
HttpsUrl = Annotated[str, Field(max_length=2000), AfterValidator(_https_url)]
OptionalUrl = Annotated[HttpsUrl | None, BeforeValidator(_blank_is_none)]
OptionalDate = Annotated[Annotated[datetime, AfterValidator(_utc)] | None, BeforeValidator(_blank_is_none)]
Code = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)]
SlotId = Annotated[str, Field(pattern=r"^[0-9]{4,20}$")]


def _claim(value: str) -> str:
    if not value.strip():
        raise ValueError("Write all three claims.")
    return value


Claim = Annotated[str, AfterValidator(_claim), _up_to(CLAIM_MAX, "Claims")]


class GifChoice(Body):
    # Only the id is accepted. The server looks up the real address itself, so a visitor can
    # never attach an arbitrary image.
    provider: str = Field(pattern=r"^[a-z]{2,20}$")
    id: str = Field(pattern=r"^[A-Za-z0-9_-]{1,100}$")


class CreateMessage(Body):
    content: str = ""  # no length limit; http.py caps the size of the whole request
    display_name: Annotated[str, AfterValidator(_short_name)] = ""
    gif: GifChoice | None = None
    photo: str | None = Field(None, max_length=MAX_BASE64)  # JPEG, PNG or WebP, as base64
    question: date | None = None  # answers the question of this day
    # Two truths and a lie. These take the place of the content.
    claims: Annotated[list[Claim], Field(min_length=3, max_length=3)] | None = None
    lie: Annotated[int, Field(ge=0, le=2)] | None = None
    submission_id: UUID
    captcha_token: str | None = Field(None, max_length=4096)

    @model_validator(mode="after")
    def _one_kind(self):
        if (self.claims is None) != (self.lie is None):
            raise ValueError("Pick which claim is the lie.")
        if self.claims and (self.content or self.gif or self.photo or self.question):
            raise ValueError("Two truths and a lie can't have anything else with it.")
        return self


class EditMessage(Body):
    content: str


class Guess(Body):
    claim: int = Field(ge=0, le=2)


class React(Body):
    type: Literal[REACTION_TYPES]


class Visit(Body):
    """Where a visitor came from: only a site's name, a `?ref=` tag, or an invite."""

    referrer: str | None = Field(None, max_length=200)
    ref: str | None = Field(None, max_length=60)
    invite: bool = False
    app: str | None = Field(None, max_length=100)  # on Android, the app that opened the link


class CreateReport(Body):
    reason: Literal[REPORT_REASONS]


Avatar = create_model(
    "Avatar",
    __config__=ConfigDict(extra="forbid"),
    **{part: (Annotated[int, Field(ge=0, lt=choices)], ...) for part, choices in AVATAR_PARTS.items()},
)


class ProfileFields(Body):
    username: Annotated[str, AfterValidator(_username)]
    description: Annotated[str, _up_to(DESCRIPTION_MAX, "Descriptions")] = ""
    location: Annotated[str, _up_to(LOCATION_MAX, "Locations")] = ""
    avatar: Avatar
    # JPEG, PNG or WebP, as base64. Leaving it out keeps the photo there is; null removes it.
    photo: str | None = Field(None, max_length=MAX_BASE64)


# The first guesses of anyone trying to get into a fake, whose name is public.
_OBVIOUS = re.compile(
    r"(?:pass ?w[o0]rd|qwerty(?:uiop)?|asdfghjkl?|iloveyou|letmein|welcome|admin|gofake|abc|abcd)?"
    r"(?:0?123456789?0?|1234?5?|\d{0,2}|87654321|11223344|123123123?)[!.]?"
)


def _password(value: str) -> str:
    value = unicodedata.normalize("NFKC", value)  # the same on every keyboard
    if len(value) < PASSWORD_MIN:
        raise ValueError(f"Use at least {PASSWORD_MIN} characters for your password.")
    if len(set(value)) < 4 or _OBVIOUS.fullmatch(value.casefold()):
        raise ValueError("That password is too easy to guess. Try a few words in a row.")
    return value


NewPassword = Annotated[str, Field(max_length=PASSWORD_MAX), AfterValidator(_password)]


class FakePassword(Body):
    password: NewPassword


class CreateProfile(ProfileFields):
    password: NewPassword
    adult: Annotated[bool, AfterValidator(_is_adult)]
    captcha_token: str | None = Field(None, max_length=4096)


class ComeBack(Body):
    """Either a name with its password, or a secret code."""

    username: str | None = Field(None, min_length=1, max_length=USERNAME_MAX * 3)
    password: str | None = Field(None, min_length=1, max_length=PASSWORD_MAX)
    code: str | None = Field(None, min_length=1, max_length=60)

    @model_validator(mode="after")
    def _one_way(self):
        if (self.code is None) == (self.username is None or self.password is None):
            raise ValueError("Enter your name and password, or your secret code.")
        return self


class PeopleQuery(BaseModel):
    q: Annotated[str, StringConstraints(strip_whitespace=True, max_length=USERNAME_MAX)] | None = None
    cursor: int = Field(0, ge=0, le=5000)


class CursorQuery(BaseModel):
    cursor: str | None = Field(None, max_length=200)


class ReportProfile(Body):
    reason: Literal[REPORT_REASONS]
    chat_id: Id | None = None  # includes the end of this chat


class ChatMessage(Body):
    text: str
    submission_id: UUID


class StartChat(ChatMessage):
    to: str = Field(min_length=1, max_length=USERNAME_MAX * 3)


class ChatPageQuery(BaseModel):
    before: Id | None = None


class FeedQuery(BaseModel):
    following: bool = False  # only people this visitor follows
    question: date | None = None  # only answers to the question of this day
    cursor: str | None = Field(None, max_length=200)
    limit: int = Field(FEED_PAGE_DEFAULT, ge=1, le=FEED_PAGE_MAX)


class GifQuery(BaseModel):
    q: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=GIF_QUERY_MAX)]
    offset: int = Field(0, ge=0, le=499)


class Login(Body):
    email: Annotated[str, Field(max_length=254), AfterValidator(_email)]
    password: str = Field(min_length=1, max_length=200)
    code: Code | None = None


class Password(Body):
    password: str = Field(min_length=1, max_length=200)


class TwoStepEnable(Body):
    code: Code


class TwoStepDisable(Password):
    code: Code


class AdminMessagesQuery(BaseModel):
    q: Annotated[str, StringConstraints(strip_whitespace=True, max_length=100)] | None = None
    status: Status | None = None
    category: str | None = Field(None, pattern=r"^[a-z_]{1,40}$")
    reported: bool | None = None
    fake: Id | None = None
    page: Page = 1
    limit: int = Field(25, ge=1, le=100)


class MessageStatusChange(Body):
    status: Literal[Status.APPROVED, Status.REJECTED, Status.REMOVED]
    note: Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)] | None = None


class AdminReportsQuery(BaseModel):
    status: ReportStatus | None = None
    reason: Literal[REPORT_REASONS] | None = None
    page: Page = 1
    limit: int = Field(25, ge=1, le=100)


class ReportUpdate(Body):
    status: Literal[ReportStatus.RESOLVED, ReportStatus.DISMISSED]
    # Optional moderation action applied to the reported message in the same step.
    message_status: Literal[Status.APPROVED, Status.REMOVED] | None = None


class AdminFakesQuery(BaseModel):
    q: Annotated[str, StringConstraints(strip_whitespace=True, max_length=100)] | None = None
    status: ProfileStatus | None = None
    page: Page = 1
    limit: int = Field(25, ge=1, le=100)


class FakeReportsQuery(BaseModel):
    status: ReportStatus | None = None
    page: Page = 1
    limit: int = Field(25, ge=1, le=100)


class FakeDecision(Body):
    ban: bool


class Ad(Body):
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=90)]
    description: Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)] = ""
    type: Literal["sponsored", "adsense"] = "sponsored"
    image_url: OptionalUrl = None
    destination_url: OptionalUrl = None
    adsense_slot: Annotated[SlotId | None, BeforeValidator(_blank_is_none)] = None
    placement: Literal[AD_PLACEMENTS]
    active: bool = True
    start_date: OptionalDate = None
    end_date: OptionalDate = None

    @model_validator(mode="after")
    def _consistent(self):
        if self.type == "sponsored" and not self.destination_url:
            raise ValueError("Sponsored ads need a destination URL")
        if self.type == "adsense" and not self.adsense_slot:
            raise ValueError("AdSense units need a slot id")
        if self.start_date and self.end_date and self.end_date <= self.start_date:
            raise ValueError("The end date must be after the start date")
        return self


class AdSettings(Body):
    feed_enabled: bool
    banner_enabled: bool
    sidebar_enabled: bool
    feed_frequency: int = Field(ge=3, le=50)


class ModerationSettings(Body):
    unclear: Literal["wait", "refuse", "publish"]


class AuditQuery(BaseModel):
    page: Page = 1
    limit: int = Field(50, ge=1, le=100)


class AnalyticsQuery(BaseModel):
    days: int = Field(14, ge=1, le=90)
