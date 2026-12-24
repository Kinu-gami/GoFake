import axios from 'axios';

export const http = axios.create({
  baseURL: `${import.meta.env.VITE_API_URL ?? ''}/api`,
  withCredentials: true, // the cookies that remember reactions, and which fake this is
  timeout: 45_000,
});

/** Every failure reaches the interface as { code, message, status, support }. */
export class ApiError extends Error {
  constructor({ code, message, status = 0, support = false, details }) {
    super(message);
    Object.assign(this, { code, status, support, details });
  }
}
http.interceptors.response.use(undefined, (err) => {
  if (axios.isCancel(err)) throw err;
  const body = err.response?.data?.error;
  if (body) throw new ApiError({ ...body, status: err.response.status });
  throw new ApiError({
    code: 'NETWORK',
    status: err.response?.status,
    message: navigator.onLine === false
      ? "You're offline. We'll be here when you're back."
      : "We couldn't reach the server. Please try again.",
  });
});

const page = (promise) => promise.then((res) => ({ items: res.data.data, nextCursor: res.data.meta.nextCursor }));
const data = (promise) => promise.then((res) => res.data.data);

const person = (username) => `/people/${encodeURIComponent(username)}`;

export const api = {
  config: () => data(http.get('/config')),
  countVisit: (from) => http.post('/visit', from), // once a day per browser: { referrer, ref, invite }
  ads: () => data(http.get('/ads')),
  // "all", "following", "@name" for one person, "?day" for answers to a question, or "#id" for a single message.
  feed: ({ source = 'all', cursor, signal }) => {
    if (source.startsWith('#')) return data(http.get(`/messages/${source.slice(1)}`, { signal })).then((message) => ({ items: [message], nextCursor: null }));
    const path = source.startsWith('@') ? `${person(source.slice(1))}/messages` : '/messages';
    return page(http.get(path, { params: { ...(cursor && { cursor }), ...(source === 'following' && { following: true }), ...(source.startsWith('?') && { question: source.slice(1) }) }, signal }));
  },
  message: (id) => data(http.get(`/messages/${id}`)),
  publish: (message) => data(http.post('/messages', message)),
  comments: ({ id, cursor, signal }) =>
    page(http.get(`/messages/${id}/comments`, { params: cursor ? { cursor } : {}, signal })),
  comment: (id, comment) => data(http.post(`/messages/${id}/comments`, comment)),
  photoUrl: (id) => `${http.defaults.baseURL}/messages/${id}/photo`,
  react: (id, type) => data(type ? http.post(`/messages/${id}/reactions`, { type }) : http.delete(`/messages/${id}/reactions`)),
  editMessage: (id, content) => data(http.patch(`/messages/${id}`, { content })), // { message, support }; only one's own
  deleteMessage: (id) => http.delete(`/messages/${id}`),
  report: (id, reason) => data(http.post(`/messages/${id}/report`, { reason })),
  guess: (id, claim) => data(http.post(`/messages/${id}/guess`, { claim })),
  question: (day) => data(http.get(day ? `/question/${day}` : '/question')),
  searchGifs: ({ q, offset, signal }) =>
    http.get('/gifs/search', { params: { q, offset }, signal }).then((res) => ({ gifs: res.data.data, ...res.data.meta })),

  me: () => data(http.get('/me')),
  goFake: (fake) => data(http.post('/me', fake)), // { profile, code }
  changeFake: (fake) => data(http.patch('/me', fake)),
  deleteFake: () => http.delete('/me'),
  newCode: () => data(http.post('/me/code')),
  setPassword: (password) => http.put('/me/password', { password }),
  comeBack: (how) => data(http.post('/me/sign-in', how)), // { username, password } or { code }
  signOut: () => http.post('/me/sign-out'),
  blocked: () => data(http.get('/me/blocked')),
  notices: () => data(http.get('/me/notices')),
  noticesSeen: () => http.post('/me/notices/seen'),
  faceUrl: (photoId) => `${http.defaults.baseURL}/faces/${photoId}`,

  people: ({ q, cursor, signal }) => page(http.get('/people', { params: { ...(q && { q }), ...(cursor && { cursor }) }, signal })),
  person: (username) => data(http.get(person(username))),
  follows: ({ username, side, cursor, signal }) => page(http.get(`${person(username)}/${side}`, { params: cursor ? { cursor } : {}, signal })),
  follow: (username, on) => data(on ? http.post(`${person(username)}/follow`) : http.delete(`${person(username)}/follow`)),
  block: (username, on) => (on ? http.post(`${person(username)}/block`) : http.delete(`${person(username)}/block`)),
  reportPerson: (username, reason, chatId) => data(http.post(`${person(username)}/report`, { reason, ...(chatId && { chatId }) })),

  crown: () => data(http.get('/crown')),
  vote: (username, on) => data(on ? http.post(`${person(username)}/vote`) : http.delete(`${person(username)}/vote`)),

  chats: () => data(http.get('/chats')),
  surpriseChat: () => data(http.post('/chats/surprise')), // { chatId }, null until someone else asks too
  stopWaiting: () => http.delete('/chats/surprise'),
  surpriseStatus: () => data(http.get('/chats/surprise')), // { around, waiting, inLine }
  makeInvite: () => data(http.post('/me/invite')), // { token, expiresAt }
  invite: (token) => data(http.get(`/invites/${encodeURIComponent(token)}`)), // { from, isMine }
  acceptInvite: (token) => data(http.post(`/invites/${encodeURIComponent(token)}`)), // { chatId }
  startChat: (body) => data(http.post('/chats', body)), // { to, text, submissionId }
  chat: (id, before) =>
    http.get(`/chats/${id}`, { params: before ? { before } : {} }).then((res) => ({ chat: res.data.data.chat, items: res.data.data.messages, nextCursor: res.data.meta.nextCursor })),
  say: (id, body) => data(http.post(`/chats/${id}/messages`, body)), // { text, submissionId }
  acceptChat: (id) => data(http.post(`/chats/${id}/accept`)),
  readChat: (id) => http.post(`/chats/${id}/read`),
  deleteChat: (id) => http.delete(`/chats/${id}`),
};
