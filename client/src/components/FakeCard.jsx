import { MapPin } from 'lucide-react';
import { Fragment } from 'react';
import { Portrait } from './Portrait.jsx';

const since = (date) => new Date(date).toLocaleDateString('en', { month: 'long', year: 'numeric' });

/** Lets a long name like CaptainNoodle break between its words. */
const breakable = (name) => name.replace(/([a-z0-9_])(?=[A-Z])/g, '$1 ').split(' ').map((word, i) => <Fragment key={i}>{i > 0 && <wbr />}{word}</Fragment>);

/** A fake's card, used while making one and on its profile. `children` are the things to do with it. */
export function FakeCard({ fake, as: Name = 'p', children }) {
  return (
    <section className="card overflow-hidden">
      <div aria-hidden className="h-3 bg-[repeating-linear-gradient(90deg,var(--color-accent)_0_1.5rem,var(--color-pop)_1.5rem_3rem)]" />
      <div className="flex flex-col gap-5 p-5 sm:flex-row sm:items-center sm:gap-7 sm:p-7">
        <Portrait fake={fake} className="size-32 sm:size-40" />
        <div className="min-w-0 flex-1">
          <Name className="font-display text-3xl leading-tight wrap-anywhere sm:text-4xl" dir="auto">{breakable(fake.username || 'Nameless')}</Name>
          {fake.location && <p className="mt-1.5 flex items-center gap-1.5 text-muted"><MapPin className="size-4 shrink-0" aria-hidden /> <span className="wrap-anywhere" dir="auto">{fake.location}</span></p>}
          {fake.description && <p className="mt-3 text-lg leading-snug wrap-anywhere whitespace-pre-wrap" dir="auto">{fake.description}</p>}
          {fake.joinedAt && <p className="mt-2 text-sm text-muted">Fake since {since(fake.joinedAt)}</p>}
          {children}
        </div>
      </div>
    </section>
  );
}
