import { Play } from 'lucide-react';
import { useState, useSyncExternalStore } from 'react';

const QUERY = '(prefers-reduced-motion: reduce)';
const subscribe = (notify) => {
  const media = window.matchMedia?.(QUERY);
  media?.addEventListener('change', notify);
  return () => media?.removeEventListener('change', notify);
};
const usePrefersStill = () => useSyncExternalStore(subscribe, () => window.matchMedia?.(QUERY).matches ?? false);

/** Reserves its space before loading, and starts still for people who prefer less motion. */
export function GifImage({ gif }) {
  const prefersStill = usePrefersStill();
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  const still = prefersStill && !playing && gif.stillUrl;
  if (failed) return <p className="rounded-2xl bg-sunken px-4 py-6 text-center text-sm text-muted">This GIF is no longer available.</p>;
  return (
    <figure className="relative w-fit max-w-full overflow-hidden rounded-2xl bg-sunken">
      <img
        src={still ? gif.stillUrl : gif.url}
        alt={gif.title}
        width={gif.width}
        height={gif.height}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="h-auto max-h-[26rem] w-auto max-w-full"
      />
      {still && (
        <button type="button" onClick={() => setPlaying(true)} aria-label="Play GIF" className="absolute inset-0 m-auto grid size-12 place-items-center rounded-full bg-shade/70 text-white">
          <Play className="size-5" aria-hidden />
        </button>
      )}
      <figcaption className="absolute right-2 bottom-2 rounded-full bg-shade/75 px-2 py-0.5 text-[0.6875rem] font-semibold text-white">
        {gif.sourceUrl ? <a href={gif.sourceUrl} target="_blank" rel="noopener noreferrer">GIPHY</a> : 'GIPHY'}
      </figcaption>
    </figure>
  );
}
