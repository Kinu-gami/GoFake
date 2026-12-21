# Deployment

GoFake runs entirely on **Vercel**: the site as static files, and the API as one Python function
(`api/index.py`) at `/api` on the same address. Everything below fits the free plans.

| Part | Service | Free plan |
|---|---|---|
| Site and API | Vercel (Hobby) | Non-commercial use only. Move to Pro before you earn money from GoFake. |
| Database | MongoDB Atlas (M0) | 512 MB, which also holds photos |
| Limits and cache | Upstash Redis | Enough for a small site |

Put all three in the same part of the world. `vercel.json` runs the API in Mumbai (`bom1`); choose
AWS Mumbai (`ap-south-1`) for Atlas and Upstash too, or change `regions` to match them.

## 1. MongoDB Atlas

1. Create a free **M0** cluster on AWS, Mumbai.
2. **Database Access**: add a user with a long generated password, role *Read and write to any database*.
3. **Network Access**: add `0.0.0.0/0`. Vercel has no fixed addresses, so the password is what protects it.
4. **Connect > Drivers**: copy the string and add the database name before `?`:
   `mongodb+srv://USER:PASSWORD@HOST/gofake?retryWrites=true&w=majority`. This is `MONGODB_URI`.

## 2. Upstash Redis

Create a database in Mumbai. Copy the **Redis** connection string that starts with `rediss://` (not the
REST address). This is `REDIS_URL`.

## 3. Vercel

1. **Add New > Project**, import the GitHub repository, and keep the root directory. `vercel.json` has the settings.
2. Before the first deploy, add these under **Settings > Environment Variables** (Production and Preview):

| Name | Value |
|---|---|
| `MONGODB_URI` | from step 1 |
| `REDIS_URL` | from step 2 |
| `SESSION_SECRET` | 48+ random characters: `python -c "import secrets; print(secrets.token_urlsafe(48))"` |
| `MODERATION_PROVIDER` | `openai` (its moderation check is free) or `anthropic` |
| `OPENAI_API_KEY` or `ANTHROPIC_API_KEY` | the key for that provider |
| `GIPHY_API_KEY` | optional: GIF search is off without it |
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` | optional, both or neither |

The address, `APP_ENV=production` and `CLIENT_ORIGINS` come from Vercel by themselves. Set `CLIENT_ORIGINS`
only when you add your own domain: `https://www.example.com`.

3. Deploy. Check `https://YOUR-PROJECT.vercel.app/api/health/ready`: it says `"database": true`.

## 4. The first administrator

On your computer, with the production database for this one command. In PowerShell:

```powershell
$env:MONGODB_URI = "mongodb+srv://..."; npm run admin:create; Remove-Item Env:MONGODB_URI
```

Then sign in at `/admin`.

## How it runs on Vercel

- Nothing runs between requests. The first request after a quiet spell connects to the database (a second or two).
- The background jobs (moderation retries, reaction counts, the weekly crown, clean-ups) run after requests
  have answered, at most once per interval across all instances. While nobody visits, nothing needs doing.
- Uploads are limited to 4.5 MB by Vercel. Photos are at most 3 MB, so they fit.
- The visitor's address comes from `x-real-ip`, which Vercel sets. `TRUST_PROXY` is not used there.

## Your own domain later

Add it under **Settings > Domains**, set `CLIENT_ORIGINS=https://your.domain`, and redeploy.

## Updates and rollback

Pushing to the main branch deploys. **Deployments > Promote** on an older one undoes a bad release.

## Another host

To move the API to a long-running host later (Render, Railway, a server of your own), run it with
`cd server && python -m app` and leave `SERVERLESS` unset: it then runs its own background jobs. The site then
needs `VITE_API_URL`, and both should share one domain so that cookies keep working.
