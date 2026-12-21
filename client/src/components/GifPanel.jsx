import { useInfiniteQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { LIMITS } from '../constants.js';
import { api } from '../services/api.js';

const IDEAS = ['hug', 'happy dance', 'tired', 'thank you', 'crying', 'finally'];

export default function GifPanel({ onPick }) {
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), 400); // searches are metered by the provider
    return () => clearTimeout(timer);
  }, [text]);

  const search = useInfiniteQuery({
    queryKey: ['gifs', query.toLowerCase()],
    queryFn: ({ pageParam, signal }) => api.searchGifs({ q: query, offset: pageParam, signal }),
    initialPageParam: 0,
    getNextPageParam: (last) => last.nextOffset ?? undefined,
    enabled: query.length > 0,
    staleTime: 300_000,
    retry: false,
  });
  const gifs = search.data?.pages.flatMap((p) => p.gifs) ?? [];

  return (
    <div className="flex h-[min(26rem,62dvh)] flex-col">
      <label className="relative block p-3">
        <span className="sr-only">Search GIFs</span>
        <Search className="pointer-events-none absolute top-1/2 left-6 size-4 -translate-y-1/2 text-muted" aria-hidden />
        <input
          type="search"
          value={text}
          maxLength={LIMITS.GIF_QUERY_MAX}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), setQuery(text.trim()))}
          placeholder="Search GIFs"
          className="field pl-9 sm:pl-9"
        />
      </label>
      <div className="flex-1 overflow-y-auto overscroll-contain px-3" aria-busy={search.isFetching}>
        {!query && (
          <div className="flex flex-wrap gap-2">
            {IDEAS.map((idea) => (
              <button key={idea} type="button" onClick={() => (setText(idea), setQuery(idea))} className="rounded-full bg-sunken px-3 py-2 text-sm hover:bg-accent-soft">
                {idea}
              </button>
            ))}
          </div>
        )}
        {query && search.isPending && (
          <div className="grid grid-cols-2 gap-2">
            {[96, 128, 120, 88].map((h) => <div key={h} style={{ height: h }} className="animate-pulse rounded-xl bg-sunken" />)}
          </div>
        )}
        {search.isError && (
          <div role="alert" className="py-8 text-center text-sm">
            <p>{search.error.message}</p>
            <button type="button" className="btn-quiet mt-3" onClick={() => search.refetch()}>Try again</button>
          </div>
        )}
        {search.isSuccess && gifs.length === 0 && <p className="py-8 text-center text-sm text-muted">No GIFs for “{query}”. Try a simpler word.</p>}
        <ul className="columns-2 gap-2">
          {gifs.map((gif) => (
            <li key={gif.id} className="mb-2 break-inside-avoid">
              <button type="button" onClick={() => onPick(gif)} className="block w-full overflow-hidden rounded-xl bg-sunken hover:opacity-85">
                <img src={gif.previewUrl} alt={gif.title} width={gif.width} height={gif.height} loading="lazy" className="h-auto w-full" />
              </button>
            </li>
          ))}
        </ul>
        {search.hasNextPage && (
          <button type="button" onClick={() => search.fetchNextPage()} disabled={search.isFetchingNextPage} className="btn-quiet mb-3 w-full">
            {search.isFetchingNextPage ? 'Loading…' : 'More GIFs'}
          </button>
        )}
      </div>
      <p className="border-t border-line px-3 py-2 text-right text-xs font-bold tracking-wide text-muted">Powered by GIPHY</p>
    </div>
  );
}
