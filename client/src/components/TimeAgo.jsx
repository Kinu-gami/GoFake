import { useEffect, useState } from 'react';
import { fullDate, timeAgo } from '../utils/time.js';

/** "2 minutes ago", and it keeps counting while the page stays open. */
export function TimeAgo({ value }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return <time dateTime={value} title={fullDate(value)} className="shrink-0 text-muted">{timeAgo(value, now)}</time>;
}
