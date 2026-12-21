import { api } from '../services/api.js';

const KEY = 'gofake:counted';

/** Tells the server once a day that this browser opened GoFake. Only a total per day is kept. */
export function countVisit() {
  const today = new Date().toISOString().slice(0, 10);
  try {
    if (localStorage.getItem(KEY) === today) return;
    localStorage.setItem(KEY, today);
  } catch {
    return; // storage is off, so we couldn't tell tomorrow apart from today
  }
  api.countVisit().catch(() => {});
}
