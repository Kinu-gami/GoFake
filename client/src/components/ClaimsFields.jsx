import { useId } from 'react';
import { countCharacters, LIMITS } from '../constants.js';

const HINTS = ['I once met a ghost', 'I own nine spoons', 'I was born on a boat'];
export const NO_CLAIMS = { texts: ['', '', ''], lie: null };
const tooLong = (text) => countCharacters(text.trim()) > LIMITS.CLAIM_MAX;
export const claimsReady = ({ texts, lie }) => lie !== null && texts.every((t) => t.trim() && !tooLong(t));

/** Three claims, and which of them is the lie. */
export function ClaimsFields({ claims, onChange }) {
  const id = useId();
  const { texts, lie } = claims;
  return (
    <fieldset className="px-5 pt-5 pb-2 sm:px-7">
      <legend className="sr-only">Two truths and a lie</legend>
      <p aria-hidden className="font-display text-xl">Two truths and a lie</p>
      <p className="mb-3 text-muted">Write three claims and mark the lie. Others guess.</p>
      {texts.map((text, i) => (
        <div key={i} className="mb-2">
          <div className="flex items-center gap-2">
            <input value={text} onChange={(e) => onChange({ texts: texts.map((t, at) => (at === i ? e.target.value : t)), lie })} aria-label={`Claim ${i + 1}`} aria-invalid={tooLong(text)} placeholder={HINTS[i]} autoFocus={i === 0} autoComplete="off" dir="auto" className="field" />
            <label className={`btn min-h-11 px-3 ${lie === i ? 'bg-accent text-on-accent' : 'bg-sunken text-muted hover:text-ink'} has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent`}>
              <input type="radio" name={id} checked={lie === i} onChange={() => onChange({ texts, lie: i })} aria-label={`Claim ${i + 1} is the lie`} className="sr-only" /> Lie
            </label>
          </div>
          {tooLong(text) && <p className="mt-1 text-sm text-danger">That's over {LIMITS.CLAIM_MAX} characters.</p>}
        </div>
      ))}
    </fieldset>
  );
}
