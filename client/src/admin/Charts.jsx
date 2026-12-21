import { animate } from 'motion/react';
import { useEffect, useId, useRef, useState } from 'react';
import { prefersStill } from '../utils/theme.js';

const day = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en', { month: 'short', day: 'numeric', timeZone: 'UTC' });

function niceMax(value) {
  if (value <= 4) return 4;
  const step = 10 ** Math.floor(Math.log10(value));
  return [1, 2, 2.5, 3, 4, 5, 6, 8, 10].map((m) => m * step).find((m) => m >= value && Number.isInteger(m));
}

/** A number that counts up to its value, and on from there when it changes. */
export function Count({ value }) {
  const [shown, setShown] = useState(() => (prefersStill() ? value : 0));
  const from = useRef(shown);
  useEffect(() => {
    const run = animate(from.current, value, {
      duration: prefersStill() ? 0 : 0.9,
      ease: 'easeOut',
      onUpdate: (n) => {
        from.current = n;
        setShown(Math.round(n));
      },
    });
    return () => run.stop();
  }, [value]);
  return shown.toLocaleString('en');
}

const Table = ({ rows, field, unit }) => (
  <details className="mt-2 text-sm">
    <summary className="w-fit cursor-pointer text-muted hover:text-ink">Show as a table</summary>
    <table className="mt-2 w-full tabular-nums">
      <thead><tr className="text-left text-muted"><th className="font-medium">Day (UTC)</th><th className="text-right font-medium">{unit}</th></tr></thead>
      <tbody>{rows.map((r) => <tr key={r.date} className="border-t border-line"><td className="py-1">{day(r.date)}</td><td className="text-right">{r[field]}</td></tr>)}</tbody>
    </table>
  </details>
);

/** The main chart: the same evening sky as the public page, with the days as its tide. */
export function TideChart({ title, rows, field, unit }) {
  const id = useId();
  const [active, setActive] = useState(null);
  const max = niceMax(Math.max(...rows.map((r) => r[field])));
  const last = rows.length - 1;
  const at = rows.map((r, i) => [(i / Math.max(1, last)) * 100, 100 - (r[field] / max) * 100]);
  // Flat at every day, so the curve never rises above or dips below a real value.
  const line = at.map(([x, y], i) => (i ? `C${(at[i - 1][0] + x) / 2} ${at[i - 1][1]} ${(at[i - 1][0] + x) / 2} ${y} ${x} ${y}` : `M${x} ${y}`)).join('');
  const [x, y] = at[active ?? last];
  const follow = (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    setActive(Math.max(0, Math.min(last, Math.round(((e.clientX - box.left) / box.width) * last))));
  };
  return (
    <figure className="card overflow-hidden">
      <figcaption className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2 p-6 pb-0">
        <span>
          <span className="block text-sm font-medium">{title}</span>
          <span className="mt-1 block font-display text-6xl leading-none"><Count value={rows.reduce((sum, r) => sum + r[field], 0)} /></span>
          <span className="mt-2 block text-sm text-muted">in {rows.length} days</span>
        </span>
        <span className="text-right" aria-live="polite">
          <span className="block text-sm text-muted">{active === null || active === last ? 'Today' : day(rows[active].date)}</span>
          <span className="block text-2xl font-semibold tabular-nums">{rows[active ?? last][field]}</span>
        </span>
      </figcaption>
      <div className="px-6 pt-8">
        <div className="relative h-48 touch-pan-y" onPointerMove={follow} onPointerDown={follow} onPointerLeave={() => setActive(null)}>
          <span className="absolute -top-5 left-0 text-xs text-muted tabular-nums">{max}</span>
          <svg aria-hidden viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
            <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop stopColor="var(--color-chart)" stopOpacity="0.5" /><stop offset="1" stopColor="var(--color-chart)" stopOpacity="0.06" /></linearGradient></defs>
            {[0, 50, 100].map((h) => <path key={h} d={`M0 ${h}H100`} stroke="var(--color-muted)" strokeOpacity={h === 100 ? 0.5 : 0.2} vectorEffect="non-scaling-stroke" />)}
            <path d={`${line}V100H0Z`} fill={`url(#${id})`} />
            <path d={line} fill="none" stroke="var(--color-chart)" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          </svg>
          {active !== null && <span aria-hidden className="absolute inset-y-0 w-px bg-muted/60" style={{ left: `${x}%` }} />}
          <span aria-hidden className="absolute size-3 -translate-1/2 rounded-full bg-accent ring-4 ring-accent/25" style={{ left: `${x}%`, top: `${y}%` }} />
        </div>
      </div>
      <div className="px-6 pt-2 pb-5">
        <div className="flex justify-between text-xs text-muted"><span>{day(rows[0].date)}</span><span>{day(rows[last].date)}</span></div>
        <Table rows={rows} field={field} unit={unit} />
      </div>
    </figure>
  );
}

/** One measure per day. Separate charts, not a second axis, when there is more than one measure. */
export function DailyBars({ title, rows, field, unit }) {
  const [active, setActive] = useState(null);
  const max = niceMax(Math.max(...rows.map((r) => r[field])));
  const total = rows.reduce((sum, r) => sum + r[field], 0);
  const shown = active === null ? null : rows[active];
  return (
    <figure className="card min-w-0 p-5">
      <figcaption className="flex items-baseline justify-between gap-2">
        <span className="font-semibold">{title}</span>
        <span className="text-sm text-muted tabular-nums" aria-live="polite">
          {shown ? `${day(shown.date)}: ${shown[field]}` : `${total} in ${rows.length} days`}
        </span>
      </figcaption>
      <div className="relative mt-4 h-36 border-b border-muted/50" onMouseLeave={() => setActive(null)}>
        <div className="pointer-events-none absolute inset-x-0 top-0 border-t border-line text-xs text-muted tabular-nums"><span className="bg-surface pr-1">{max}</span></div>
        <div className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-line" />
        <div className="absolute inset-0 flex">
          {rows.map((row, i) => (
            <div key={row.date} onMouseEnter={() => setActive(i)} className="flex h-full flex-1 items-end justify-center px-px">
              <div
                className={`w-full max-w-6 rounded-t-[4px] transition-colors ${active === i ? 'bg-accent-dark' : 'bg-chart'}`}
                style={{ height: `${(row[field] / max) * 100}%`, minHeight: row[field] ? 3 : 0 }}
              />
            </div>
          ))}
        </div>
      </div>
      <div className="mt-1.5 flex justify-between text-xs text-muted"><span>{day(rows[0].date)}</span><span>{day(rows.at(-1).date)}</span></div>
      <Table rows={rows} field={field} unit={unit} />
    </figure>
  );
}

/** Ranked counts, each labelled with its value. */
export function RankedBars({ title, rows, empty }) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <section className="card p-5">
      <h2 className="font-semibold">{title}</h2>
      {rows.length === 0 && <p className="mt-3 text-sm text-muted">{empty}</p>}
      <ul className="mt-4 space-y-3 text-sm">
        {rows.map((r) => (
          <li key={r.label}>
            <div className="flex justify-between gap-3"><span>{r.label}</span><span className="tabular-nums">{r.count}</span></div>
            <div className="mt-1 h-2"><div className="h-full rounded-r-[4px] bg-chart" style={{ width: `${(r.count / max) * 100}%` }} /></div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Numbers that belong together, in one panel and not a row of boxes. */
export const StatStrip = ({ children }) => <div className="card grid gap-px overflow-hidden bg-line sm:grid-cols-2 xl:grid-cols-4">{children}</div>;

export function Stat({ label, value, note }) {
  return (
    <div className="bg-surface p-5">
      <p className="text-sm text-muted">{label}</p>
      <p className="mt-1 font-display text-4xl font-medium">{typeof value === 'number' ? <Count value={value} /> : value}</p>
      {note && <p className="mt-1 text-sm text-muted">{note}</p>}
    </div>
  );
}
