import { useParams } from 'react-router';
import { MessageCard } from '../components/MessageCard.jsx';
import { useFeed } from '../hooks/useFeed.js';
import { useTitle } from '../hooks/useTitle.js';
import NotFound from './NotFound.jsx';

/** One message with its comments open. */
export default function Message() {
  const { id } = useParams();
  const feed = useFeed(`#${id}`); // a feed of one, so that reactions, guesses and comments work as everywhere
  useTitle('Message');
  if (feed.isPending) return <p role="status" className="py-16 text-center text-muted">Loading…</p>;
  if (feed.error?.status === 404 || feed.error?.status === 400 || feed.data?.length === 0) return <NotFound title="That message is gone">It may have been removed.</NotFound>;
  if (feed.isError && !feed.data)
    return (
      <div role="alert" className="card p-8 text-center">
        <p>{feed.error.message}</p>
        <button type="button" onClick={() => feed.refetch()} className="btn-quiet mt-4">Try again</button>
      </div>
    );
  return <div className="mx-auto max-w-2xl"><h1 className="sr-only">Message</h1><MessageCard message={feed.data[0]} open /></div>;
}
