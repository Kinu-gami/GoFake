import { Flag, MessageCircle } from 'lucide-react';
import { memo, useState } from 'react';
import { Link } from 'react-router';
import { Author } from './Author.jsx';
import { Comments } from './Comments.jsx';
import { Game } from './Game.jsx';
import { GifImage } from './GifImage.jsx';
import { MessageText } from './MessageText.jsx';
import { OwnActions, useIsMine } from './OwnActions.jsx';
import { PhotoImage } from './PhotoImage.jsx';
import { Reactions } from './Reactions.jsx';
import { ReportDialog } from './ReportDialog.jsx';
import { TimeAgo } from './TimeAgo.jsx';

export const MessageCard = memo(function MessageCard({ message, open = false, showQuestion = true }) {
  const [reporting, setReporting] = useState(false);
  const [talking, setTalking] = useState(open);
  const mine = useIsMine(message);
  const comments = message.commentCount ?? 0;
  const picture = message.gif ? <GifImage gif={message.gif} /> : message.photo && <PhotoImage message={message} />;

  return (
    <article className="card p-5 sm:p-6">
      <div>
        <header className="flex items-center justify-between gap-3 text-sm">
          <Author message={message} />
          <span className="flex shrink-0 items-center gap-1.5 text-muted"><TimeAgo value={message.publishedAt} />{message.edited && <span>· edited</span>}</span>
        </header>
        {showQuestion && message.question && <Link to={`/question/${message.question.day}`} className="mt-3 block w-fit rounded-xl bg-pop-soft px-3 py-1.5 text-sm font-semibold text-pop-ink hover:underline">{message.question.text}</Link>}
        {message.game ? <div className="mt-4"><Game message={message} /></div> : message.content && <div className="mt-3"><MessageText message={message} /></div>}
        {picture && <div className="mt-4 [&_figure]:w-full [&_img]:w-full [&_img]:object-cover">{picture}</div>}
      </div>
      <footer className="mt-5 flex flex-wrap items-center justify-between gap-2">
        <Reactions message={message} />
        <div className="-mr-2 ml-auto flex shrink-0 items-center">
          <button type="button" onClick={() => setTalking(!talking)} aria-expanded={talking} aria-label={`Comments, ${comments}`} title="Comments" className={`flex h-9 min-w-9 items-center justify-center gap-1.5 rounded-full px-2 text-sm tabular-nums hover:bg-sunken ${talking ? 'text-accent' : 'text-muted hover:text-ink'}`}>
            <MessageCircle className="size-4.5" aria-hidden /> {comments > 0 && comments}
          </button>
          {mine ? <OwnActions message={message} /> : (
            <button type="button" onClick={() => setReporting(true)} aria-label="Report this message" title="Report" className="grid size-9 shrink-0 place-items-center rounded-full text-muted hover:bg-sunken hover:text-danger">
              <Flag className="size-4" aria-hidden />
            </button>
          )}
        </div>
      </footer>
      {talking && <Comments messageId={message.id} />}
      {reporting && <ReportDialog messageId={message.id} onClose={() => setReporting(false)} />}
    </article>
  );
});
