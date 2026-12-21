# Security and privacy

## What is collected

| Data | Where | Kept |
| --- | --- | --- |
| Fake: name, description, made-up location, drawn face or photo, when it was last here | MongoDB, public except the last, which administrators see | Until deleted |
| Follows; blocks | MongoDB. Follows are public, blocks are not | Until undone, or the fake is deleted |
| Guesses; votes; notices | MongoDB. Others see only totals of guesses and votes | With the message or fake; 30 days; 60 days |
| Chats | MongoDB, readable by the two people. Not end-to-end encrypted. | Until both delete them, or one fake is deleted |
| Argon2id hash of the password | MongoDB | Until replaced, or the fake is deleted |
| Keyed hash of the secret code and of the sign-in cookie (`gofake`) | MongoDB; the cookie itself in the browser | Code until replaced; cookie up to a year |
| Reports about fakes, with the last 20 chat messages if the reporter sends them | MongoDB, administrators | 180 days after they close |
| Message or comment, chosen display name, GIF or photo, time | MongoDB, public once approved | Until removed. Rejected or removed: 30 days. |
| Contact details in a rejected message | Masked as soon as it is rejected | Not kept |
| Random visitor cookie (`relief_sid`), set on the first post, reaction or report | The visitor's browser | 30 days |
| Keyed hash of that cookie, next to reactions and reports | MongoDB | With the reaction; reports 180 days after they close |
| Keyed hash of the IP address, with a key that changes daily | Redis, for limits only | At most a day |
| Moderation results | MongoDB | 180 days |
| Administrator actions | MongoDB | 365 days |
| Request logs: method, path, status, time, request id | Hosting logs | Set by the host |

Messages posted without a fake hold **no** session or address, so neither we nor someone with a copy of the database can list one person's messages from it. Messages posted as a fake are linked to that fake, and to nothing about the person behind it. Request logs leave out addresses, query strings and text.

**This is not absolute anonymity, and the site doesn't claim it is.** Vercel, Atlas, Cloudflare and the Redis host may log addresses and times, and those could be matched with publishing times. GIPHY's and advertisers' servers see the address of anyone who loads their images. The AI provider receives public text, names, profiles and pictures, but nothing about the sender. Private chats are never sent to it. If AdSense is switched on, Google's script runs in the same page and could technically read chats, so prefer sponsored ads, which have no script. If you change hosts, providers or retention, update `client/src/pages/Privacy.jsx`.

## Protections

| Threat | Protection |
| --- | --- |
| Script injection | Text is only ever rendered as text. Links are never clickable. Production pages carry a Content-Security-Policy. |
| NoSQL injection | Strict schemas on every input, so an operator can never take the place of a value |
| Cross-site requests | `SameSite` cookies, JSON-only bodies, `Origin` check on every write |
| Flooding | Limits per browser and address, shared through Redis; CAPTCHA; at most 512 KB of text and a 3 MB photo for a message or profile, and 32 KB for anything else |
| Double posting and double reactions | Unique database indexes, not checks in code |
| Unmoderated content going public | Messages are saved private. Only a moderation result or an administrator can publish. |
| Instructions hidden in a message, aimed at the AI | The text is passed as data, the answer must fit a schema, and firm rules are decided before the AI |
| Harmful GIFs | Looked up again on the server, limited by rating, accepted only from GIPHY's hosts |
| Harmful photos | Never public without an AI check or a person's approval, whatever the settings. A profile photo is used only if the AI is sure; without an AI there are none |
| Disguised files, hidden location | Photos are decoded and drawn again, which drops everything but the picture. Size and pixel count are limited first |
| Cruel replies to someone in distress | The AI sees the message being answered. Without Claude, such comments wait for a person |
| Impersonation | Official-sounding names (staff, support, GoFake) are refused, and the rules and the form say never to use someone else's photo. No automatic check can tell whose photo it is, so that depends on reports; a ban deletes the photo. With Claude, posts that seriously claim to be a specific real person are judged too. OpenAI's free checks can't do that, so there it depends on reports. |
| Romance scams and harassment in chats | One message until the other person accepts. Surprise chats and chats from invites are open at once, only between two people who both asked, never across a block. An invite link works for anyone who has it, for 7 days, and only a keyed hash of it is stored. |
| |  Links, contact details and requests for money or photos are refused by rules on our server. Blocking hides both sides from each other. |
| Guessing a password | Names are public, so: at least 8 characters, the most obvious ones refused, limits per address and per name, argon2id. Someone can use up the tries of a name for 15 minutes; the secret code and devices that are signed in still work. |
| Guessing a secret code | About 99 random bits, limits per address, only a keyed hash stored |
| Password guessing | Argon2id, limits per address and account, same answer for unknown emails |
| Stolen administrator password | Optional 6-digit phone codes (TOTP). Each code works once, and guesses are limited per account. Recovery codes are stored only as keyed hashes; the phone's key is derived from `SESSION_SECRET` and never stored. |
| Stolen administrator session | `HttpOnly`, `Secure`, `SameSite=Strict`; only a hash is stored; signing out or resetting the password ends it at once |
| Reporting used as a weapon | One report per browser. After an administrator approves a message, reports no longer hide it. |
| Leaked keys | Server environment only. The browser receives nothing except the Turnstile site key and AdSense id, which are public. |

## Known limits

- Chats are checked by rules only, so that private words never leave the server. Rules miss cleverly worded scams; reports are the second line.
- One person can make several fakes and vote with each, up to 10 a day from one address. The crown is a game; don't attach a real prize to it.
- The 18+ rule is a promise people tick, not a check. Some countries require real age checks for services where strangers can chat: ask a lawyer before launch.
- Someone who is signed out and has lost both the password and the secret code can't get their fake back, because nothing else connects them to it. Never hand one over on request: you can't tell who is asking.
- Whoever uses a device that is signed in can set a new password without the old one, because that is also how people who forgot theirs save their fake.
- Clearing cookies gives a visitor a new session. Address limits and CAPTCHA slow this down but don't stop a determined person with many addresses.
- Rules are strongest in English. Other languages depend on the AI provider.
- The OpenAI option sees the GIF's title, not every frame. GIPHY's rating is the main control for GIFs.
- No automatic check recognises every illegal image. Before opening photos to the public, decide who reviews them and how you report child abuse material; many countries require it.
- Messages have no length limit, and an AI provider charges by length. Publishing limits bound this, but set a spending limit with the provider.
- Phone codes for administrators are optional, so ask every administrator to turn them on. They don't stop a fake copy of the sign-in page from passing a code along. Check the address before typing one.
- **Turning on AdSense weakens the Content-Security-Policy considerably**, because Google's code needs inline scripts and many hosts. Non-personalised ads are requested, but Google can still set cookies. Visitors in the EEA, UK and Switzerland need a Google-certified consent tool, which is not included. Sponsored ads have neither problem.

## Operating it

- Rotate `SESSION_SECRET` if it may have leaked. Everyone's session resets, visitors could react or report again, and **every secret code stops working**, so people who also forgot their password lose their fakes. Phone and recovery codes stop working too: run `npm run admin:create` for each administrator, then set codes up again.
- An administrator who lost both the phone and the recovery codes needs `npm run admin:create`, which resets the password and turns phone codes off.
- If an AI key leaks, replace it with the provider. Messages wait while the key is invalid.
- `npm audit` and `pip-audit` run in CI. Set `SENTRY_DSN` to receive errors.
- Review held messages, reports and reported fakes daily. Self-harm with signs of immediate danger waits there.
