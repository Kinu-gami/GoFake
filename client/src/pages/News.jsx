import { Crown, Eye, Heart } from 'lucide-react';
import { Link, Navigate } from 'react-router';
import { Portrait } from '../components/Portrait.jsx';
import { TimeAgo } from '../components/TimeAgo.jsx';
import { useMe, useNotices } from '../hooks/usePeople.js';
import { useTitle } from '../hooks/useTitle.js';

const Who = ({ children }) => <strong className="wrap-anywhere">{children}</strong>;
const times = (count, one, many) => (count === 1 ? one : `${count} ${many}`);
// Reactions and guesses have no names, because nobody can see who they came from.
const KINDS = {
  follow: { says: ({ from }) => <><Who>{from.username}</Who> follows you.</>, to: ({ from }) => `/u/${from.username}` },
  comment: { says: ({ from, name }) => <><Who>{from?.username ?? name}</Who> commented on your message.</> },
  reaction: { icon: Heart, says: ({ count, onComment }) => (onComment ? times(count, 'Someone liked your comment.', 'likes on your comment.') : times(count, 'Someone reacted to your message.', 'reactions to your message.')) },
  guess: { icon: Eye, says: ({ count }) => times(count, 'Someone guessed which one is your lie.', 'people guessed which one is your lie.') },
  surprise: { says: ({ from }) => <><Who>{from.username}</Who> pressed Surprise me while you were in line. You two are in a chat now.</>, to: ({ chatId }) => `/chats/${chatId}` },
  invite: { says: ({ from }) => <><Who>{from.username}</Who> came from your invite. Say hi!</>, to: ({ chatId }) => `/chats/${chatId}` },
  crown: { icon: Crown, says: () => <><Who>You are the fake of the week!</Who> The crown is yours until Sunday night.</>, to: () => '/people' },
};

export default function News() {
  useTitle("What's new");
  const { profile } = useMe();
  if (profile === undefined) return <p role="status" className="py-16 text-center text-muted">Loading…</p>;
  if (!profile) return <Navigate to="/go-fake" replace state={{ next: '/news' }} />;
  return <Notices />;
}

function Notices() {
  const notices = useNotices();
  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="text-5xl">What's new</h1>
      <div className="card mt-5 p-2">
        {notices.isPending && <p role="status" className="py-8 text-center text-muted">Loading…</p>}
        {notices.isError && !notices.data && (
          <div role="alert" className="py-8 text-center">
            <p>{notices.error.message}</p>
            <button type="button" onClick={() => notices.refetch()} className="btn-quiet mt-3">Try again</button>
          </div>
        )}
        {notices.data?.length === 0 && <p className="px-4 py-8 text-center text-muted">Nothing yet. Say something outrageous and see who answers.</p>}
        {notices.data?.length > 0 && (
          <ul>
            {notices.data.map((notice) => {
              const { icon: Icon, says, to = ({ messageId }) => `/m/${messageId}` } = KINDS[notice.kind];
              return (
                <li key={notice.id}>
                  <Link to={to(notice)} className="flex items-center gap-3 rounded-2xl p-3 hover:bg-sunken">
                    {Icon ? <span className="grid size-12 shrink-0 place-items-center rounded-full bg-pop-soft text-pop-ink"><Icon className="size-6" aria-hidden /></span> : <Portrait fake={notice.from} className="size-12" />}
                    <span className="min-w-0 flex-1">
                      <span className="block">{says(notice)}</span>
                      {notice.text && <span className="block truncate text-sm text-muted" dir="auto">{notice.text}</span>}
                    </span>
                    <span className="flex shrink-0 items-center gap-2 text-sm"><TimeAgo value={notice.at} />{notice.isNew && <span className="size-2.5 rounded-full bg-accent"><span className="sr-only">New</span></span>}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
