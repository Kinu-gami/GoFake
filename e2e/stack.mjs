// Everything the browser tests need, isolated from your own data: a temporary MongoDB, a
// stand-in for GIPHY, the real API, and the built client. Started by playwright.config.js.
import crypto from 'node:crypto';
import { once } from 'node:events';
import http from 'node:http';
import { MongoClient } from 'mongodb';
import { preview } from 'vite';
import { startPython } from '../scripts/python.mjs';
import { startTemporaryMongo } from './mongo.js';

const { E2E_API_PORT, E2E_WEB_PORT, E2E_GIPHY_PORT, E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD } = process.env;

const gif = (id) => ({
  id,
  title: `${id} GIF`,
  rating: 'g',
  username: 'artist',
  url: `https://giphy.com/gifs/${id}`,
  images: {
    downsized: { url: `https://media1.giphy.com/media/${id}/giphy.gif`, width: '400', height: '300' },
    fixed_width: { url: `https://media1.giphy.com/media/${id}/200w.gif`, width: '200', height: '150' },
    fixed_width_still: { url: `https://media1.giphy.com/media/${id}/200w_s.gif` },
  },
});
// Stands in for OpenAI too. It is unsure about threats to kill and about photos in messages, and finds nothing else wrong.
async function judge(req, res) {
  let body = '';
  for await (const chunk of req) body += chunk;
  const { input } = JSON.parse(body);
  const text = input.find((part) => part.type === 'text')?.text;
  const photo = input.some((part) => part.type === 'image_url');
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify({ results: [{ category_scores: { sexual: text && photo ? 0.3 : 0, 'harassment/threatening': /kill him/.test(text) ? 0.6 : 0 } }] }));
}
http
  .createServer((req, res) => {
    const url = new URL(req.url, 'http://stub');
    if (url.pathname === '/v1/moderations') return judge(req, res);
    const id = url.pathname.match(/^\/v1\/gifs\/(?!search$)(\w+)$/)?.[1];
    const query = url.searchParams.get('q')?.replace(/\W/g, '');
    const data = id ? gif(id) : [1, 2, 3, 4].map((n) => gif(`${query}${n}`));
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ data, pagination: { total_count: 4, count: 4, offset: 0 } }));
  })
  .listen(E2E_GIPHY_PORT, '127.0.0.1');

const mongo = await startTemporaryMongo();
const origin = `http://localhost:${E2E_WEB_PORT}`;
// Every setting is given here, so that server/.env cannot change any of it.
const env = {
  APP_ENV: 'development',
  LOG_LEVEL: 'warning',
  PORT: E2E_API_PORT,
  MONGODB_URI: mongo.getUri('relief_e2e'),
  SESSION_SECRET: crypto.randomBytes(32).toString('hex'),
  REDIS_URL: '',
  CLIENT_ORIGINS: origin,
  TRUST_PROXY: '0',
  GIPHY_API_KEY: 'stub',
  GIPHY_BASE_URL: `http://127.0.0.1:${E2E_GIPHY_PORT}`,
  MODERATION_PROVIDER: 'openai',
  OPENAI_API_KEY: 'stub',
  OPENAI_BASE_URL: `http://127.0.0.1:${E2E_GIPHY_PORT}`,
  TURNSTILE_SITE_KEY: '',
  TURNSTILE_SECRET_KEY: '',
  SENTRY_DSN: '',
  RATE_LIMIT_MULTIPLIER: '100',
  SERVERLESS: process.env.E2E_SERVERLESS ?? '', // 'true' runs the API as on Vercel
};

const admin = { ADMIN_EMAIL: E2E_ADMIN_EMAIL, ADMIN_PASSWORD: E2E_ADMIN_PASSWORD, ADMIN_ROLE: 'admin' };
const [created] = await once(startPython(['scripts/create_admin.py'], { env: { ...env, ...admin } }), 'exit');
if (created !== 0) process.exit(1);

// Enough older messages for infinite scrolling. Everything else is written through the interface.
const LINES = [
  "I still set the table for two.",
  "Passed the exam. Haven't told anyone, because nobody knew I was retaking it.",
  "I'm tired of being the strong one.",
  "To the person who waved back at me on the train this morning even though I was waving at someone else: you have no idea how much I needed that. I had been rehearsing a difficult conversation for an hour and you made me laugh out loud.",
  "My dad called me by my new name today.\nFirst time.\nI had to mute the phone.",
];
const client = await MongoClient.connect(env.MONGODB_URI);
await client.db().collection('messages').insertMany(
  Array.from({ length: 45 }, (_, i) => ({
    content: i < LINES.length ? LINES[i] : `An older thought, number ${i}.`,
    displayName: ['Anonymous', 'M.', 'window seat', 'Anonymous', 'J'][i % 5],
    status: 'APPROVED',
    submissionKey: `seed-${i}`,
    gif: null,
    reportCount: 0,
    createdAt: new Date(Date.now() - (i + 1) * 3_600_000),
    publishedAt: new Date(Date.now() - (i + 1) * 3_600_000),
    reactionCounts: { love: (i * 7) % 23, support: (i * 5) % 17, funny: i % 3, like: (i * 3) % 11 },
  })),
);
await client.close();

const api = startPython(['-m', 'app'], { env });
api.on('exit', (code) => process.exit(code ?? 1));
for (const signal of ['SIGINT', 'SIGTERM', 'exit']) process.on(signal, () => (api.kill(), signal === 'exit' || process.exit()));

const ready = () => fetch(`http://127.0.0.1:${E2E_API_PORT}/api/health/ready`).then((res) => res.ok, () => false);
while (!(await ready())) await new Promise((done) => setTimeout(done, 200));

await preview({
  root: new URL('../client', import.meta.url).pathname.replace(/^\/(\w:)/, '$1'),
  preview: { port: Number(E2E_WEB_PORT), strictPort: true, proxy: { '/api': `http://localhost:${E2E_API_PORT}` } },
});
console.log(`Ready at ${origin}`);
