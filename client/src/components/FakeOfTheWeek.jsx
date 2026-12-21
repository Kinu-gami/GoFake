import { Link } from 'react-router';
import { useCrown } from '../hooks/usePeople.js';
import { Portrait } from './Portrait.jsx';

const votes = (count) => (count === 1 ? '1 vote' : `${count} votes`);
function timeLeft(endsAt) {
  const hours = Math.max(1, Math.round((new Date(endsAt) - Date.now()) / 3_600_000));
  if (hours < 36) return hours === 1 ? '1 hour' : `${hours} hours`;
  return `${Math.round(hours / 24)} days`;
}

/** Last week's winner, and who is ahead this week. Votes are cast on people's profiles. */
export function FakeOfTheWeek() {
  const { data } = useCrown();
  if (!data) return null; // the list of people below is what the page is for
  const { winner, leaders, endsAt } = data;
  return (
    <section aria-labelledby="crown" className="mt-5 grid gap-5 rounded-card bg-pop-soft p-5 text-pop-ink sm:grid-cols-[auto_minmax(0,1fr)] sm:items-center sm:gap-8 sm:px-7">
      {winner && (
        <Link to={`/u/${winner.username}`} className="group flex min-w-0 items-center gap-4 pt-3 sm:max-w-44 sm:flex-col sm:gap-2 sm:text-center">
          <Portrait fake={winner} className="size-20 animate-bob sm:size-28" />
          <span className="min-w-0"><span className="block font-display text-2xl leading-tight wrap-anywhere group-hover:underline" dir="auto">{winner.username}</span><span className="text-sm">won last week with {votes(winner.votes)}</span></span>
        </Link>
      )}
      <div className={winner ? '' : 'sm:col-span-2'}>
        <h2 id="crown" className="text-2xl">Fake of the week</h2>
        {leaders.length > 0 ? (
          <>
            <ol className="mt-2">
              {leaders.map((person) => (
                <li key={person.id}>
                  <Link to={`/u/${person.username}`} className="flex items-center gap-3 py-1.5 hover:underline">
                    <Portrait fake={person} className="size-9" />
                    <span className="min-w-0 flex-1 truncate font-semibold" dir="auto">{person.username}</span>
                    <span className="shrink-0 text-sm tabular-nums">{votes(person.votes)}</span>
                  </Link>
                </li>
              ))}
            </ol>
            <p className="mt-2 text-sm">{timeLeft(endsAt)} left to vote, on anyone's profile.</p>
          </>
        ) : <p className="mt-1">No votes yet this week. Open a profile and give yours. The winner wears the crown for a week.</p>}
      </div>
    </section>
  );
}
