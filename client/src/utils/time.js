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
