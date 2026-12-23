# Architecture

```
Browser ── one address on Vercel ──┬── the site (static files)
                                   └── /api (one Python function, FastAPI) ──┬── MongoDB Atlas   fakes, chats, messages, reactions, reports, ads, admins
                                                                            ├── Redis           shared rate limits, short caches
                                                                            └── GIPHY, AI moderation, Turnstile
```

One API process holds everything. Its parts are separate folders with narrow interfaces, so one can be moved out later if load ever demands it.

| `server/app` | |
| --- | --- |
| `routes`, `schemas.py` | HTTP in and out. Every input passes a Pydantic schema. |
| `services` | What the product does |
| `moderation` | Rules, spam checks, AI providers, and the policy that combines them |
| `gifs.py` | GIF provider |
| `photos.py` | Reads, shrinks and redraws photos |
| `http.py`, `security.py`, `errors.py` | Sessions, limits, origin check, administrators, errors |
| `jobs.py` | Retries for messages whose moderation did not finish |
| `database.py`, `cache.py` | MongoDB collections and indexes; Redis, or memory without it |
| `config.py` | Settings, checked when the API starts |

Limits, reactions, report reasons and the phrases that bring up helplines, which the site and the API must agree on are in `shared/rules.json`.

In `client/src`, `components` and `pages` are the public site, and `admin` is a separate download that visitors never receive.

The look has two themes, day and night. Each is a set of colour variables in `styles/index.css`, switched by `utils/theme.js`; it follows the device until someone chooses. Movement stops for people who ask their device for less of it.

## Fakes

A fake is a document in `profiles`. It opens with its name and password (argon2id), or with a secret code (a keyed hash) when the password is forgotten. There is no email, so there is no third way. A face is five small numbers (colour, head, eyes, mouth, extra) that `components/Face.jsx` draws. The number of choices is in `shared/rules.json`.

A photo can take its place. The AI checks it before anything is saved, and a photo it refuses, is unsure about or can't check is not used. Nothing waits for an administrator, because the drawn face is always there. The 400 × 400 picture is in `faces`, under a new id each time, so an old address stops working at once.

A message by a fake carries its `profileId`, and the feed reads the current name and face, so changing them changes old messages too.

A chat is one document for each pair of people, with a unique index, and its messages are in `chatmessages`. The first message is a request until the other person accepts. An open chat asks for news every few seconds, like the feed. Several reports hide a fake until an administrator bans or keeps it.

## The games

- **Question of the day** (`questions.py`): 60 questions in a fixed order that depends only on the date, so nothing has to run at midnight. An answer is an ordinary message with the question stored on it. Add questions freely; doing so changes which one comes next.
- **Two truths and a lie** (`services/games.py`): a message whose three lines are the claims, so checks, search and administration need nothing special. The cached feed never contains the lie. It is added for people who have guessed, in `_with_answers`.
- **Surprise chat** (`chats.surprise`): a place in line is a document in `waiting` for a day, so that two people need not press the button at the same moment. While the dialog is open the page asks every 3 seconds; among people who are asking, each only picks someone with a lower id, so two can never pick each other at once. Someone who closed the dialog can be picked by anyone, and gets a notice.
- **Installing as an app**: `client/public/manifest.webmanifest` gives the name, icons and colours. `client/public/sw.js` only shows `offline.html` when there is no internet; it stores nothing else, so an installed app is always the newest version.
- **Invites** (`chats.make_invite`): a random link, stored as a keyed hash for 7 days. Following it opens a chat at once, because both sides asked for it.
- **Fake of the week** (`services/crown.py`): a vote's id is its week and voter, which makes one vote each a database rule. The winner is worked out once, after Sunday midnight UTC, by a job or whoever asks first.
- **Notices** (`services/notices.py`): one document per thing that happened. Reactions and guesses are anonymous, so they are gathered into one notice with a count.

## Publishing a message

1. Limits, duplicate check and, after many posts, CAPTCHA.
2. The GIF is looked up again by id. The browser's own URL is never trusted.
3. The message is **saved as `PENDING_REVIEW`**, which no public query returns.
4. Rules run. Unambiguous findings (contact details, phishing, clear abuse, spam) are decided here.
5. The AI provider judges the rest and can clear a rule's false alarm, such as "I'll kill him if he eats my lunch again".
6. The result is applied: `APPROVED`, `REJECTED`, or left for a person.

If step 5 fails or times out, the message stays private. The message document is its own queue entry (`moderationJob.nextAttemptAt`), so retries survive restarts and several instances can share the work. After the last attempt it waits for an administrator. There is no separate queue to run.

Each submission has a random id made in the browser. Sending it again after a lost connection returns the first result instead of publishing twice.

**Self-harm.** Talking about pain is allowed and published, together with helplines. Signs of immediate danger go to a person. Encouraging someone else is refused.

**Comments** are messages with a `parentId`. They go through the same checks, retries, reports and review, and disappear with their message.

**Unclear messages.** An administrator chooses under Moderation whether they wait, are rejected or are accepted (`moderation/automatic.py`). A few always wait: possible immediate danger, photos no AI has seen, comments to someone in distress when Claude isn't checking, and messages hidden by reports. Others are never accepted on a guess, such as possible threats or private details. When an AI provider is added, waiting messages are checked again at the next start.

**Photos** are stored in MongoDB, in `photos`, under the id of their message. They are served through the API, so a photo stops being visible the moment its message does. At about 200 KB each, 2,500 fill a free 512 MB Atlas database; for many more, keep the bytes in object storage instead (`create_message`, `get_photo` and `delete_orphans`).

**Live updates.** While a page is visible it asks for the first page of the feed every 10 seconds (`useLiveFeed`). The server answers most of these from a 5-second cache.

**Length.** Messages have no length limit. The feed sends only the opening of a long one, with `truncated: true`, and the site fetches the rest when someone chooses "Read more". The one ceiling is 512 KB for each upload, about half a million English letters, so that nobody can fill the server's memory. It is `MESSAGE_BODY_LIMIT` in `http.py`.

## Adding a provider

- **Moderation**: add a class beside the others in `moderation/providers.py`, return it from `get_provider()`, and allow its name in `config.py`.
- **GIFs**: replace the search and lookup functions in `gifs.py`. Google closed the Tenor API on 30 June 2026, so GIPHY is the one supplied.

## Feed

Pages follow a cursor of `(publishedAt, _id)` on a matching index, so page 500 costs the same as page 1 and new messages never shift or repeat entries. Reaction counts are stored on the message. A unique index on (message, session) is what guarantees one reaction each, even under simultaneous requests.

## If something fails

| Down | Effect |
| --- | --- |
| Redis | Each instance limits from memory; caches are skipped |
| AI provider | New messages wait and are retried |
| GIPHY | GIF search says so; text still publishes |
| Turnstile | Visitors who must pass it are asked to wait |
| MongoDB | `/api/health/ready` returns 503 and the platform stops sending traffic |
