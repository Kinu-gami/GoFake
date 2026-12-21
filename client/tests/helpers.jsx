import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { vi } from 'vitest';
import { ToastProvider } from '../src/hooks/useToast.jsx';
import { api, ApiError } from '../src/services/api.js';

export const message = (overrides = {}) => ({
  id: 'a'.repeat(24),
  displayName: 'Anonymous',
  author: null,
  content: 'Hello',
  truncated: false,
  gif: null,
  question: null,
  game: null,
  publishedAt: new Date().toISOString(),
  reactionCounts: { love: 0, support: 0, funny: 0, like: 0 },
  myReaction: null,
  ...overrides,
});
export const fake = (overrides = {}) => ({
  id: 'f'.repeat(24),
  username: 'CaptainNoodle',
  description: 'Retired pirate.',
  location: 'Under your sofa',
  avatar: { color: 0, shape: 0, eyes: 0, mouth: 0, extra: 0 },
  joinedAt: '2026-12-01T00:00:00Z',
  ...overrides,
});
export const gif = { provider: 'giphy', id: 'hug1', url: 'https://media.giphy.com/hug1.gif', previewUrl: 'https://media.giphy.com/hug1s.gif', stillUrl: null, width: 200, height: 150, title: 'A hug', sourceUrl: 'https://giphy.com/hug1' };
export const fail = (code, text = 'Nope', extra = {}) => new ApiError({ code, message: text, status: code === 'NETWORK' ? 0 : 422, ...extra });

/** Replaces the network layer only; everything above it is the real thing. */
export function stubApi(overrides = {}) {
  const defaults = {
    config: async () => ({ gifsEnabled: true, captchaSiteKey: null }),
    countVisit: async () => {},
    ads: async () => ({ feedFrequency: 3, placements: { feed: [], banner: [], sidebar: [] } }),
    me: async () => ({ profile: null, unread: 0, news: 0 }),
    question: async () => ({ day: '2026-12-19', text: 'What is your evil plan, step one?', answers: 0, isToday: true }),
    feed: async () => ({ items: [], nextCursor: null }),
    publish: async (m) => ({ status: 'APPROVED', message: message({ content: m.content }), support: false }),
    searchGifs: async () => ({ gifs: [gif], nextOffset: null }),
  };
  return Object.fromEntries(Object.entries({ ...defaults, ...overrides }).map(([name, fn]) => [name, vi.spyOn(api, name).mockImplementation(fn)]));
}

export function show(ui, path = '/') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return {
    user: userEvent.setup(),
    ...render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[path]}><ToastProvider>{ui}</ToastProvider></MemoryRouter>
      </QueryClientProvider>,
    ),
  };
}
