from pymongo import ASCENDING, DESCENDING, AsyncMongoClient, IndexModel
from pymongo.asynchronous.collection import AsyncCollection
from pymongo.errors import PyMongoError

from .config import settings

_EXPIRES = IndexModel([("expiresAt", ASCENDING)], expireAfterSeconds=0)  # retention
_NEWEST = IndexModel([("createdAt", DESCENDING)])

INDEXES: dict[str, list[IndexModel]] = {
    "messages": [
        # The feed (no parent) and the comments on one message.
        IndexModel([("parentId", 1), ("status", 1), ("publishedAt", -1), ("_id", -1)]),
        IndexModel([("status", 1), ("createdAt", -1)]),  # admin lists and statistics
        _NEWEST,
        # What one fake has posted, and the feed of people someone follows.
        IndexModel(
            [("profileId", 1), ("status", 1), ("publishedAt", -1)],
            partialFilterExpression={"profileId": {"$exists": True}},
        ),
        # Answers to one question of the day.
        IndexModel(
            [("question.day", 1), ("status", 1), ("publishedAt", -1)],
            partialFilterExpression={"question.day": {"$exists": True}},
        ),
        IndexModel([("submissionKey", 1)], unique=True),
        IndexModel([("contentFingerprint", 1), ("createdAt", -1)]),
        IndexModel([("reportCount", -1)], partialFilterExpression={"reportCount": {"$gt": 0}}),
        IndexModel(
            [("moderationJob.nextAttemptAt", 1)],
            partialFilterExpression={"moderationJob.nextAttemptAt": {"$exists": True}},
        ),
        _EXPIRES,
    ],
    # One reaction and one report per session per message, enforced by the database.
    "reactions": [
        IndexModel([("messageId", 1), ("anonymousSessionHash", 1)], unique=True),
        IndexModel([("updatedAt", 1)]),
    ],
    "reports": [
        IndexModel([("messageId", 1), ("anonymousReporterHash", 1)], unique=True),
        IndexModel([("status", 1), ("createdAt", -1)]),
        _EXPIRES,
    ],
    "profiles": [
        IndexModel([("usernameKey", 1)], unique=True),
        IndexModel([("codeHash", 1)], unique=True),
        IndexModel([("status", 1), ("seenAt", -1), ("_id", -1)]),
    ],
    "profilesessions": [IndexModel([("tokenHash", 1)], unique=True), IndexModel([("profileId", 1)]), _EXPIRES],
    "follows": [
        IndexModel([("followerId", 1), ("followedId", 1)], unique=True),
        IndexModel([("followedId", 1), ("_id", -1)]),
    ],
    "blocks": [
        IndexModel([("blockerId", 1), ("blockedId", 1)], unique=True),
        IndexModel([("blockedId", 1)]),
    ],
    # One chat for every two people, enforced by the database.
    "chats": [
        IndexModel([("pair", 1)], unique=True),
        IndexModel([("members", 1), ("lastAt", -1)]),
    ],
    "chatmessages": [
        IndexModel([("chatId", 1), ("_id", -1)]),
        IndexModel([("submissionKey", 1)], unique=True),
    ],
    "profilereports": [
        IndexModel([("profileId", 1), ("reporterHash", 1)], unique=True),
        IndexModel([("status", 1), ("createdAt", -1)]),
        _EXPIRES,
    ],
    "photos": [],  # each has the id of its message
    "faces": [IndexModel([("profileId", 1)])],  # profile photos
    "notices": [
        IndexModel([("key", 1)], unique=True),
        IndexModel([("to", 1), ("at", -1)]),
        IndexModel([("fromId", 1)]),
        _EXPIRES,
    ],
    # One guess for each fake, enforced by the database.
    "guesses": [IndexModel([("messageId", 1), ("profileId", 1)], unique=True), IndexModel([("profileId", 1)])],
    "votes": [IndexModel([("week", 1), ("forId", 1)]), IndexModel([("voterId", 1)]), _EXPIRES],
    "winners": [],  # one for each week
    "waiting": [_EXPIRES],  # in line for a surprise chat; each has the id of its fake
    "invites": [IndexModel([("profileId", 1)]), _EXPIRES],
    "visits": [],  # one per UTC day: how many browsers opened the site  # each id is a keyed hash of the link
    "moderationlogs": [_NEWEST, IndexModel([("messageId", 1), ("createdAt", -1)]), _EXPIRES],
    "auditlogs": [_NEWEST, _EXPIRES],
    "admins": [IndexModel([("email", 1)], unique=True)],
    "adminsessions": [IndexModel([("tokenHash", 1)], unique=True), IndexModel([("adminId", 1)]), _EXPIRES],
    "advertisements": [IndexModel([("active", 1), ("placement", 1), ("createdAt", -1)])],
    "adsettings": [],
    "moderationsettings": [],
}


class Database:
    """The collections. Attributes exist once connect() has run."""

    messages: AsyncCollection
    reactions: AsyncCollection
    reports: AsyncCollection
    photos: AsyncCollection
    faces: AsyncCollection
    notices: AsyncCollection
    guesses: AsyncCollection
    votes: AsyncCollection
    winners: AsyncCollection
    waiting: AsyncCollection
    invites: AsyncCollection
    visits: AsyncCollection
    profiles: AsyncCollection
    profile_sessions: AsyncCollection
    follows: AsyncCollection
    blocks: AsyncCollection
    chats: AsyncCollection
    chat_messages: AsyncCollection
    profile_reports: AsyncCollection
    moderation_logs: AsyncCollection
    audit_logs: AsyncCollection
    admins: AsyncCollection
    admin_sessions: AsyncCollection
    ads: AsyncCollection
    ad_settings: AsyncCollection
    moderation_settings: AsyncCollection

    def __init__(self) -> None:
        self.client: AsyncMongoClient | None = None

    async def connect(self, uri: str | None = None) -> None:
        self.client = AsyncMongoClient(
            uri or settings.mongodb_uri,
            tz_aware=True,
            maxPoolSize=20,
            serverSelectionTimeoutMS=8000,
            socketTimeoutMS=45_000,
        )
        self.raw = self.client.get_default_database("relief")
        await self.client.admin.command("ping")
        for name, indexes in INDEXES.items():
            if indexes:
                await self.raw[name].create_indexes(indexes)  # does nothing if they exist
        self.messages = self.raw["messages"]
        self.reactions = self.raw["reactions"]
        self.reports = self.raw["reports"]
        self.photos = self.raw["photos"]
        self.faces = self.raw["faces"]
        self.notices = self.raw["notices"]
        self.guesses = self.raw["guesses"]
        self.votes = self.raw["votes"]
        self.winners = self.raw["winners"]
        self.waiting = self.raw["waiting"]
        self.invites = self.raw["invites"]
        self.visits = self.raw["visits"]
        self.profiles = self.raw["profiles"]
        self.profile_sessions = self.raw["profilesessions"]
        self.follows = self.raw["follows"]
        self.blocks = self.raw["blocks"]
        self.chats = self.raw["chats"]
        self.chat_messages = self.raw["chatmessages"]
        self.profile_reports = self.raw["profilereports"]
        self.moderation_logs = self.raw["moderationlogs"]
        self.audit_logs = self.raw["auditlogs"]
        self.admins = self.raw["admins"]
        self.admin_sessions = self.raw["adminsessions"]
        self.ads = self.raw["advertisements"]
        self.ad_settings = self.raw["adsettings"]
        self.moderation_settings = self.raw["moderationsettings"]

    async def ready(self) -> bool:
        try:
            if self.client is None:
                return False
            await self.client.admin.command("ping", maxTimeMS=2000)
            return True
        except PyMongoError:
            return False

    async def close(self) -> None:
        if self.client:
            await self.client.close()


db = Database()
