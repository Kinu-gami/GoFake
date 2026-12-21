import { Link } from 'react-router';
import { Portrait } from './Portrait.jsx';

/** People, from any of the paged lists. `action` draws something at the end of a row. */
export function PeopleList({ query, empty, action, onOpen, className = '' }) {
  if (query.isPending) return <p role="status" className="py-8 text-center text-muted">Loading…</p>;
  if (query.isError && !query.data)
    return (
      <div role="alert" className="py-8 text-center">
        <p>{query.error.message}</p>
        <button type="button" onClick={() => query.refetch()} className="btn-quiet mt-3">Try again</button>
      </div>
    );
  if (!query.data.length) return <p className="py-8 text-center text-muted">{empty}</p>;
  return (
    <>
      <ul className={className}>
        {query.data.map((person) => (
          <li key={person.id} className="flex items-center gap-3 p-3">
            <Link to={`/u/${person.username}`} onClick={onOpen} className="group flex min-w-0 flex-1 items-center gap-3">
              <Portrait fake={person} className="size-14" />
              <span className="min-w-0">
                <span className="block truncate text-lg font-semibold group-hover:underline" dir="auto">{person.username}</span>
                <span className="block truncate text-sm text-muted" dir="auto">{person.description || person.location}</span>
              </span>
            </Link>
            {action?.(person)}
          </li>
        ))}
      </ul>
      {query.hasNextPage && <button type="button" onClick={() => query.fetchNextPage()} disabled={query.isFetchingNextPage} className="btn-quiet mx-auto mt-4 flex">{query.isFetchingNextPage ? 'Loading…' : 'Show more'}</button>}
    </>
  );
}
