import { useGuess } from '../hooks/useFeed.js';
import { useNeedsFake } from '../hooks/usePeople.js';
import { useToast } from '../hooks/useToast.jsx';

const guesses = (count) => (count === 1 ? '1 guess' : `${count} guesses`);

function outcome({ myGuess, lie, guesses: count }) {
  if (myGuess === null) return count ? guesses(count) : 'Nobody has guessed yet.';
  const others = count > 1 ? ` ${guesses(count)} so far.` : '';
  return (myGuess === lie ? 'You saw right through it.' : 'You got fooled.') + others;
}

/** Two truths and a lie. Pressing a claim is a guess; then, and for whoever wrote it, the lie shows. */
export function Game({ message }) {
  const { game } = message;
  const guess = useGuess(message);
  const needsFake = useNeedsFake();
  const toast = useToast();
  const shown = game.lie !== null;
  return (
    <div role="group" aria-label="Two truths and a lie">
      <p className="mb-3 font-display text-xl">{shown ? 'Two truths and a lie' : 'Which one is the lie?'}</p>
      <ul className="space-y-2">
        {game.claims.map((claim, i) => {
          const isLie = shown && i === game.lie;
          const share = shown && game.guesses ? Math.round((game.counts[i] / game.guesses) * 100) : 0;
          if (!shown)
            return (
              <li key={i}>
                <button type="button" disabled={guess.isPending} onClick={() => needsFake(() => guess.mutate(i, { onError: (err) => toast.error(err.message) }))} className="w-full rounded-2xl border-2 border-line px-4 py-3 text-left text-lg leading-snug wrap-anywhere transition hover:border-accent hover:bg-sunken active:scale-[0.98] disabled:opacity-60" dir="auto">{claim}</button>
              </li>
            );
          return (
            <li key={i} className={`relative overflow-hidden rounded-2xl border-2 px-4 py-3 ${isLie ? 'border-accent' : 'border-line'}`}>
              <span aria-hidden className={`absolute inset-y-0 left-0 animate-grow ${isLie ? 'bg-accent-soft' : 'bg-sunken'}`} style={{ width: `${share}%` }} />
              <span className="relative flex items-center justify-between gap-3">
                <span className="text-lg leading-snug wrap-anywhere" dir="auto">{claim}</span>
                <span className="shrink-0 text-right text-sm font-semibold">
                  {isLie && <span className="block text-accent">The lie</span>}
                  {game.myGuess === i && <span className="block">Your guess</span>}
                  {game.guesses > 0 && <span className="block text-muted tabular-nums">{share}%</span>}
                </span>
              </span>
            </li>
          );
        })}
      </ul>
      <p role="status" className="mt-3 text-sm text-muted">{shown ? outcome(game) : game.guesses > 0 && guesses(game.guesses)}</p>
    </div>
  );
}
