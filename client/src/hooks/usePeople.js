import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { api } from '../services/api.js';
import { everyItemOnce } from './useFeed.js';
import { useToast } from './useToast.jsx';

const ME = ['me'];
const CHATS = ['chats'];

/** The fake this browser wears: { profile, unread, news }, with how many chats and notices are new. `profile` is null without one, and undefined until known. */
export function useMe() {
  const { data } = useQuery({
    queryKey: ME,
    queryFn: api.me,
    staleTime: 10_000,
    refetchInterval: ({ state }) => (state.data?.profile ? 12_000 : false),
    refetchOnWindowFocus: true,
  });
  return { profile: data?.profile, unread: data?.unread ?? 0, news: data?.news ?? 0 };
}

/** After putting a fake on, or taking it off, everything on the page is seen by someone else. */
export function useWear() {
  const client = useQueryClient();
  return (profile) => {
    client.setQueryData(ME, { profile, unread: 0, news: 0 });
    client.removeQueries({ predicate: (q) => !['me', 'config', 'ads', 'admin'].includes(q.queryKey[0]), type: 'inactive' });
    client.invalidateQueries({ predicate: (q) => !['config', 'ads', 'admin'].includes(q.queryKey[0]) });
  };
}

/** Wraps something only a fake can do. Anyone else is first taken to make one, and then brought back. */
export function useNeedsFake() {
  const { profile } = useMe();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  return (act) => {
    if (profile) act();
    else if (profile === null) navigate('/go-fake', { state: { next: pathname } }); // undefined: not known yet
  };
}

export const usePerson = (username) => useQuery({ queryKey: ['person', username.toLowerCase()], queryFn: () => api.person(username) });

const pages = (queryKey, queryFn) => ({
  queryKey,
  queryFn: ({ pageParam, signal }) => queryFn({ cursor: pageParam, signal }),
  initialPageParam: null,
  getNextPageParam: (last) => last.nextCursor ?? undefined,
  select: everyItemOnce,
});
export const usePeople = (q) => useInfiniteQuery({ ...pages(['people', q], (page) => api.people({ q, ...page })), placeholderData: (before) => before });
export const useFollows = (username, side) => useInfiniteQuery(pages(['follows', username, side], (page) => api.follows({ username, side, ...page })));

export function useFollow() {
  const client = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: ({ username, follow }) => api.follow(username, follow),
    onSuccess: (person) => {
      client.setQueryData(['person', person.username.toLowerCase()], (before) => before && { ...before, ...person });
      client.setQueriesData({ queryKey: ['people'] }, (data) => data && {
        ...data,
        pages: data.pages.map((p) => ({ ...p, items: p.items.map((x) => (x.id === person.id ? { ...x, iFollow: person.iFollow } : x)) })),
      });
      for (const queryKey of [['person'], ['follows'], ['feed', 'following'], ['live-feed', 'following']]) client.invalidateQueries({ queryKey });
    },
    onError: (err) => toast.error(err.message),
  });
}

export function useBlock() {
  const client = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: ({ username, block }) => api.block(username, block),
    onSuccess: (_result, { username, block }) => {
      toast.success(block ? `You won't see ${username} any more.` : `${username} is unblocked.`);
      client.invalidateQueries({ predicate: (q) => !['config', 'ads', 'admin'].includes(q.queryKey[0]) });
    },
    onError: (err) => toast.error(err.message),
  });
}

/** What others did. Looking at it is what marks it as seen; what was new stays marked until next time. */
export function useNotices() {
  const client = useQueryClient();
  const { news } = useMe();
  const query = useQuery({ queryKey: ['notices'], queryFn: api.notices, staleTime: 0 });
  const { refetch, dataUpdatedAt } = query;
  useEffect(() => {
    if (news > 0) refetch();
  }, [news, refetch]);
  useEffect(() => {
    if (!dataUpdatedAt) return;
    api.noticesSeen().then(() => client.setQueryData(ME, (me) => me && { ...me, news: 0 }), () => {});
  }, [client, dataUpdatedAt]);
  return query;
}

// --- Fake of the week ---------------------------------------------------------

export const useCrown = () => useQuery({ queryKey: ['crown'], queryFn: api.crown });

export function useVote() {
  const client = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: ({ username, vote }) => api.vote(username, vote),
    onSuccess: (crown, { username, vote }) => {
      client.setQueryData(['crown'], crown);
      client.invalidateQueries({ queryKey: ['person'] });
      if (vote) toast.success(`Your vote this week is for ${username}.`);
    },
    onError: (err) => toast.error(err.message),
  });
}

// --- Chats --------------------------------------------------------------------

export const useChats = () => useQuery({ queryKey: CHATS, queryFn: api.chats, refetchInterval: 8_000, refetchOnWindowFocus: true });

const chatKey = (id) => ['chat', id];

/** One conversation, oldest first, with { chat, messages } kept live. */
export function useChat(id) {
  const client = useQueryClient();
  const query = useInfiniteQuery({
    queryKey: chatKey(id),
    queryFn: ({ pageParam }) => api.chat(id, pageParam),
    initialPageParam: null,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    select: (data) => ({ chat: data.pages[0].chat, messages: everyItemOnce({ pages: [...data.pages].reverse() }) }),
    refetchInterval: ({ state }) => (state.error?.status === 404 ? false : 3_000),
    refetchOnWindowFocus: true,
  });
  const unread = query.data?.chat.unread;
  const { dataUpdatedAt } = query; // so that coming back to a hidden tab counts as reading too
  useEffect(() => {
    if (!unread || document.hidden) return;
    api.readChat(id).then(() => client.invalidateQueries({ queryKey: ME }), () => {});
  }, [client, id, unread, dataUpdatedAt]);
  return query;
}

export function useAddToChat(id) {
  const client = useQueryClient();
  return (message) => {
    client.setQueryData(chatKey(id), (data) => data && { ...data, pages: data.pages.map((p, i) => (i ? p : { ...p, items: [...p.items.filter((m) => m.id !== message.id), message] })) });
    client.invalidateQueries({ queryKey: CHATS });
  };
}

export function useChatChange(id) {
  const client = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: (change) => (change === 'accept' ? api.acceptChat(id) : api.deleteChat(id)),
    onSuccess: (_result, change) => {
      if (change === 'accept') client.invalidateQueries({ queryKey: chatKey(id) });
      for (const queryKey of [ME, CHATS, ['person']]) client.invalidateQueries({ queryKey });
    },
    onError: (err) => toast.error(err.message),
  });
}
