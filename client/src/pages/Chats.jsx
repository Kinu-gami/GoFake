import { useMutation } from '@tanstack/react-query';
import { ArrowLeft, Ban, Flag, LoaderCircle, Send, Smile, Trash2 } from 'lucide-react';
import { Fragment, lazy, Suspense, useCallback, useLayoutEffect, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router';
import { BlockDialog } from '../components/BlockDialog.jsx';
import { DeleteChat } from '../components/DeleteChat.jsx';
import { Popover } from '../components/Popover.jsx';
import { Portrait } from '../components/Portrait.jsx';
import { ReportDialog } from '../components/ReportDialog.jsx';
import { SeenEyes } from '../components/SeenEyes.jsx';
import { SupportPanel } from '../components/SupportPanel.jsx';
import { InviteFriend } from '../components/InviteFriend.jsx';
import { SurpriseChat, SurpriseStatus } from '../components/SurpriseChat.jsx';
import { TimeAgo } from '../components/TimeAgo.jsx';
import { useGrowingField } from '../hooks/useGrowingField.js';
import { useAddToChat, useChat, useChatChange, useChats, useMe } from '../hooks/usePeople.js';
import { useTitle } from '../hooks/useTitle.js';
import { api } from '../services/api.js';
import { clockTime, dayName, fullDate } from '../utils/time.js';
import { uuid } from '../utils/uuid.js';

const EmojiPanel = lazy(() => import('../components/EmojiPanel.jsx'));
const iconButton = 'grid size-9 shrink-0 sm:size-10 place-items-center rounded-full text-muted hover:bg-sunken';

function ChatList({ openId }) {
  const navigate = useNavigate();
  const chats = useChats();
  const [deleting, setDeleting] = useState(null); // the chat someone wants gone
  if (chats.isPending) return <p role="status" className="p-6 text-center text-muted">Loading…</p>;
  if (chats.isError && !chats.data)
    return (
      <div role="alert" className="p-6 text-center">
        <p>{chats.error.message}</p>
        <button type="button" onClick={() => chats.refetch()} className="btn-quiet mt-3">Try again</button>
      </div>
    );
  if (!chats.data.length) return <p className="p-6 text-center text-muted">No chats yet. <Link to="/people" className="link text-ink">Find someone</Link> and say hi, let us surprise you, or invite a friend.</p>;
  return (
    <>
      <ul className="min-h-0 flex-1 overflow-y-auto p-2">
        {chats.data.map((chat) => {
          const { id, with: them, state, last, unread, via } = chat;
          return (
            <li key={id} className={`flex items-center rounded-2xl pr-1 ${id === openId ? 'bg-sunken' : 'hover:bg-sunken'}`}>
              <Link to={`/chats/${id}`} aria-current={id === openId ? 'page' : undefined} className="flex min-w-0 flex-1 items-center gap-3 rounded-2xl p-2.5">
                <Portrait fake={them} className="size-13" />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-2"><span className="truncate font-semibold" dir="auto">{them.username}</span><span className="shrink-0 text-xs"><TimeAgo value={last.at} /></span></span>
                  <span className={`block truncate text-sm ${unread ? 'font-semibold' : 'text-muted'}`} dir="auto">{state === 'ASKED_ME' ? 'Wants to chat with you' : !last.text ? (via === 'invite' ? 'A new chat. Say hi!' : 'A surprise chat. Say hi!') : `${last.mine ? 'You: ' : ''}${last.text}`}</span>
                </span>
                {unread && id !== openId && <span className="size-3 shrink-0 rounded-full bg-accent"><span className="sr-only">Unread</span></span>}
              </Link>
              <button type="button" onClick={() => setDeleting(chat)} aria-label={`Delete chat with ${them.username}`} title="Delete chat" className="grid size-9 shrink-0 place-items-center rounded-full text-muted hover:bg-danger-soft hover:text-danger"><Trash2 className="size-4" aria-hidden /></button>
            </li>
          );
        })}
      </ul>
      {deleting && <DeleteChat chat={deleting} onClose={() => setDeleting(null)} onDeleted={() => deleting.id === openId && navigate('/chats', { replace: true })} />}
    </>
  );
}

function ChatForm({ id, onSupport }) {
  const [text, setText] = useState('');
  const [emoji, setEmoji] = useState(false);
  const field = useRef(null);
  const submission = useRef({ text: null, id: null });
  const add = useAddToChat(id);
  useGrowingField(field, text);
  const say = useMutation({
    mutationFn: () => {
      // Trying again after a lost connection reuses the id, so nothing is sent twice.
      if (submission.current.text !== text) submission.current = { text, id: uuid() };
      return api.say(id, { text, submissionId: submission.current.id });
    },
    onSuccess: ({ message, support }) => {
      submission.current = { text: null, id: null };
      setText('');
      add(message);
      if (support) onSupport();
    },
    onError: (err) => err.support && onSupport(),
  });
  const closeEmoji = useCallback(() => setEmoji(false), []);

  function send(e) {
    e.preventDefault();
    setEmoji(false);
    if (text.trim() && !say.isPending) say.mutate();
  }
  function onKeyDown(e) {
    // On a phone, Enter starts a new line, as in other chat apps.
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !window.matchMedia?.('(pointer: coarse)').matches) send(e);
  }
  return (
    <form onSubmit={send} className="relative border-t border-line p-3 max-sm:pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      {say.isError && <p role="alert" className="mb-2 rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{say.error.message}</p>}
      <div className="flex items-end gap-1.5">
        <button type="button" data-popover-toggle onClick={() => setEmoji(!emoji)} aria-expanded={emoji} aria-label="Add emoji" title="Add emoji" className={iconButton}><Smile className="size-5" aria-hidden /></button>
        <textarea ref={field} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKeyDown} aria-label="Message" placeholder="Write a message" rows={1} dir="auto" className="field max-h-40 resize-none rounded-3xl bg-sunken px-4" />
        <button type="submit" disabled={!text.trim() || say.isPending} aria-label="Send" title="Send" className="btn-primary size-11 shrink-0 px-0">{say.isPending ? <LoaderCircle className="size-5 animate-spin" aria-hidden /> : <Send className="size-5" aria-hidden />}</button>
      </div>
      {emoji && (
        <Popover label="Emoji" onClose={closeEmoji} className="sm:top-auto! sm:bottom-full sm:mb-2 sm:w-96">
          <Suspense fallback={<div className="h-80" />}><EmojiPanel onPick={(picked) => setText((before) => before + picked)} /></Suspense>
        </Popover>
      )}
    </form>
  );
}

function Request({ name, change, onLeave }) {
  return (
    <div className="border-t border-line p-4 text-center">
      <p className="font-semibold wrap-anywhere">{name} wants to chat with you.</p>
      <div className="mt-3 flex justify-center gap-2">
        <button type="button" disabled={change.isPending} onClick={() => change.mutate('delete', { onSuccess: onLeave })} className="btn-quiet">No thanks</button>
        <button type="button" disabled={change.isPending} onClick={() => change.mutate('accept')} className="btn-primary">Accept</button>
      </div>
    </div>
  );
}

function Conversation({ id }) {
  const navigate = useNavigate();
  const location = useLocation();
  const query = useChat(id);
  const change = useChatChange(id);
  const [open, setOpen] = useState(null); // 'report' | 'block' | 'delete'
  const [support, setSupport] = useState(Boolean(location.state?.support));
  const scroller = useRef(null);
  const atEnd = useRef(true);
  const newest = query.data?.messages.at(-1)?.id;
  // Stays at the newest message, unless someone has scrolled up to read.
  useLayoutEffect(() => {
    if (scroller.current && atEnd.current) scroller.current.scrollTop = scroller.current.scrollHeight;
  }, [newest]);

  if (query.isPending) return <p role="status" className="m-auto text-muted">Loading…</p>;
  if (query.isError && (!query.data || query.error.status === 404))
    return (
      <div role="alert" className="m-auto p-6 text-center">
        <p>{query.error.message}</p>
        <Link to="/chats" className="btn-quiet mt-4">Back to chats</Link>
      </div>
    );

  const { chat, messages } = query.data;
  const name = chat.with.username;
  const leave = () => navigate('/chats', { replace: true });
  const close = () => setOpen(null);
  return (
    <>
      <header className="flex items-center gap-1 border-b border-line p-3">
        <Link to="/chats" aria-label="Back to chats" className={`${iconButton} md:hidden`}><ArrowLeft className="size-5" aria-hidden /></Link>
        <Link to={`/u/${name}`} className="flex min-w-0 flex-1 items-center gap-2 hover:underline sm:gap-3"><Portrait fake={chat.with} className="size-10 sm:size-11" /><h2 className="truncate text-lg sm:text-xl" dir="auto">{name}</h2></Link>
        <button type="button" onClick={() => setOpen('report')} aria-label={`Report ${name}`} title="Report" className={iconButton}><Flag className="size-4.5" aria-hidden /></button>
        <button type="button" onClick={() => setOpen('block')} aria-label={`Block ${name}`} title="Block" className={iconButton}><Ban className="size-4.5" aria-hidden /></button>
        <button type="button" onClick={() => setOpen('delete')} aria-label="Delete chat" title="Delete chat" className={iconButton}><Trash2 className="size-4.5" aria-hidden /></button>
      </header>
      <div ref={scroller} tabIndex={0} role="log" aria-label={`Chat with ${name}`} onScroll={({ currentTarget: el }) => { atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60; }} className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto overscroll-contain p-4">
        {query.hasNextPage && <button type="button" onClick={() => query.fetchNextPage()} disabled={query.isFetchingNextPage} className="btn-quiet mx-auto mb-3 shrink-0">Earlier messages</button>}
        <p className="mx-auto mt-auto mb-3 max-w-sm text-center text-sm text-muted">You're both pretending. Never share your real name, number, photos or money here.</p>
        {!messages.length && chat.state === 'OPEN' && <p className="mx-auto mb-auto text-center font-display text-2xl">You two just met. Who goes first?</p>}
        {messages.map(({ id: key, text, mine, at, seen }, i) => {
          const day = dayName(at);
          return (
            <Fragment key={key}>
              {(i === 0 || dayName(messages[i - 1].at) !== day) && <p className="mx-auto my-2 text-xs font-semibold text-muted">{day}</p>}
              {/* The time sits beside a short message, and under a long one. */}
              <p className={`flex w-fit max-w-[80%] flex-wrap items-end justify-end gap-x-2.5 rounded-3xl px-4 py-2.5 ${mine ? 'self-end rounded-br-md bg-accent text-on-accent' : 'self-start rounded-bl-md bg-sunken'}`}>
                <span className="sr-only">{mine ? 'You: ' : `${name}: `}</span>
                <span dir="auto" className="min-w-0 grow wrap-anywhere whitespace-pre-wrap">{text}</span>
                <span className={`flex shrink-0 items-center gap-1 text-[0.625rem] ${mine ? '' : 'text-muted'}`}>
                  <time dateTime={at} title={fullDate(at)}>{clockTime(at)}</time>
                  {seen !== undefined && <SeenEyes seen={seen} />}
                </span>
              </p>
            </Fragment>
          );
        })}
      </div>
      {support && <div className="p-3"><SupportPanel onClose={() => setSupport(false)} /></div>}
      {chat.state === 'OPEN' && <ChatForm id={id} onSupport={() => setSupport(true)} />}
      {chat.state === 'WAITING' && <p role="status" className="border-t border-line p-5 text-center text-muted">You can write more once {name} accepts.</p>}
      {chat.state === 'ASKED_ME' && <Request name={name} change={change} onLeave={leave} />}
      {open === 'report' && <ReportDialog username={name} chatId={id} onClose={close} />}
      {open === 'block' && <BlockDialog username={name} onClose={close} onBlocked={leave} />}
      {open === 'delete' && <DeleteChat chat={chat} onClose={close} onDeleted={leave} />}
    </>
  );
}

export default function Chats() {
  useTitle('Chats');
  const { id } = useParams();
  const { profile } = useMe();
  if (profile === undefined) return <p role="status" className="py-16 text-center text-muted">Loading…</p>;
  if (!profile) return <Navigate to="/go-fake" replace state={{ next: '/chats' }} />;
  return (
    <div className={`overflow-hidden bg-surface sm:h-[calc(100dvh-8rem)] sm:rounded-card md:grid md:grid-cols-[20rem_minmax(0,1fr)] ${id ? 'h-dvh' : 'max-sm:rounded-card'}`}>
      <section aria-label="Chats" className={`flex h-full min-h-0 flex-col border-line md:border-r ${id ? 'max-md:hidden' : ''}`}>
        <div className="flex items-center gap-1.5 px-5 pt-5 pb-1"><h1 className="mr-auto text-3xl">Chats</h1><InviteFriend /><SurpriseChat className="btn-primary min-h-8 gap-1.5 px-3 text-xs" /></div>
        <SurpriseStatus />
        <ChatList openId={id} />
      </section>
      <section aria-label="Conversation" className={`flex h-full min-h-0 flex-col ${id ? '' : 'max-md:hidden'}`}>
        {id ? <Conversation key={id} id={id} /> : <p className="m-auto text-muted">Pick a chat.</p>}
      </section>
    </div>
  );
}
