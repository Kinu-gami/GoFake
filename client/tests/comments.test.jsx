import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Composer } from '../src/components/Composer.jsx';
import { Feed } from '../src/components/Feed.jsx';
import { mergeNewest } from '../src/hooks/useFeed.js';
import { fail, gif, message, show, stubApi } from './helpers.jsx';

const id = (n) => String(n).padStart(24, '0');
const PICTURE = 'data:image/jpeg;base64,cGhvdG8=';

// jsdom cannot draw, decode pictures or reach a camera.
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ fillRect() {}, drawImage() {} });
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(PICTURE);
  vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 3200, height: 1600, close() {} })));
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete navigator.mediaDevices;
});

it('shows comments when asked, and adds a new one at the end', async () => {
  const { comment } = stubApi({
    feed: async () => ({ items: [message({ commentCount: 1 })], nextCursor: null }),
    comments: async () => ({ items: [message({ id: id(1), content: 'I hear you.', displayName: 'Jo' })], nextCursor: null }),
    comment: async (_id, c) => ({ status: 'APPROVED', message: message({ id: id(2), content: c.content }), support: false }),
  });
  const { user } = show(<Feed source="all" empty={{ title: "It's quiet here.", text: '' }} />);
  await user.click(await screen.findByRole('button', { name: 'Comments, 1' }));
  const area = screen.getByRole('region', { name: 'Comments' });
  expect(await within(area).findByText('I hear you.')).toBeInTheDocument();
  await user.type(within(area).getByLabelText('Your comment'), 'Me too');
  await user.click(within(area).getByRole('button', { name: 'Comment' }));
  await waitFor(() => expect(within(area).getAllByRole('listitem')).toHaveLength(2));
  expect(within(area).getAllByRole('listitem')[1]).toHaveTextContent('Me too');
  expect(comment.mock.calls[0]).toMatchObject([message().id, { content: 'Me too', photo: null }]);
  expect(screen.getByRole('button', { name: 'Comments, 2' })).toBeInTheDocument();
});

it('uploads a photo smaller than it was, in place of a GIF', async () => {
  const { publish } = stubApi({ publish: async () => ({ status: 'PENDING_REVIEW', message: null, support: false }) });
  const { user } = show(<Composer onAdd={() => {}} />);
  await user.click(await screen.findByRole('button', { name: 'Add GIF' }));
  await user.type(await screen.findByLabelText('Search GIFs'), 'hug{Enter}');
  await user.click(await screen.findByRole('button', { name: gif.title }));
  fireEvent.change(screen.getByTestId('photo-file'), { target: { files: [new File(['x'], 'me.jpg', { type: 'image/jpeg' })] } });
  const preview = await screen.findByAltText('The photo you added');
  expect([preview.width, preview.height]).toEqual([1600, 800]);
  expect(screen.queryByRole('button', { name: 'Remove GIF' })).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Publish' }));
  expect(await screen.findByText(/will read this one before/)).toBeInTheDocument();
  expect(publish.mock.calls[0][0]).toMatchObject({ photo: 'cGhvdG8=', gif: null });
});

it('explains a file that is not a photo', async () => {
  stubApi();
  createImageBitmap.mockRejectedValueOnce(new Error('no'));
  show(<Composer onAdd={() => {}} />);
  fireEvent.change(screen.getByTestId('photo-file'), { target: { files: [new File(['x'], 'a.txt')] } });
  expect(await screen.findByRole('alert')).toHaveTextContent("couldn't be opened as a photo");
});

it('takes a photo with the camera and switches the camera off', async () => {
  const stop = vi.fn();
  const getUserMedia = vi.fn().mockRejectedValueOnce(Object.assign(new Error(), { name: 'NotAllowedError' }));
  getUserMedia.mockResolvedValue({ getTracks: () => [{ stop }] });
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia, enumerateDevices: async () => [] } });
  stubApi();
  const { user } = show(<Composer onAdd={() => {}} />);
  await user.click(screen.getByRole('button', { name: 'Use camera' }));
  expect(await screen.findByText(/blocking the camera/)).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Try again' }));
  fireEvent.loadedData(await screen.findByLabelText('Camera preview'));
  await waitFor(() => expect(getUserMedia).toHaveBeenCalledTimes(2));
  await act(async () => {});
  await user.click(screen.getByRole('button', { name: 'Take photo' }));
  expect(stop).toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Use this photo' }));
  expect(screen.getByAltText('The photo you added')).toHaveAttribute('src', PICTURE);
  expect(getUserMedia.mock.calls[1][0].audio).toBe(false);
});

const at = (n, more = {}) => message({ id: id(n), publishedAt: `2026-01-01T00:00:${String(n).padStart(2, '0')}.000Z`, ...more });
const feedOf = (...items) => ({ pages: [{ items, nextCursor: null }], pageParams: [null] });
const ids = (data) => data.pages.flatMap((p) => p.items).map((m) => Number(m.id));

it('brings the feed up to date without a refresh', () => {
  const old = feedOf(at(3), at(2), at(1));
  const before = new Set([id(3), id(2)]);
  const newest = { items: [at(4), at(2, { commentCount: 5 })], nextCursor: 'more' };
  const merged = mergeNewest(old, newest, before, true);
  expect(ids(merged)).toEqual([4, 2, 1]); // 4 is new, 3 was removed, 1 is older than this page
  expect(merged.pages[0].items[1].commentCount).toBe(5);
  expect(ids(mergeNewest(old, newest, before, false))).toEqual([2, 1]);
  // A message this visitor has just published may not be in the answer yet.
  expect(ids(mergeNewest(feedOf(at(9), at(2)), newest, before, false))).toEqual([9, 2]);
  expect(ids(mergeNewest(old, { items: [at(9), at(8)], nextCursor: 'more' }, before, true))).toEqual([9, 8]);
});

it('asks for new messages while the page is open', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    let items = [at(1)];
    stubApi({ feed: async () => ({ items, nextCursor: null }) });
    show(<Feed source="all" empty={{ title: "It's quiet here.", text: '' }} />);
    expect(await screen.findAllByRole('article')).toHaveLength(1);
    items = [at(2, { content: 'Just arrived' }), at(1)];
    await act(() => vi.advanceTimersByTimeAsync(10_500));
    expect(await screen.findByText('Just arrived')).toBeInTheDocument();
  } finally {
    vi.useRealTimers();
  }
});

it('likes a comment and takes it back, and undoes a like that did not arrive', async () => {
  const counts = (like) => ({ love: 0, support: 0, funny: 0, like });
  const { react } = stubApi({
    feed: async () => ({ items: [message({ content: 'Hello', commentCount: 1 })], nextCursor: null }),
    comments: async () => ({ items: [message({ id: id(1), content: 'I hear you.', reactionCounts: counts(1) })], nextCursor: null }),
    react: async (_id, type) => ({ myReaction: type, reactionCounts: counts(type ? 2 : 1) }),
  });
  const { user } = show(<Feed source="all" empty={{ title: "It's quiet here.", text: '' }} />);
  await user.click(await screen.findByRole('button', { name: 'Comments, 1' }));
  await user.click(await screen.findByRole('button', { name: 'Like this comment, 1' }));
  const liked = await screen.findByRole('button', { name: 'Like this comment, 2', pressed: true });
  expect(react).toHaveBeenLastCalledWith(id(1), 'like');
  await user.click(liked);
  await screen.findByRole('button', { name: 'Like this comment, 1', pressed: false });
  expect(react).toHaveBeenLastCalledWith(id(1), null);
  react.mockRejectedValueOnce(fail('NETWORK', 'No internet.'));
  await user.click(screen.getByRole('button', { name: 'Like this comment, 1' }));
  expect(await screen.findByText('No internet.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Like this comment, 1', pressed: false })).toBeInTheDocument();
});
