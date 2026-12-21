import { memo } from 'react';
import { AVATAR } from '../constants.js';

const INK = '#2b1038';
// The head, and the disc behind it.
const COLOURS = [
  ['#ffd21f', '#3d63ff'],
  ['#ff5c3d', '#a5efd0'],
  ['#4f82ff', '#ffe14a'],
  ['#33c482', '#ffb0d2'],
  ['#ff8abb', '#54237a'],
  ['#a578ff', '#d8f35f'],
  ['#ff9f36', '#0f858c'],
  ['#fff3e6', '#ff5c3d'],
];

const PETALS = Array.from({ length: 8 }, (_, i) => [50 + 23 * Math.cos((i * Math.PI) / 4), 56 + 23 * Math.sin((i * Math.PI) / 4)]);
const SHAPES = [
  () => <circle cx="50" cy="56" r="33" />,
  () => <rect x="18" y="24" width="64" height="65" rx="21" />,
  () => <g><circle cx="50" cy="56" r="26" />{PETALS.map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r="12" />)}</g>,
  () => <path d="M50 21c24 0 33 27 33 54 0 9-5 14-14 14H31c-9 0-14-5-14-14 0-27 9-54 33-54Z" />,
  () => <path d="M22 25c1-4 4-4 7-2l12 9h18l12-9c3-2 6-2 7 2v36c0 17-12 29-28 29S22 78 22 61Z" />,
];

const line = { fill: 'none', stroke: INK, strokeWidth: 4, strokeLinecap: 'round', strokeLinejoin: 'round' };
// Crowd.jsx sets --look-x and --look-y, so that a face can watch the pointer.
const Pupil = ({ cx, cy, r = 4.5 }) => <circle cx={cx} cy={cy} r={r} fill={INK} className="transition-transform duration-150 ease-out [transform:translate(var(--look-x,0),var(--look-y,0))]" />;
const Eye = ({ cx, cy = 50, r = 8.5, pupil }) => <><circle cx={cx} cy={cy} r={r} fill="#fff" /><Pupil cx={cx} cy={cy} r={pupil} /></>;
const HEART = 'M0 7C-9 0-8-7-3.500-7-1.500-7 0-5 0-4 0-5 1.500-7 3.500-7 8-7 9 0 0 7Z';

const EYES = [
  () => <><Eye cx={37} /><Eye cx={63} /></>,
  () => <path {...line} d="M30 50q7 6 14 0M56 50q7 6 14 0" />,
  () => <><Eye cx={36} r={11} pupil={5.5} /><Eye cx={64} r={6.5} pupil={3.2} /></>,
  () => <><Eye cx={37} /><path {...line} d="M56 52q7-8 14 0" /></>,
  () => <g fill="#e0214f"><path d={HEART} transform="translate(37 51)" /><path d={HEART} transform="translate(63 51)" /></g>,
  () => <><Eye cx={37} /><Eye cx={63} /><path {...line} d="M28 41l14 4M72 41l-14 4" /></>,
];

const MOUTHS = [
  () => <path {...line} d="M38 68q12 12 24 0" />,
  () => <><path d="M35 66h30c0 11-6 17-15 17s-15-6-15-17Z" fill={INK} /><path d="M39 66h22v4H39z" fill="#fff" /></>,
  () => <path {...line} d="M40 72h20" />,
  () => <><path {...line} d="M38 68q12 10 24 0" /><path d="M50 73.500h9v5a4.500 4.500 0 0 1-9 0Z" fill="#e0214f" /></>,
  () => <ellipse cx="50" cy="73" rx="5.500" ry="6.500" fill={INK} />,
  () => <><path {...line} d="M35 69h30" /><path d="M39 70h7l-3.500 7ZM54 70h7l-3.500 7Z" fill="#fff" /></>,
];

const EXTRAS = [
  () => null,
  () => <><path d="M50 2 64 29q-14 5-28 0Z" fill="#33c482" /><path d="M43 15.500 57 15l3 6-20 1Z" fill="#fff" /><circle cx="50" cy="4" r="4" fill="#ff8abb" /></>,
  () => <path d="M50 63c-5-5-11-3-15 1-3 3-7 3-9 0 0 9 16 12 24 3 8 9 24 6 24-3-2 3-6 3-9 0-4-4-10-6-15-1Z" fill={INK} />,
  () => <g {...line} strokeWidth="3.500"><circle cx="37" cy="50" r="12" /><circle cx="63" cy="50" r="12" /><path d="M49 49q1-2 2 0M25 48l-7-2M75 48l7-2" /></g>,
  () => <g fill="none" stroke="#b8860b" strokeWidth="3.500"><circle cx="63" cy="50" r="12.500" /><path d="M73 58q5 12 1 26" strokeWidth="2" /></g>,
  () => <><path d="M34 27 31 2q19-5 38 0l-3 25Z" fill={INK} /><path d="M33.500 21.500 32.700 15q17.300 4 34.600 0l-.8 6.500q-16.500 4-33 0Z" fill="#e0214f" /><path d="M20 28q30 9 60 0" fill="none" stroke={INK} strokeWidth="6" strokeLinecap="round" /></>, // no crown: that one has to be won
  () => <path d="M16 45c8-9 24-9 34-3 10-6 26-6 34 3 1 13-6 22-18 22-8 0-12-5-16-8-4 3-8 8-16 8-12 0-19-9-18-22Z" fill={INK} />,
  () => <g transform="translate(68 27) rotate(18)"><path d="M0 0C-6-9-17-9-16 0S-6 9 0 0C6-9 17-9 16 0S6 9 0 0Z" fill="#e0214f" /><circle r="4" fill="#fff" /></g>,
];
const MASK = 6; // worn under the eyes; everything else goes on top

/** A drawn face, made of the numbers in an avatar. `cutout` leaves out the disc behind it. */
export const Face = memo(function Face({ avatar, className = 'size-10', cutout = false }) {
  if (!avatar)
    return (
      <span aria-hidden className={`grid shrink-0 place-items-center rounded-full bg-sunken font-display text-muted ${className}`}>?</span>
    );
  const [head, disc] = COLOURS[avatar.color] ?? COLOURS[0];
  const part = (list, index) => (list[index] ?? list[0])();
  return (
    <svg viewBox="0 0 100 100" aria-hidden className={`shrink-0 ${cutout ? 'overflow-visible' : 'rounded-full'} ${className}`}>
      {!cutout && <rect width="100" height="100" fill={disc} />}
      <g transform={cutout ? undefined : 'translate(8 7) scale(0.84)'}>
        <g fill={head}>{part(SHAPES, avatar.shape)}</g>
        {avatar.extra === MASK && part(EXTRAS, MASK)}
        {part(EYES, avatar.eyes)}
        {part(MOUTHS, avatar.mouth)}
        {avatar.extra !== MASK && part(EXTRAS, avatar.extra)}
      </g>
    </svg>
  );
});

const any = (choices) => Math.floor(Math.random() * choices);
/** The same face every time for the same text, such as a message's id: for someone who posted without a fake. */
export function faceFor(seed) {
  let hash = 2166136261;
  for (const char of String(seed)) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0;
  return Object.fromEntries(Object.entries(AVATAR).map(([name, choices]) => {
    const pick = hash % choices;
    hash = Math.floor(hash / choices) || Math.imul(hash ^ 0x9e3779b9, 16777619) >>> 0;
    return [name, pick];
  }));
}
export const randomFace = () => Object.fromEntries(Object.entries(AVATAR).map(([name, choices]) => [name, any(choices)]));
export const headColour = (avatar) => COLOURS[avatar.color]?.[0];
