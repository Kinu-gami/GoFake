import { Eye, EyeOff } from 'lucide-react';
import { useId, useState } from 'react';
import { LIMITS } from '../constants.js';

export const longEnough = (password) => password.length >= LIMITS.PASSWORD_MIN;

/** `isNew` when someone is choosing it: the browser then offers to think of one, and to remember it. */
export function PasswordField({ label = 'Password', value, onChange, isNew = false }) {
  const [shown, setShown] = useState(false);
  const id = useId();
  const Icon = shown ? EyeOff : Eye;
  return (
    <div>
      <label htmlFor={id} className="font-semibold">{label}</label>
      <div className="relative mt-1.5">
        <input id={id} name="password" type={shown ? 'text' : 'password'} value={value} onChange={(e) => onChange(e.target.value)} autoComplete={isNew ? 'new-password' : 'current-password'} autoCapitalize="none" spellCheck="false" maxLength={LIMITS.PASSWORD_MAX} aria-describedby={isNew ? `${id}hint` : undefined} className="field pr-12" />
        <button type="button" onClick={() => setShown(!shown)} aria-label={shown ? 'Hide what I typed' : 'Show what I typed'} className="absolute inset-y-0 right-0.5 my-auto grid size-11 place-items-center rounded-full text-muted hover:text-ink"><Icon className="size-5" aria-hidden /></button>
      </div>
      {isNew && <p id={`${id}hint`} className="mt-1 text-sm text-muted">At least {LIMITS.PASSWORD_MIN} characters, and not one you use elsewhere.</p>}
    </div>
  );
}
