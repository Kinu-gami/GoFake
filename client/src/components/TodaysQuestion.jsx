import { Link } from 'react-router';

const answers = (count) => (count === 1 ? '1 answer' : `${count} answers`);

/** The question of the day, as one line above the composer. */
export function TodaysQuestion({ question, onAnswer }) {
  return (
    <section aria-label="Question of the day" className="mb-4 flex items-center gap-4 rounded-card bg-pop-soft px-5 py-4 text-pop-ink sm:px-7">
      <div className="min-w-0 flex-1">
        <h2 className="font-sans text-sm font-semibold">Question of the day</h2>
        <p className="mt-0.5 font-display text-xl leading-snug text-balance sm:text-2xl">{question.text}</p>
        {question.answers > 0 && <Link to={`/question/${question.day}`} className="link mt-1 inline-block py-1 text-sm">{answers(question.answers)}</Link>}
      </div>
      <button type="button" onClick={onAnswer} className="btn shrink-0 bg-pop-ink text-pop-soft">Answer</button>
    </section>
  );
}
