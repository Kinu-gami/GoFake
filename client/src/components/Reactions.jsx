import { ThumbsUp } from 'lucide-react';
import * as m from 'motion/react-m';
import { useState } from 'react';
import { REACTIONS } from '../constants.js';
import { useReact } from '../hooks/useFeed.js';
import { useToast } from '../hooks/useToast.jsx';
import { prefersStill } from '../utils/theme.js';

const compact = new Intl.NumberFormat('en', { notation: 'compact' });
// Where each spark drifts to, in pixels, and how far it turns.
const SPARKS = [[-26, -54, -30], [-10, -76, 14], [8, -62, -12], [24, -80, 26], [36, -48, 40]];

const Sparks = ({ emoji, onDone }) => (
  <span aria-hidden className="pointer-events-none absolute inset-0 z-10 grid place-items-center">
    {SPARKS.map(([x, y, rotate], i) => (
      <m.span key={x} className="absolute text-base" initial={{ opacity: 0, scale: 0.4 }} animate={{ opacity: [0, 1, 0], scale: [0.4, 1.15, 0.8], x, y, rotate }} transition={{ duration: 1.1, delay: i * 0.05, ease: 'easeOut' }} onAnimationComplete={i === SPARKS.length - 1 ? onDone : undefined}>
        {emoji}
      </m.span>
    ))}
  </span>
);

export function Reactions({ message }) {
  const react = useReact(message);
  const toast = useToast();
  const [burst, setBurst] = useState(null); // { type, id }
  return (
    <div role="group" aria-label="Reactions" className="flex flex-wrap gap-1.5">
      {REACTIONS.map(({ type, label, emoji }) => {
        const mine = message.myReaction === type;
        const count = message.reactionCounts[type];
        return (
          <button
            key={type}
            type="button"
            aria-pressed={mine}
            aria-label={`${label}, ${count}`}
            title={label}
            onClick={() => {
              if (!mine && !prefersStill()) setBurst({ type, id: Date.now() });
              react.mutate(mine ? null : type, { onError: (err) => toast.error(err.message) });
            }}
            style={{ '--glow': `var(--glow-${type})` }}
            className={`group relative flex h-9 min-w-11 items-center justify-center gap-1.5 rounded-full border px-3 text-sm tabular-nums transition active:scale-90 ${
              mine ? 'border-(--glow) bg-[color-mix(in_oklab,var(--glow)_22%,var(--color-surface))] font-semibold' : 'border-line bg-surface/60 hover:border-(--glow)'
            }`}
          >
            <span aria-hidden className="text-base leading-none transition-transform duration-300 group-hover:-translate-y-0.5 group-hover:scale-120">{emoji}</span>
            {count > 0 && <span>{compact.format(count)}</span>}
            {burst?.type === type && <Sparks key={burst.id} emoji={emoji} onDone={() => setBurst(null)} />}
          </button>
        );
      })}
    </div>
  );
}

/** Comments are small, so they have one reaction instead of four. */
export function LikeButton({ comment }) {
  const react = useReact(comment);
  const toast = useToast();
  const [burst, setBurst] = useState(null);
  const liked = comment.myReaction === 'like';
  const count = comment.reactionCounts.like;
  function toggle() {
    if (!liked && !prefersStill()) setBurst(Date.now());
    react.mutate(liked ? null : 'like', { onError: (err) => toast.error(err.message) });
  }
  return (
    <button type="button" onClick={toggle} aria-pressed={liked} aria-label={`Like this comment, ${count}`} title="Like" className={`relative -mb-1.5 -ml-2 flex h-8 min-w-8 items-center justify-center gap-1.5 rounded-full px-2 text-xs tabular-nums transition hover:bg-sunken active:scale-90 ${liked ? 'font-semibold text-accent' : 'text-muted hover:text-ink'}`}>
      <ThumbsUp className={`size-3.5 ${liked ? 'fill-current/25' : ''}`} aria-hidden />
      {count > 0 && <span>{compact.format(count)}</span>}
      {burst && <Sparks key={burst} emoji="👍" onDone={() => setBurst(null)} />}
    </button>
  );
}
