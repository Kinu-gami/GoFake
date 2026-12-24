import { Flag } from 'lucide-react';
import { useState } from 'react';
import { useAddComment, useComments } from '../hooks/useFeed.js';
import { Author } from './Author.jsx';
import { Composer } from './Composer.jsx';
import { GifImage } from './GifImage.jsx';
import { MessageText } from './MessageText.jsx';
import { OwnActions, useIsMine } from './OwnActions.jsx';
import { PhotoImage } from './PhotoImage.jsx';
import { LikeButton } from './Reactions.jsx';
import { ReportDialog } from './ReportDialog.jsx';
import { TimeAgo } from './TimeAgo.jsx';

function Comment({ comment, messageId }) {
  const mine = useIsMine(comment);
  const [reporting, setReporting] = useState(false);
  return (
    <li className="rounded-2xl bg-sunken/60 px-4 py-3">
      <div className="flex items-center gap-2 text-sm">
        <Author message={comment} face="size-7" />
        <TimeAgo value={comment.publishedAt} />
        {comment.edited && <span className="shrink-0 text-muted">· edited</span>}
        {mine ? <span className="-mr-2 ml-auto flex shrink-0"><OwnActions message={comment} parentId={messageId} /></span> : (
          <button type="button" onClick={() => setReporting(true)} aria-label="Report this comment" title="Report" className="-mr-2 ml-auto grid size-9 shrink-0 place-items-center rounded-full text-muted hover:bg-sunken hover:text-danger">
            <Flag className="size-3.5" aria-hidden />
          </button>
        )}
      </div>
      {comment.content && <MessageText message={comment} size="leading-relaxed" />}
      {comment.gif && <div className="mt-2"><GifImage gif={comment.gif} /></div>}
      {comment.photo && <div className="mt-2"><PhotoImage message={comment} className="max-h-80" /></div>}
      <div className="mt-1 flex"><LikeButton comment={comment} /></div>
      {reporting && <ReportDialog messageId={comment.id} onClose={() => setReporting(false)} />}
    </li>
  );
}

export function Comments({ messageId }) {
  const comments = useComments(messageId);
  const addComment = useAddComment(messageId);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = comments;
  return (
    <section aria-label="Comments" className="mt-4 space-y-3 border-t border-line pt-4">
      {comments.isPending && <p role="status" className="text-sm text-muted">Loading comments…</p>}
      {comments.isError && (
        <div role="alert" className="text-sm">
          <p>{comments.error.message}</p>
          <button type="button" onClick={() => (comments.data ? fetchNextPage() : comments.refetch())} className="btn-quiet mt-2">Try again</button>
        </div>
      )}
      {comments.data?.length === 0 && <p className="text-sm text-muted">No comments yet. Say something silly.</p>}
      {comments.data?.length > 0 && <ul className="space-y-2">{comments.data.map((c) => <Comment key={c.id} comment={c} messageId={messageId} />)}</ul>}
      {hasNextPage && !comments.isError && (
        <button type="button" onClick={() => fetchNextPage()} disabled={isFetchingNextPage} className="btn-quiet">{isFetchingNextPage ? 'Loading…' : 'More comments'}</button>
      )}
      <Composer messageId={messageId} onAdd={addComment} />
    </section>
  );
}
