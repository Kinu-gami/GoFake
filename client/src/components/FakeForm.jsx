import { ChevronLeft, ChevronRight, Dices, ImagePlus, LoaderCircle } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { AVATAR, countCharacters, LIMITS } from '../constants.js';
import { useConfig } from '../hooks/useSite.js';
import { suggestDescription, suggestLocation, suggestName } from '../utils/names.js';
import { readPhoto } from '../utils/photo.js';
import { headColour, randomFace } from './Face.jsx';
import { FakeCard } from './FakeCard.jsx';

const PARTS = [['shape', 'Head'], ['eyes', 'Eyes'], ['mouth', 'Mouth'], ['extra', 'Extra']];
const COLOUR_NAMES = ['Yellow', 'Red', 'Blue', 'Green', 'Pink', 'Purple', 'Orange', 'Cream'];
const stepClass = 'grid size-11 place-items-center rounded-full hover:bg-sunken';

/** The drawn face, or a photo in its place for those who want one. */
function Looks({ fake, onChange }) {
  const { facePhotos } = useConfig();
  const [problem, setProblem] = useState(null);
  const input = useRef(null);
  const { photo } = fake;

  async function pick(e) {
    const [file] = e.target.files;
    e.target.value = ''; // so that the same file can be picked again
    if (!file) return;
    setProblem(null);
    try {
      onChange({ photo: (await readPhoto(file, { face: true })).url });
    } catch (err) {
      setProblem(err.message);
    }
  }
  const choose = facePhotos && (
    <>
      <button type="button" onClick={() => input.current.click()} className="btn-quiet"><ImagePlus className="size-4" aria-hidden /> {photo ? 'Change photo' : 'Use a photo'}</button>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" onChange={pick} hidden data-testid="face-file" />
    </>
  );
  const warning = problem && <p role="alert" className="mt-3 text-sm text-danger">{problem}</p>;
  if (!photo) return <FacePicker avatar={fake.avatar} onChange={(avatar) => onChange({ avatar })} choose={choose}>{warning}</FacePicker>;
  return (
    <div className="card p-5 sm:p-6">
      <h2 className="text-xl">Your photo</h2>
      <p className="mt-1 text-muted">A pet, a potato, a sunset. Never a photo of someone else, and everyone can see it.</p>
      <div className="mt-4 flex flex-wrap gap-2">
        {choose}
        <button type="button" onClick={() => onChange({ photo: null })} className="btn-quiet">Use my drawn face</button>
      </div>
      {warning}
    </div>
  );
}

function FacePicker({ avatar, onChange, choose, children }) {
  const set = (part, value) => onChange({ ...avatar, [part]: (value + AVATAR[part]) % AVATAR[part] });
  return (
    <div className="card p-5 sm:p-6">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-xl">Your face</h2>
        {choose}
        <button type="button" onClick={() => onChange(randomFace())} className="btn-quiet"><Dices className="size-4" aria-hidden /> Shuffle face</button>
      </div>
      {children}
      <div className="mt-4 grid gap-x-8 gap-y-1 sm:grid-cols-2">
        {PARTS.map(([part, label]) => (
          <div key={part} role="group" aria-label={label} className="flex items-center justify-between">
            <button type="button" aria-label={`Previous ${label.toLowerCase()}`} onClick={() => set(part, avatar[part] - 1)} className={stepClass}><ChevronLeft className="size-5" aria-hidden /></button>
            <span className="font-medium">{label} <span className="text-sm text-muted tabular-nums">{avatar[part] + 1}/{AVATAR[part]}</span></span>
            <button type="button" aria-label={`Next ${label.toLowerCase()}`} onClick={() => set(part, avatar[part] + 1)} className={stepClass}><ChevronRight className="size-5" aria-hidden /></button>
          </div>
        ))}
      </div>
      <div role="group" aria-label="Colour" className="mt-4 flex flex-wrap justify-between gap-2">
        {COLOUR_NAMES.map((name, color) => (
          <button key={name} type="button" aria-label={name} title={name} aria-pressed={avatar.color === color} onClick={() => set('color', color)} className={`size-9 rounded-full ring-offset-2 ring-offset-surface ${avatar.color === color ? 'ring-3 ring-ink' : 'ring-1 ring-ink/25'}`} style={{ background: headColour({ color }) }} />
        ))}
      </div>
    </div>
  );
}

function Field({ label, hint, suggest, onSuggest, children }) {
  return (
    <div>
      <div className="mb-1.5 flex items-end justify-between gap-3">{label}
        <button type="button" onClick={onSuggest} aria-label={suggest} title={suggest} className="btn min-h-9 bg-pop-soft px-3 text-pop-ink hover:brightness-95"><Dices className="size-4" aria-hidden /> Suggest</button>
      </div>
      {children}
      {hint && <p className="mt-1 text-sm text-danger">{hint}</p>}
    </div>
  );
}

/** Makes or changes a fake. `send` gets { username, description, location, avatar }, and { photo } if that changed. */
export function FakeForm({ start, action, busy, busyLabel, error, send, children, ready = true }) {
  const [fake, setFake] = useState(start);
  const id = useId();
  const set = (change) => setFake((before) => ({ ...before, ...change })); // a photo takes a moment to read
  const over = (name, limit) => countCharacters(fake[name].trim()) > LIMITS[limit] && `That's over ${LIMITS[limit]} characters.`;
  const problems = { username: over('username', 'USERNAME_MAX'), description: over('description', 'DESCRIPTION_MAX'), location: over('location', 'LOCATION_MAX') };
  const blocked = !ready || busy || countCharacters(fake.username.trim()) < LIMITS.USERNAME_MIN || Object.values(problems).some(Boolean);
  const label = (name, text) => <label htmlFor={`${id}${name}`} className="font-semibold">{text}</label>;
  function submit(e) {
    e.preventDefault();
    if (blocked) return;
    const { username, description, location, avatar, photo = null } = fake;
    const changed = photo !== (start.photo ?? null);
    send({ username, description, location, avatar, ...(changed && { photo: photo && photo.split(',')[1] }) });
  }
  return (
    <form onSubmit={submit} className="grid items-start gap-5 lg:grid-cols-2">
      <div className="space-y-5 lg:sticky lg:top-24">
        <FakeCard fake={fake} />
        <Looks fake={fake} onChange={set} />
      </div>
      <div className="card space-y-5 p-5 sm:p-6">
        <Field label={label('name', 'Name')} hint={problems.username} suggest="Suggest a name" onSuggest={() => set({ username: suggestName(fake.username) })}>
          <input id={`${id}name`} name="username" value={fake.username} onChange={(e) => set({ username: e.target.value.replace(/\s+/g, '_') })} autoComplete="username" spellCheck="false" dir="auto" maxLength={LIMITS.USERNAME_MAX * 3} className="field font-display text-xl" />
        </Field>
        <Field label={label('about', 'Description')} hint={problems.description} suggest="Suggest a description" onSuggest={() => set({ description: suggestDescription() })}>
          <textarea id={`${id}about`} value={fake.description} onChange={(e) => set({ description: e.target.value })} rows={3} dir="auto" className="field resize-none" />
        </Field>
        <Field label={label('place', 'Made-up location')} hint={problems.location} suggest="Suggest a location" onSuggest={() => set({ location: suggestLocation() })}>
          <input id={`${id}place`} value={fake.location} onChange={(e) => set({ location: e.target.value })} autoComplete="off" dir="auto" className="field" />
        </Field>
        {children}
        {error && <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2.5 text-danger">{error.message}</p>}
        <button type="submit" disabled={blocked} className="btn-primary min-h-12 w-full text-base">
          {busy && <LoaderCircle className="size-4 animate-spin" aria-hidden />} {busy ? busyLabel : action}
        </button>
      </div>
    </form>
  );
}

