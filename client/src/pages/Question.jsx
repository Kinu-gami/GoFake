import { useParams } from 'react-router';
import { Composer } from '../components/Composer.jsx';
import { Feed } from '../components/Feed.jsx';
import { useAddToFeed } from '../hooks/useFeed.js';
import { useQuestion } from '../hooks/useSite.js';
import { useTitle } from '../hooks/useTitle.js';
import NotFound from './NotFound.jsx';

const named = (day) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en', { day: 'numeric', month: 'long', timeZone: 'UTC' });

/** Everyone's answers to one question. Today's can still be answered here. */
export default function Question() {
  const { day } = useParams();
  const question = useQuestion(day);
  const addToFeed = useAddToFeed();
  useTitle(question.data?.text ?? 'Question of the day');
  if (question.isPending) return <p role="status" className="py-16 text-center text-muted">Loading…</p>;
  if (question.isError && !question.data && question.error.status >= 400 && question.error.status < 500) return <NotFound title="No question that day">There's a new one every day, on the feed.</NotFound>;
  if (question.isError && !question.data)
    return (
      <div role="alert" className="card p-8 text-center">
        <p>{question.error.message}</p>
        <button type="button" onClick={() => question.refetch()} className="btn-quiet mt-4">Try again</button>
      </div>
    );
  const { isToday } = question.data;
  return (
    <>
      <div className="mx-auto max-w-2xl text-center">
        <p className="font-semibold">{isToday ? 'Question of the day' : `The question on ${named(day)}`}</p>
        <h1 className="mt-1 mb-7 text-4xl sm:text-5xl">{question.data.text}</h1>
      </div>
      {isToday && <div className="mx-auto mb-10 max-w-2xl"><Composer onAdd={addToFeed} question={question.data} /></div>}
      <Feed source={`?${day}`} empty={{ title: 'No answers yet.', text: isToday ? 'Go first. Nobody can say you copied.' : 'It stumped everyone.' }} />
    </>
  );
}
