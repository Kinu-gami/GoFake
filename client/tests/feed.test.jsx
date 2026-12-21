import { act, screen, waitFor, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { Feed } from '../src/components/Feed.jsx';
import { fail, gif, message, show, stubApi } from './helpers.jsx';

const id = (n) => String(n).padStart(24, '0');

it('shows messages as plain text, with their GIF', async () => {
  stubApi({ feed: async () => ({ items: [message({ content: '<b>hi</b> https://example.com', gif })], nextCursor: null }) });
  show(<Feed source="all" empty={{ title: "It's quiet here.", text: '' }} />);
  expect(screen.getByRole('status', { name: 'Loading messages' })).toBeInTheDocument();
  const card = await screen.findByRole('article');
  expect(card).toHaveTextContent('<b>hi</b> https://example.com');
  expect(within(card).getByAltText('A hug')).toHaveAttribute('src', gif.url);
  expect(card.querySelector('a[href*="example.com"]')).toBeNull();
});

it('loads the next page on scroll and never repeats a message', async () => {
  const { feed } = stubApi({
    feed: async ({ cursor }) =>
      cursor ? { items: [message({ id: id(2) }), message({ id: id(3) })], nextCursor: null } : { items: [message({ id: id(1) }), message({ id: id(2) })], nextCursor: 'next' },
  });
  show(<Feed source="all" empty={{ title: "It's quiet here.", text: '' }} />);
  expect(await screen.findAllByRole('article')).toHaveLength(2);
  act(() => IntersectionObserver.latest.enter());
  await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(3));
  expect(feed.mock.calls[1][0].cursor).toBe('next');
});

it('has an empty state, and an error state that can be retried', async () => {
  let broken = true;
  stubApi({ feed: async () => { if (broken) throw fail('NETWORK', 'Offline'); return { items: [], nextCursor: null }; } });
  const { user } = show(<Feed source="all" empty={{ title: "It's quiet here.", text: '' }} />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Offline');
  broken = false;
  await user.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText(/It's quiet here/)).toBeInTheDocument();
});

it('places a labelled ad after every third message', async () => {
  const ad = { id: 'ad', type: 'sponsored', title: 'Tea', description: '', imageUrl: null, destinationUrl: 'https://tea.example' };
  stubApi({
    feed: async () => ({ items: Array.from({ length: 7 }, (_, n) => message({ id: id(n) })), nextCursor: null }),
    ads: async () => ({ feedFrequency: 3, placements: { feed: [ad], banner: [], sidebar: [] } }),
  });
  show(<Feed source="all" empty={{ title: "It's quiet here.", text: '' }} />);
  const ads = await screen.findAllByRole('complementary', { name: 'Advertisement' });
  expect(ads).toHaveLength(2);
  expect(ads[0]).toHaveTextContent('Sponsored');
  expect(within(ads[0]).getByRole('link')).toHaveAttribute('rel', 'sponsored noopener noreferrer');
});

it('switches a reaction at once, and puts it back if the server refuses', async () => {
  const counts = { love: 2, support: 0, funny: 0, like: 1 };
  const { react } = stubApi({
    feed: async () => ({ items: [message({ reactionCounts: counts, myReaction: 'like' })], nextCursor: null }),
    react: async () => ({ myReaction: 'love', reactionCounts: { ...counts, love: 3, like: 0 } }),
  });
  const { user } = show(<Feed source="all" empty={{ title: "It's quiet here.", text: '' }} />);
  await user.click(await screen.findByRole('button', { name: 'Love, 2' }));
  expect(await screen.findByRole('button', { name: 'Love, 3' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('button', { name: 'Like, 0' })).toHaveAttribute('aria-pressed', 'false');

  react.mockRejectedValueOnce(fail('RATE_LIMITED', 'Too fast'));
  await user.click(screen.getByRole('button', { name: 'Love, 3' }));
  expect(react).toHaveBeenLastCalledWith(message().id, null);
  expect(await screen.findByText('Too fast')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Love, 3' })).toHaveAttribute('aria-pressed', 'true');
});

it('reports a message with a reason', async () => {
  const { report } = stubApi({ feed: async () => ({ items: [message()], nextCursor: null }), report: async () => ({}) });
  const { user } = show(<Feed source="all" empty={{ title: "It's quiet here.", text: '' }} />);
  await user.click(await screen.findByRole('button', { name: 'Report this message' }));
  expect(screen.getByRole('button', { name: 'Report message' })).toBeDisabled();
  await user.click(screen.getByLabelText('Harassment'));
  await user.click(screen.getByRole('button', { name: 'Report message' }));
  expect(await screen.findByText(/We will take a look/)).toBeInTheDocument();
  expect(report).toHaveBeenCalledWith(message().id, 'harassment');
});

it('opens a long message on request, and recovers when that fails', async () => {
  const whole = `The beginning. ${'And then some more. '.repeat(200)}The very end.`;
  const { message: fetchWhole } = stubApi({
    feed: async () => ({ items: [message({ content: 'The beginning.', truncated: true })], nextCursor: null }),
    message: async () => message({ content: whole }),
  });
  fetchWhole.mockRejectedValueOnce(fail('NETWORK', 'Offline'));
  const { user } = show(<Feed source="all" empty={{ title: "It's quiet here.", text: '' }} />);
  const card = await screen.findByRole('article');
  expect(card).toHaveTextContent('The beginning.…');
  expect(fetchWhole).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Read more' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Offline');
  await user.click(screen.getByRole('button', { name: 'Try again' }));
  await waitFor(() => expect(card).toHaveTextContent('The very end.'));
  await user.click(screen.getByRole('button', { name: 'Show less' }));
  expect(card).not.toHaveTextContent('The very end.');
});

it('shortens a long message this visitor just published, without asking the server', async () => {
  const { message: fetchWhole } = stubApi({
    feed: async () => ({ items: [message({ content: `${'One more line. '.repeat(200)}The very end.` })], nextCursor: null }),
    message: async () => null,
  });
  const { user } = show(<Feed source="all" empty={{ title: "It's quiet here.", text: '' }} />);
  const card = await screen.findByRole('article');
  expect(card).not.toHaveTextContent('The very end.');
  await user.click(screen.getByRole('button', { name: 'Read more' }));
  expect(card).toHaveTextContent('The very end.');
  expect(fetchWhole).not.toHaveBeenCalled();
});
