import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { api } from '../services/api.js';

// A feed is "all", "following", or one of the others that api.feed() knows.
const FEEDS = ['feed'];
const LIVE = ['live-feed'];
const COMMENTS = ['comments'];
const EVERY = 10_000; // the server keeps the first page ready, so asking often is cheap

// Something published by this visitor can appear both where it was added and in a refetched page.
export const everyItemOnce = (data) => {
  const seen = new Set();
  return data.pages.flatMap((p) => p.items).filter((m) => !seen.has(m.id) && seen.add(m.id));
};

export const useFeed = (source) =>
  useInfiniteQuery({
    queryKey: [...FEEDS, source],
    queryFn: ({ pageParam, signal }) => api.feed({ source, cursor: pageParam, signal }),
    initialPageParam: null,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    select: everyItemOnce,
    refetchOnWindowFocus: false, // useLiveFeed does this without moving the page
  });

const editPages = (data, edit) => data && { ...data, pages: data.pages.map((p, i) => ({ ...p, items: edit(p.items, i) })) };

/** The same message can be in several feeds, so it changes in all of them. Comments are messages too. */
const editMessage = (client, id, change) => {
  for (const queryKey of [FEEDS, COMMENTS]) client.setQueriesData({ queryKey }, (data) => editPages(data, (items) => items.map((m) => (m.id === id ? { ...m, ...change(m) } : m))));
};

/** An answer already on its way would undo a change made now. Comments still loading for the first time go on. */
const dropLateAnswers = (client) =>
  Promise.all([
    client.cancelQueries({ queryKey: LIVE }),
    client.cancelQueries({ queryKey: COMMENTS, predicate: (query) => query.state.data !== undefined && !query.state.fetchMeta?.fetchMore }),
  ]);

/**
 * Brings the loaded feed up to date with the newest page from the server: current counts, new
 * messages if `insert`, and without messages that were there last time (`before`) and have been removed.
 */
export function mergeNewest(data, newest, before, insert) {
  const latest = new Map(newest.items.map((m) => [m.id, m]));
  const known = new Set(data.pages.flatMap((p) => p.items).map((m) => m.id));
  const unseen = newest.items.filter((m) => !known.has(m.id));
  // More than a page arrived meanwhile, so there is a gap. Start again from the top.
  if (insert && newest.nextCursor && unseen.length === newest.items.length) return { pages: [newest], pageParams: [null] };
  const oldest = newest.nextCursor ? newest.items.at(-1)?.publishedAt ?? '' : '';
  const gone = (m) => before.has(m.id) && !latest.has(m.id) && m.publishedAt > oldest;
  return {
    ...data,
    pages: data.pages.map((p, i) => ({
      ...p,
      items: [...(insert && i === 0 ? unseen : []), ...p.items.filter((m) => !gone(m)).map((m) => latest.get(m.id) ?? m)],
    })),
  };
}

/**
 * Keeps the feed live while the page is open. `canInsert` says whether new messages may appear by
 * themselves; otherwise they wait, so that nobody loses their place. Returns how many wait.
 */
export function useLiveFeed(source, messages, canInsert) {
  const client = useQueryClient();
  const before = useRef(new Set());
  const { data: newest, dataUpdatedAt } = useQuery({
    queryKey: [...LIVE, source],
    queryFn: ({ signal }) => api.feed({ source, signal }),
    enabled: Boolean(messages),
    initialData: null, // the feed itself has just loaded, so the first round can wait
    staleTime: EVERY / 2,
    refetchInterval: EVERY,
    retry: false, // the next round is the retry
  });

  function merge(insert) {
    client.setQueryData([...FEEDS, source], (data) => data && mergeNewest(data, newest, before.current, insert));
    before.current = new Set(newest.items.map((m) => m.id));
  }
  useEffect(() => {
    if (newest && !client.isMutating({ mutationKey: ['react'] })) merge(canInsert());
    // Once per answer from the server, whether or not it differs from the last one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataUpdatedAt]);

  // What the feed opened with counts as seen too, so that it goes if it is deleted before the first
  // round. After the effect above, which may be looking at an answer from an earlier visit.
  const loaded = Boolean(messages);
  useEffect(() => {
    if (loaded) before.current = new Set([...before.current, ...messages.map((m) => m.id)]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, source]);

  const known = new Set(messages?.map((m) => m.id));
  return { waiting: newest?.items.filter((m) => !known.has(m.id)).length ?? 0, showWaiting: () => merge(true) };
}

export function useAddToFeed() {
  const client = useQueryClient();
  return (message) => {
    if (message.question) client.invalidateQueries({ queryKey: ['question'] });
    for (const source of ['all', message.author && `@${message.author.username}`, message.question && `?${message.question.day}`]) {
      const key = [...FEEDS, source];
      if (client.getQueryData(key)) client.setQueryData(key, (data) => editPages(data, (items, page) => (page === 0 ? [message, ...items] : items)));
      else if (source === 'all') client.invalidateQueries({ queryKey: key });
    }
  };
}

/** What the counts become when `next` replaces `current`. `null` means no reaction. */
export function applyReaction(counts, current, next) {
  const result = { ...counts };
  if (current) result[current] = Math.max(0, result[current] - 1);
  if (next) result[next] += 1;
  return result;
}

export function useReact(message) {
  const client = useQueryClient();
  return useMutation({
    // Queued one after another per message, so quick taps finish in the order they were made.
    scope: { id: `react-${message.id}` },
    mutationKey: ['react'],
    mutationFn: (type) => api.react(message.id, type),
    onMutate: (type) => {
      dropLateAnswers(client);
      editMessage(client, message.id, (m) => ({ myReaction: type, reactionCounts: applyReaction(m.reactionCounts, m.myReaction, type) }));
      return { myReaction: message.myReaction, reactionCounts: message.reactionCounts };
    },
    onError: (_err, _type, before) => before && editMessage(client, message.id, () => before),
    onSuccess: (result) => editMessage(client, message.id, () => result),
  });
}

/** A guess at which claim is the lie. The answer comes back with it. */
export function useGuess(message) {
  const client = useQueryClient();
  return useMutation({
    mutationKey: ['react'], // so that an older answer from the live feed is not shown over it
    mutationFn: (claim) => api.guess(message.id, claim),
    onMutate: () => client.cancelQueries({ queryKey: LIVE }),
    onSuccess: (game) => editMessage(client, message.id, () => ({ game })),
  });
}

const commentsKey = (messageId) => [...COMMENTS, messageId];

export const useComments = (messageId) =>
  useInfiniteQuery({
    queryKey: commentsKey(messageId),
    queryFn: ({ pageParam, signal }) => api.comments({ id: messageId, cursor: pageParam, signal }),
    initialPageParam: null,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    select: everyItemOnce,
    refetchInterval: EVERY,
  });

/** Comments read downwards, so a new one goes at the end. */
export function useAddComment(messageId) {
  const client = useQueryClient();
  return (comment) => {
    client.setQueryData(commentsKey(messageId), (data) => data && {
      ...data,
      pages: data.pages.map((p, i) => (i === data.pages.length - 1 ? { ...p, items: [...p.items, comment] } : p)),
    });
    editMessage(client, messageId, (m) => ({ commentCount: (m.commentCount ?? 0) + 1 }));
  };
}

// --- One's own messages and comments --------------------------------------------

/** Changes or removes something everywhere it is on screen, and in answers that are waiting to be shown. */
async function replaceEverywhere(client, edit) {
  await dropLateAnswers(client);
  for (const queryKey of [FEEDS, COMMENTS]) client.setQueriesData({ queryKey }, (data) => editPages(data, edit));
  client.setQueriesData({ queryKey: LIVE }, (data) => data && { ...data, items: edit(data.items) });
}

export function useEditMessage({ id }) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (content) => api.editMessage(id, content),
    onSuccess: async ({ message }) => {
      const { content, truncated, edited } = message;
      client.removeQueries({ queryKey: ['message', id] }); // the rest of a long one
      await replaceEverywhere(client, (items) => items.map((m) => (m.id === id ? { ...m, content, truncated, edited } : m)));
    },
  });
}

/** `parentId` is the message a comment belongs to. */
export function useDeleteMessage({ id }, parentId) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => api.deleteMessage(id),
    onSuccess: async () => {
      await replaceEverywhere(client, (items) => items.filter((m) => m.id !== id));
      if (parentId) editMessage(client, parentId, (m) => ({ commentCount: Math.max(0, (m.commentCount ?? 0) - 1) }));
      else client.invalidateQueries({ queryKey: ['question'] });
    },
  });
}
