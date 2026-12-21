import { http } from '../services/api.js';

const data = (promise) => promise.then((res) => res.data.data);
const paged = (promise) => promise.then((res) => ({ items: res.data.data, ...res.data.meta }));

export const adminApi = {
  me: () => data(http.get('/admin/auth/me')),
  login: (body) => data(http.post('/admin/auth/login', body)),
  logout: () => http.post('/admin/auth/logout'),
  beginTwoStep: (password) => data(http.post('/admin/auth/two-step/setup', { password })),
  enableTwoStep: (code) => data(http.post('/admin/auth/two-step/enable', { code })),
  disableTwoStep: (body) => http.post('/admin/auth/two-step/disable', body),
  dashboard: () => data(http.get('/admin/dashboard')),
  analytics: (days) => data(http.get('/admin/analytics', { params: { days } })),
  moderation: () => data(http.get('/admin/moderation')),
  saveModeration: (unclear) => data(http.patch('/admin/moderation', { unclear })),
  messages: (params) => paged(http.get('/admin/messages', { params })),
  photoUrl: (id) => `${http.defaults.baseURL}/admin/messages/${id}/photo`,
  setMessageStatus: (id, status) => data(http.patch(`/admin/messages/${id}/status`, { status })),
  reports: (params) => paged(http.get('/admin/reports', { params })),
  updateReport: (id, body) => data(http.patch(`/admin/reports/${id}`, body)),
  fakes: (params) => paged(http.get('/admin/fakes', { params })),
  banFake: (id, ban) => data(http.patch(`/admin/fakes/${id}`, { ban })),
  fakeReports: (params) => paged(http.get('/admin/fakes/reports', { params })),
  decideFake: (id, ban) => data(http.patch(`/admin/fakes/reports/${id}`, { ban })),
  ads: () => paged(http.get('/admin/ads')),
  saveAd: ({ id, ...body }) => data(id ? http.patch(`/admin/ads/${id}`, body) : http.post('/admin/ads', body)),
  deleteAd: (id) => http.delete(`/admin/ads/${id}`),
  saveAdSettings: (body) => data(http.patch('/admin/ads/settings', body)),
  auditLogs: (params) => paged(http.get('/admin/audit-logs', { params })),
};
