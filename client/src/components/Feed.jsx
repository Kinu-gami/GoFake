import { ArrowUp } from 'lucide-react';
import { Fragment, useEffect, useRef } from 'react';
import { useFeed, useLiveFeed } from '../hooks/useFeed.js';
import { useAds } from '../hooks/useSite.js';
import { AdSlot } from './Ads.jsx';
import { MessageCard } from './MessageCard.jsx';
import { Cell, Wall } from './Wall.jsx';

const Bar = ({ className, style }) => <div className={`rounded-full bg-sunken ${className}`} style={style} />;
function Skeleton({ lines = 3 }) {
  return (
    <div className="card animate-pulse p-6" aria-hidden>
      <div className="mb-5 flex justify-between"><Bar className="h-3.5 w-24" /><Bar className="h-3.5 w-14" /></div>
      {Array.from({ length: lines }, (_, i) => <Bar key={i} className="mb-3 h-4" style={{ width: `${95 - i * 18}%` }} />)}
      <div className="mt-6 flex gap-2">{[0, 1, 2, 3].map((i) => <Bar key={i} className="h-9 w-12" />)}</div>
    </div>
  );
}

/** `source` is "all", "following" or "@name". `empty` is what to say when there is nothing: { title, text }. */
export function Feed({ source, empty }) {
  const feed = useFeed(source);
  const { feedFrequency, placements } = useAds();
  const sentinel = useRef(null);
  const top = useRef(null);
  // While the top of the feed is in view, new messages simply appear there.
  const { waiting, showWaiting } = useLiveFeed(source, feed.data, () => !top.current || top.current.getBoundingClientRect().top >= 0);
  const { hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage } = feed;
  const canAutoLoad = hasNextPage && !isFetchingNextPage && !isFetchNextPageError;

  useEffect(() => {
    if (!canAutoLoad || !sentinel.current) return undefined;
    const observer = new IntersectionObserver(([entry]) => entry.isIntersecting && fetchNextPage(), { rootMargin: '800px' });
    observer.observe(sentinel.current);
    return () => observer.disconnect();
  }, [canAutoLoad, fetchNextPage]);

  if (feed.isPending)
    return <div className="grid items-start gap-6 sm:grid-cols-2" role="status" aria-label="Loading messages"><Skeleton /><Skeleton lines={1} /><Skeleton lines={2} /><Skeleton lines={4} /></div>;

  if (feed.isError && !feed.data)
    return (
      <div role="alert" className="card p-8 text-center">
        <p className="font-semibold">The feed didn't load.</p>
        <p className="mt-1 text-sm text-muted">{feed.error.message}</p>
        <button type="button" onClick={() => feed.refetch()} className="btn-quiet mt-4">Try again</button>
      </div>
    );

  const messages = feed.data;
  if (!messages.length)
    return (
      <div className="rounded-card border-2 border-dashed border-ink/25 p-10 text-center">
        <p className="font-display text-2xl">{empty.title}</p>
        <p className="mt-1 text-muted">{empty.text}</p>
      </div>
    );

  return (
    <div ref={top} className="scroll-mt-28">
      {waiting > 0 && (
        <div role="status" className="sticky top-24 z-10 flex h-0 justify-center">
          <button type="button" onClick={() => (showWaiting(), top.current.scrollIntoView({ block: 'start' }))} className="btn-primary h-fit shadow-float">
            <ArrowUp className="size-4" aria-hidden /> {waiting === 1 ? '1 new message' : `${waiting} new messages`}
          </button>
        </div>
      )}
      <Wall>{messages.map((message, i) => {
        const turn = (i + 1) / feedFrequency;
        const ad = source === 'all' && Number.isInteger(turn) ? placements.feed[(turn - 1) % placements.feed.length] : null;
        return (
          <Fragment key={message.id}>
            <Cell><MessageCard message={message} showQuestion={!source.startsWith('?')} /></Cell>
            {ad && <Cell><AdSlot ad={ad} placement="feed" /></Cell>}
          </Fragment>
        );
      })}</Wall>
      <div ref={sentinel} />
      {isFetchingNextPage && <div className="mt-6"><Skeleton /></div>}
      {isFetchNextPageError && (
        <div role="alert" className="py-4 text-center text-sm">
          <p>{feed.error.message}</p>
          <button type="button" onClick={() => fetchNextPage()} className="btn-quiet mt-3">Load more</button>
        </div>
      )}
      {!hasNextPage && messages.length > 5 && <p className="py-6 text-center text-sm text-muted">You've read everything.</p>}
    </div>
  );
}
