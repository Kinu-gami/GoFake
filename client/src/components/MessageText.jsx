import { useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { countCharacters } from '../constants.js';
import { api } from '../services/api.js';

const LONG = 1500;
const OPENING = 900;

/** A few words are spoken louder than a long letter. */
function textSize(content) {
  const length = content.length > 1000 ? content.length : countCharacters(content);
  if (length <= 70 && !content.includes('\n')) return 'text-[1.625rem] leading-snug font-medium text-balance';
  if (length <= 220) return 'text-xl leading-relaxed';
  return 'text-[1.0625rem] leading-[1.75]';
}

/** Ends between words, like the server's own shortening in feed.py. */
function opening(content) {
  const cut = content.slice(0, OPENING);
  const space = Math.max(cut.lastIndexOf(' '), cut.lastIndexOf('\n'));
  return cut.slice(0, space > OPENING / 2 ? space : OPENING).trimEnd();
}

/** Messages can be any length. Long ones show their opening until someone wants the rest. */
export function MessageText({ message, size }) {
  const { id, content, truncated } = message;
  const [open, setOpen] = useState(false);
  const text = useRef(null);
  const whole = useQuery({ queryKey: ['message', id], queryFn: () => api.message(id), enabled: open && Boolean(truncated), staleTime: Infinity, retry: false });
  const long = truncated || content.length > LONG;
  const full = truncated ? whole.data?.content : content;
  const expanded = open && full !== undefined;

  function toggle() {
    if (open && whole.isError) whole.refetch();
    else setOpen(!open);
    if (expanded) text.current.closest('li, article')?.scrollIntoView({ block: 'nearest' });
  }

  return (
    <>
      <p ref={text} dir="auto" className={`wrap-anywhere whitespace-pre-wrap ${size ?? textSize(content)}`}>
        {!long || expanded ? full : `${truncated ? content : opening(content)}…`}
      </p>
      {open && whole.isError && <p role="alert" className="mt-2 text-sm text-danger">{whole.error.message}</p>}
      {long && (
        <button type="button" onClick={toggle} aria-expanded={expanded} disabled={open && whole.isFetching} className="mt-2 min-h-10 text-sm font-semibold text-accent underline underline-offset-3 hover:text-accent-dark">
          {expanded ? 'Show less' : open && whole.isFetching ? 'Opening…' : open && whole.isError ? 'Try again' : 'Read more'}
        </button>
      )}
    </>
  );
}
