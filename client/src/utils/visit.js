import { api } from '../services/api.js';

const KEY = 'gofake:counted';

/** Only the name of the site that linked here, such as google.com. Never the page, never ourselves. */
function referringSite() {
  try {
    const site = new URL(document.referrer);
    return site.host === window.location.host ? null : site.hostname;
  } catch {
    return null;
  }
}

/** Tells the server once a day that this browser opened GoFake, and what sent it. Only daily totals are kept. */
export function countVisit() {
  const today = new Date().toISOString().slice(0, 10);
  try {
    if (localStorage.getItem(KEY) === today) return;
    localStorage.setItem(KEY, today);
  } catch {
    return; // storage is off, so we couldn't tell tomorrow apart from today
  }
  const params = new URLSearchParams(window.location.search);
  const from = {
    referrer: referringSite(),
    ref: params.get('ref') || params.get('utm_source'),
    invite: window.location.pathname.startsWith('/i/'),
  };
  api.countVisit(from).catch(() => {});
}
