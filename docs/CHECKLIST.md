# Checklist

## Built

- [x] Fakes with suggested names, drawn faces, descriptions and made-up locations; a password, and a secret code in case it is forgotten, instead of emails
- [x] Following, and a feed of only the people you follow
- [x] Optional profile photos, checked before they are saved
- [x] Question of the day, two truths and a lie, surprise chats with a line that waits a day, invite links, who is around, fake of the week, notifications
- [x] One-to-one chats that the other person accepts first; block, report, delete
- [x] A list of everyone for administrators: search, see their messages, ban and unban
- [x] Reported fakes are hidden after several reports, and banned or kept by an administrator
- [x] Text, emoji and GIF messages of any length, optional display name
- [x] Comments, uploaded photos and camera photos
- [x] Unclear messages can be accepted or rejected automatically
- [x] New messages appear without a refresh
- [x] Newest-first feed with cursor pages, infinite scroll, skeletons, empty and error states
- [x] One reaction and one report per browser and message
- [x] Moderation by rules, then AI, with retries and review by people; helplines for self-harm
- [x] Spam, duplicate, link, contact-detail and phishing checks; rate limits; CAPTCHA
- [x] Administration with two roles, review, reports, statistics, ads and audit log
- [x] Phone codes and recovery codes for administrators
- [x] Labelled ads in three placements with adjustable frequency
- [x] About, guidelines, privacy and terms pages
- [x] API, component and browser tests, the last on desktop and mobile

## Tested only against stand-ins

These need your keys or accounts. Try each once with real ones:

- [ ] Anthropic or OpenAI moderation, including its quality on your own examples
- [ ] A photo through that same provider
- [ ] Turnstile
- [ ] AdSense
- [x] Runs on Vercel (site and API on one address), with Atlas and Upstash Redis
- [ ] Deployed: accounts, settings and the first administrator (docs/DEPLOYMENT.md)
- [ ] The CI workflow on GitHub

## Before launch

- [ ] `MODERATION_PROVIDER` is an AI provider. The API log must not say "AI moderation is NOT configured".
- [ ] `TRUST_PROXY` measured (DEPLOYMENT.md, step 7)
- [ ] Every administrator has turned on phone codes
- [ ] Publish, react, report and sign in on the real site, from a phone too
- [ ] Someone is responsible for the review queue every day
- [ ] A lawyer has read the privacy policy and terms. They describe this software, but they are not legal advice. Both need your legal name and a contact address, and some countries require more, such as a takedown contact.
- [ ] You know who reviews photos and where illegal ones must be reported in your country
- [ ] Nobody else already uses the name GoFake: web address, app stores, trademarks
- [ ] You know whether your countries require real age checks for a site where strangers chat
- [ ] Minimum age (18) and helplines suit the countries you serve
- [ ] Spending limits and alerts set with every provider
- [ ] Atlas backups on, and one restore tried
