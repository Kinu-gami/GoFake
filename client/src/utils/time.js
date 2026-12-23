const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
const UNITS = [
  ['minute', 60],
  ['hour', 3600],
  ['day', 86_400],
];

export function timeAgo(value, now = Date.now()) {
  const date = new Date(value);
  const seconds = Math.max(0, (now - date.getTime()) / 1000);
  if (seconds < 60) return 'just now';
  if (seconds >= 7 * 86_400) {
    const sameYear = date.getFullYear() === new Date(now).getFullYear();
    return date.toLocaleDateString('en', { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) });
  }
  const [unit, size] = UNITS.findLast(([, s]) => seconds >= s);
  return relative.format(-Math.floor(seconds / size), unit);
}

export const fullDate = (value) => new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** "10:42 pm", also on a device set to 24 hours. */
export const clockTime = (value) => new Date(value).toLocaleTimeString('en', { hour: 'numeric', minute: '2-digit', hour12: true }).toLowerCase();

/** "Today", "Yesterday" or "Mon, Dec 21", by the reader's own calendar. */
export function dayName(value, now = Date.now()) {
  const date = new Date(value);
  const today = new Date(now);
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return 'Today';
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  const sameYear = date.getFullYear() === today.getFullYear();
  return date.toLocaleDateString('en', { weekday: 'short', month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) });
}
