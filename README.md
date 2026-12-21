# GoFake

Made by **Krinal Gami**, an indie maker who builds small products and shares the journey.
Follow along on X: [@krinalgami](https://x.com/krinalgami) · GitHub: [Kinu-gami](https://github.com/Kinu-gami)

*Real is boring. Go fake.* A playful website where everyone openly pretends to be somebody else. Anyone can read; people who make a fake can follow and chat.

- **Make a fake**: a silly name (with suggestions), a drawn face or an optional photo, a description and a made-up location. No email: your name and a password bring you back, or a secret code if you forget it.
- **Follow** people, and read only what they say
- **Chat** one to one. The other person accepts first, and either side can block or report.
- **Surprise chat** with a random fake who also pressed the button. Nobody free? You wait in line for a day, and meet the next one.
- **Invite a friend** with a link that opens a chat straight away
- **Who is around**: how many fakes are here now, and how many wait for a surprise chat
- **Question of the day**: the same silly question for everyone, new at midnight UTC
- **Two truths and a lie**: three claims, and others guess which one is made up
- **Fake of the week**: one vote each, and the winner wears a crown for a week
- **Notifications** for followers, comments, reactions and guesses
- **Share** text of any length, emoji, GIFs, or a mix, with or without a fake
- **Comment** on messages
- **Add a photo** from the device or the camera
- **Read** a newest-first feed that loads as you scroll
- **React** (love, support, funny, like) and **report**
- **Moderation** before anything is published: rules first, then an AI provider, then people
- **Administration** at `/admin`: review, everyone's fakes, reported messages and fakes, statistics, ads, audit log

React, Vite and Tailwind in `client/`; Python (FastAPI) and MongoDB in `server/`; rules both sides share in `shared/rules.json`.

## Run it on your computer

You need [Python](https://www.python.org/downloads/) 3.12 or newer for the API, [Node.js](https://nodejs.org) 22.12 or newer (an even-numbered LTS release is best) to build the site and run the commands below, and MongoDB running locally, or a free [MongoDB Atlas](https://www.mongodb.com/atlas) cluster. No API keys are needed to start.

```
npm ci
npm run setup
npm run admin:create
npm run dev
```

`setup` installs the Python packages into `server/.venv` and writes `server/.env` with a random secret. An `.env` that is already there is kept. `admin:create` asks for an email, password and role. Then open <http://localhost:5173>, and <http://localhost:5173/admin> to administer.

To use Atlas, put its connection string in `MONGODB_URI` in `server/.env` before `admin:create`.

The project was first called Relief. The database and two cookies keep that name, so that existing data and sign-ins go on working.

Keep `package-lock.json`. Some npm 11 versions crash when they install this project without it.

### What works without keys

| Service | Without a key |
| --- | --- |
| AI moderation | Only the basic rules run. Locally, `setup` publishes whatever passes them. In production the default is to hold **every** message for an administrator. |
| AI moderation, for profile photos | The option is hidden, and everyone has a drawn face |
| GIPHY | The GIF button is hidden |
| Turnstile (CAPTCHA) | Never asked for; rate limits still apply |
| Redis | Limits and cache are kept in memory. Production refuses to start without it. |
| AdSense | Sponsored ads work; AdSense ads are not shown |

[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) explains how to get each key. They all go in `server/.env`, which is never committed.

## Commands

| | |
| --- | --- |
| `npm run setup` | Install the Python packages; run it again when `server/requirements*.txt` change |
| `npm run dev` | API on 4000, site on 5173, both reload |
| `npm run build` | Build the site into `client/dist` |
| `npm start` | Run the API |
| `npm run admin:create` | Add an administrator, or reset one's password and role |
| `npm run lint` | Check the code |
| `npm test` | API and component tests |
| `npm run test:e2e` | Browser tests, desktop and mobile |

Tests start their own temporary MongoDB and never touch your data. They use an installed `mongod`. Browser tests download one if there is none; for the API tests, set `MONGOD` to its path or `TEST_MONGODB_URI` to a server. Browser tests use Edge on Windows; elsewhere run `npx playwright install chromium` once. To run the API tests against a real Redis, set `TEST_REDIS_URL` to a **disposable** instance (it is emptied).

## Documentation

- [Architecture](docs/ARCHITECTURE.md): how it fits together and why
- [API](docs/API.md): every endpoint
- [Security and privacy](docs/SECURITY.md): protections, data collected, known limits
- [Deployment](docs/DEPLOYMENT.md): Vercel, Atlas, Upstash Redis, keys (all free plans)
- [Checklist](docs/CHECKLIST.md): what is done, and what to do before launch

## License

Copyright © 2026 Krinal Gami. All rights reserved. The code is public to read, but you may not copy,
reuse or run it as your own service without written permission. See [LICENSE](LICENSE).
