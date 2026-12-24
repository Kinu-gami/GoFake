# API

Base path `/api`, JSON only. Success is `{ "data": …, "meta": … }`. Failure is:

```json
{ "error": { "code": "RATE_LIMITED", "message": "You're going a little fast. Try again in 40 seconds.", "requestId": "…" } }
```

`message` is safe to show to visitors. `details` lists invalid fields. Limits are per address unless noted, and answer 429 with `Retry-After`.

## Public

| | | Limit |
| --- | --- | --- |
| `GET /messages?cursor=&limit=&following=&question=` | Approved messages, newest first. `following=true` keeps only people you follow; `question=2026-12-19` only answers to that day's question. `limit` 1–50, default 20. `meta.nextCursor` is null at the end. | 240/min |
| `GET /messages/:id` | One approved message | 240/min |
| `POST /messages` | Publish | 8 per 10 min per browser; 20 per 10 min and 100 per day per address; CAPTCHA after 5 in 10 min |
| `PATCH /messages/:id` | `{ content }`. Your own message or comment, posted as your fake; not two truths and a lie. Checked like a new one: 422 `MESSAGE_REJECTED` or 503 leaves it as it was. Returns `{ message, support }`, and `edited` is true from then on. | 20 per 10 min |
| `DELETE /messages/:id` | Your own message with its comments, or your own comment. 204. | 60/min |
| `POST /messages/:id/reactions` | `{ "type": "love" \| "support" \| "funny" \| "like" }`. Replaces this visitor's reaction. Works on comments too; the website only offers `like` there. | 60/min |
| `DELETE /messages/:id/reactions` | Remove it | 60/min |
| `POST /messages/:id/report` | `{ "reason": "spam" \| "hate_speech" \| "harassment" \| "threats" \| "personal_information" \| "inappropriate_gif" \| "impersonation" \| "scam" \| "underage" \| "other" }`. Once per visitor, then 409 `ALREADY_REPORTED`. | 10 per 10 min |
| `GET /messages/:id/comments?cursor=` | Approved comments, oldest first, 20 at a time. `meta.nextCursor` is null at the end. | 240/min |
| `POST /messages/:id/comments` | Same body and answers as `POST /messages`. Comments can't be commented on. | 20 per 10 min per visitor, 50 per address, 300 a day |
| `GET /messages/:id/photo` | The photo of an approved message or comment, as WebP | 240/min |
| `POST /messages/:id/guess` | `{ "claim": 0 \| 1 \| 2 }`. Needs a fake; not your own. The first guess counts. Returns the `game` with its answer. | 60/min |
| `GET /question`, `GET /question/:day` | `{ day, text, answers, isToday }` | 240/min |
| `GET /gifs/search?q=&offset=` | GIFs. `meta.nextOffset`, `meta.attribution` (must be shown). | 40/min |
| `GET /ads` | Active ads by placement, and how many messages go between them | 240/min |
| `GET /config` | `{ gifsEnabled, captchaSiteKey, facePhotos }` | 240/min |
| `GET /health`, `GET /health/ready` | Process is up; database is reachable | none |

### `POST /messages`

```json
{
  "content": "Any length. The text may be up to 512 KB.",
  "displayName": "",
  "gif": { "provider": "giphy", "id": "abc123" },
  "photo": null,
  "submissionId": "a random UUID, reused only when retrying the same message",
  "captchaToken": "only after CAPTCHA_REQUIRED"
}
```

`content` may be empty if there is a GIF or photo. `gif` and `photo` may be null, and only one may be set. `photo` is a JPEG, PNG or WebP file of up to 3 MB, as base64. It has no effect on a comment.

Two more fields, for messages only. `question` is the day of the question it answers, today or yesterday. For two truths and a lie, send `claims` (three, up to 120 characters each) and `lie` (0, 1 or 2) in place of `content`, `gif` and `photo`; this needs a fake.

| Status | |
| --- | --- |
| 201 | Published: `{ "status": "APPROVED", "message": {…}, "support": false }` |
| 202 | Waiting for review: `{ "status": "PENDING_REVIEW", "message": null, "support": false }` |
| 400 | `EMPTY_MESSAGE`, `DUPLICATE_MESSAGE`, `INVALID_GIF`, `INVALID_PHOTO`, `ONE_PICTURE`, `NOT_A_MESSAGE`, `NOT_A_COMMENT`, `QUESTION_CLOSED`, or invalid fields |
| 403 | `CAPTCHA_REQUIRED`, or a foreign origin |
| 413 | `PAYLOAD_TOO_LARGE` |
| 422 | `MESSAGE_REJECTED`, with the reason in `message` |
| 429 | `RATE_LIMITED` |
| 503 | `CAPTCHA_UNAVAILABLE` |

`support: true`, on success or error, asks the interface to show helplines.

A message:

```json
{
  "id": "…", "displayName": "SirNoodle", "author": { "id": "…", "username": "SirNoodle", "avatar": {…}, "photo": null, "crowned": false }, "content": "…", "truncated": false,
  "gif": { "url": "…", "stillUrl": "…", "width": 400, "height": 300, "provider": "giphy", "title": "…", "sourceUrl": "…" },
  "photo": { "width": 1600, "height": 1200 },
  "question": { "day": "2026-12-19", "text": "…" },
  "game": null,
  "commentCount": 2,
  "publishedAt": "2026-12-17T09:00:00.000Z",
  "reactionCounts": { "love": 0, "support": 0, "funny": 0, "like": 0 },
  "myReaction": null
}
```

`author` is null for a message posted without a fake. Its `photo` is an id for `GET /faces/:id`.

`game` is `{ claims, guesses, myGuess, lie, counts }` for two truths and a lie. `lie` and `counts` are null until you have guessed, unless you wrote it.

The feed shortens messages over 1,500 characters to their opening and marks them `truncated: true`. `GET /messages/:id` always has the whole text.

## Fakes

Signed in by the `gofake` cookie. What needs a fake answers 401 `NEED_A_FAKE` without one, and 403 `PAUSED` while several reports wait for an administrator.

| | | Limit |
| --- | --- | --- |
| `GET /me` | `{ profile, unread, news }`, with how many chats and notices are new. `profile` is null without a fake. | 180/min |
| `POST /me` | `{ username, password, description, location, avatar, photo?, adult: true }`. The password has at least 8 characters. `photo` is base64, as for messages. Returns `{ profile, code }`; the code is shown once. | 10 a day per address; CAPTCHA after 2 |
| `PATCH /me`, `DELETE /me` | Change it, or delete it with everything it wrote. Leaving out `photo` keeps it, and null removes it. | 20 changes an hour |
| `PUT /me/password` | `{ password }`. Other devices are signed out. | |
| `POST /me/code` | A new secret code. The old one and other devices stop working. | |
| `POST /me/sign-in`, `POST /me/sign-out` | `{ username, password }` or `{ code }` to come back | 10 tries per 15 min, and 20 per name for passwords |
| `GET /me/blocked` | People you blocked | |
| `GET /me/notices`, `POST /me/notices/seen` | The newest 60: `{ id, kind, from, name, messageId, onComment, text, count, at, isNew }`. `onComment` marks reactions to your comment; `messageId` is then the message it is under. `kind` is `follow`, `comment`, `reaction`, `guess`, `crown`, `surprise` or `invite`; the last two have a `chatId`. | 180/min |
| `GET /faces/:id` | A profile photo, 400 × 400 WebP | 240/min |
| `GET /crown` | `{ winner, leaders, myVote, endsAt }`: last week's winner and this week's first three | 240/min |
| `POST` or `DELETE /people/:username/vote` | Your one vote this week. A new one replaces the last. Returns the same as `GET /crown`. | 60/min |
| `GET /people?q=&cursor=` | Others, the most recently active first | 240/min |
| `GET /people/:username` | Profile, with `followers`, `following`, `iFollow`, `followsMe`, `iBlocked`, `chatId`, `myVote` | 240/min |
| `GET /people/:username/messages`, `/followers`, `/following` | With `cursor` | 240/min |
| `POST` or `DELETE /people/:username/follow`, `/block` | | 60/min |
| `POST /people/:username/report` | `{ reason, chatId? }`. With a chat, its last 20 messages go along. | 10 per 10 min |
| `GET /chats`, `GET /chats/:id?before=` | Your chats; one chat with its messages | 180/min |
| `POST /chats` | `{ to, text, submissionId }`. Starts a chat with one message, which waits until they accept. | 40/min |
| `POST /visit` | `{ referrer, ref, invite, app }`, all optional: the referring site's host name, a `?ref=`/`utm_source` tag, whether it landed on an invite, and on Android the app that opened the link. The user agent is read for an app's name (Instagram, Facebook, LinkedIn…) and not stored. 204. Sent once a day per browser; only daily totals per source are stored. | 6 a day per address |
| `POST /chats/surprise`, `DELETE /chats/surprise` | `{ chatId }`, null while you are in line. The line lasts a day, and the next person to ask is matched with you. Ask every 3 seconds while you watch; `DELETE` leaves the line. | 40 a day |
| `GET /chats/surprise` | `{ around, waiting, inLine }`: others here in the last 10 minutes, others in line you could meet, and until when you are in line | 180/min |
| `POST /me/invite` | `{ token, expiresAt }`. The link is `/i/:token`, for anyone who has it, for 7 days. | 20 a day |
| `GET /invites/:token`, `POST /invites/:token` | Who sent it, `{ from, isMine }`; then `{ chatId }`, an open chat with them. 404 once it has run out, or across a block. | |
| `POST /chats/:id/messages` | `{ text, submissionId }` | 40/min |
| `POST /chats/:id/accept`, `/read`, `DELETE /chats/:id` | Deleting removes it for you only | |

A chat's `state` is `OPEN`, `WAITING` (for them) or `ASKED_ME`. In an open chat, your own messages have `seen`: whether the other person has read them, never when.

## Administration

Under `/admin`. Everything except login needs the session cookie and answers 401 without it. Lists take `page` and `limit` and return `meta: { page, limit, total, pages }`.

| | |
| --- | --- |
| `POST /auth/login` | `{ email, password }`. 10 tries per 15 min per address, and a limit per account. |
| | If phone codes are on: 401 `CODE_REQUIRED` after a right password. Send it again with `code`, from the phone or a recovery code. |
| `POST /auth/logout`, `GET /auth/me` | |
| `POST /auth/two-step/setup` | `{ password }`. Returns the `key` and a `qr` image. |
| `POST /auth/two-step/enable` | `{ code }`. Returns `recoveryCodes`, once, and ends this administrator's other sessions. |
| `POST /auth/two-step/disable` | `{ password, code }` |
| `GET /dashboard` | Totals and the last 14 days |
| `GET /analytics?days=` | Decisions, spam, categories, false positives |
| `GET /messages?q=&status=&category=&reported=&fake=` | Search and filter. `fake` is the id of who wrote them. |
| `GET /moderation`, `PATCH /moderation` | `{ "unclear": "wait" \| "refuse" \| "publish" }`: what happens to messages the checks are unsure about. Changing it needs the admin role. |
| `GET /messages/:id/photo` | The photo of any message, waiting or not |
| `PATCH /messages/:id/status` | `{ status: "APPROVED" \| "REJECTED" \| "REMOVED", note? }` |
| `GET /reports?status=&reason=` | |
| `PATCH /reports/:id` | `{ status: "RESOLVED" \| "DISMISSED", messageStatus?: "APPROVED" \| "REMOVED" }` |
| `GET /fakes?q=&status=` | Everyone, newest first, with `status` (`ACTIVE`, `HIDDEN`, `BANNED`), `seenAt`, `messages`, `followers` and `openReports` |
| `PATCH /fakes/:id` | `{ "ban": true \| false }`. Works like a decision on a report; false also lifts a ban, but removed messages stay removed. |
| `GET /fakes/reports?status=`, `PATCH /fakes/reports/:id` | `{ "ban": true \| false }`. Banning removes everything the fake wrote; either answer closes all open reports about it. |

Role `admin` only (moderators get 403):

| | |
| --- | --- |
| `GET /ads`, `POST /ads`, `PATCH /ads/:id`, `DELETE /ads/:id` | `title, description, type, imageUrl, destinationUrl, adsenseSlot, placement, active, startDate, endDate`. URLs must be `https`. |
| `PATCH /ads/settings` | `{ feedEnabled, bannerEnabled, sidebarEnabled, feedFrequency }`, frequency 3–50 |
| `GET /audit-logs` | |
| `GET /network` | The address the API sees for you. Used to set `TRUST_PROXY`. |
