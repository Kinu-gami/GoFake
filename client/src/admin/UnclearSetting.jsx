import { useQuery } from '@tanstack/react-query';
import { adminApi } from './api.js';
import { useAdminAction } from './ui.jsx';

const CHOICES = [
  ['refuse', 'Reject automatically', 'Nothing doubtful goes public. The writer is asked to put it another way.'],
  ['publish', 'Accept automatically', 'Fewer people are turned away, but some unkind messages or spam will get through. Possible threats, private details and unsafe links are still rejected.'],
  ['wait', 'Wait for me', 'You approve or reject each one under Messages.'],
];

/** What happens to messages the checks are unsure about. */
export function UnclearSetting({ canChange }) {
  const { data } = useQuery({ queryKey: ['admin', 'moderation'], queryFn: adminApi.moderation });
  const save = useAdminAction(adminApi.saveModeration, 'Saved. Messages already waiting are being checked again.');
  if (!data) return null;
  const chosen = save.isPending ? save.variables : data.unclear;
  return (
    <form className="card mb-4 p-5" aria-label="Unclear messages">
      <fieldset disabled={!canChange || save.isPending}>
        <legend className="float-left mb-1 w-full text-lg font-semibold">When the checks aren't sure</legend>
        <p className="clear-both mb-3 text-sm text-muted">Clear cases are always accepted or rejected by themselves. This is for the rest.</p>
        <div className="grid gap-2 lg:grid-cols-3">
          {CHOICES.map(([value, label, hint]) => (
            <label key={value} className="flex cursor-pointer items-start gap-3 rounded-xl border border-line p-3 has-checked:border-accent/40 has-checked:bg-accent-soft">
              <input type="radio" name="unclear" value={value} checked={chosen === value} onChange={() => save.mutate(value)} aria-label={label} className="mt-1 size-4 accent-accent" />
              <span><span className="font-semibold">{label}</span><span className="mt-0.5 block text-sm text-muted">{hint}</span></span>
            </label>
          ))}
        </div>
      </fieldset>
      {data.unclear !== 'wait' && (
        <p className="mt-3 text-sm text-muted">
          These still wait for you, and stay hidden until you look: someone who may be in immediate danger, and messages hidden after several reports.
          {data.provider !== 'anthropic' && ' Also comments on messages from people who are struggling.'}
        </p>
      )}
      {data.provider === 'rules' && (
        <p className="mt-3 rounded-xl bg-warn-soft px-4 py-3 text-sm">Photos also wait for you, because no AI is connected that can look at them. OpenAI's checking service is free: put its key in server/.env, and waiting photos are checked by themselves.</p>
      )}
    </form>
  );
}
