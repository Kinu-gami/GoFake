import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';
import { prefersStill } from '../utils/theme.js';
import { Face } from './Face.jsx';

const FACES = [
  { avatar: { color: 1, shape: 4, eyes: 5, mouth: 2, extra: 0 }, size: 'size-24 sm:size-32 max-sm:hidden' },
  { avatar: { color: 2, shape: 1, eyes: 0, mouth: 1, extra: 1 }, size: 'size-24 sm:size-36' },
  { avatar: { color: 5, shape: 2, eyes: 2, mouth: 4, extra: 4 }, size: 'size-24 sm:size-32' },
  { avatar: { color: 0, shape: 0, eyes: 0, mouth: 0, extra: 6 }, size: 'size-32 sm:size-48' },
  { avatar: { color: 3, shape: 3, eyes: 3, mouth: 3, extra: 2 }, size: 'size-24 sm:size-36' },
  { avatar: { color: 6, shape: 1, eyes: 1, mouth: 0, extra: 7 }, size: 'size-24 sm:size-32' },
  { avatar: { color: 7, shape: 4, eyes: 0, mouth: 5, extra: 5 }, size: 'size-24 sm:size-36 max-sm:hidden' },
];
const REACH = 5; // how far the eyes move, in the drawing's own units

/** Fakes who watch the pointer. Pressing one starts a fake with that face; "Go fake" does the same for everyone. */
export function Crowd() {
  const box = useRef(null);
  const navigate = useNavigate();
  useEffect(() => {
    if (prefersStill()) return undefined;
    let frame = 0;
    const watch = (e) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        for (const face of box.current?.children ?? []) {
          const rect = face.getBoundingClientRect();
          const [x, y] = [e.clientX - rect.left - rect.width / 2, e.clientY - rect.top - rect.height / 2];
          const far = Math.hypot(x, y) || 1;
          const reach = Math.min(REACH, far / 20);
          face.style.setProperty('--look-x', `${((x / far) * reach).toFixed(1)}px`);
          face.style.setProperty('--look-y', `${((y / far) * reach).toFixed(1)}px`);
        }
      });
    };
    window.addEventListener('pointermove', watch, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', watch);
    };
  }, []);
  return (
    <div ref={box} aria-hidden className="flex items-end justify-center">
      {FACES.map(({ avatar, size }, i) => (
        <span key={avatar.color} onClick={() => navigate('/go-fake', { state: { avatar } })} className={`-mx-1.5 animate-bob cursor-pointer sm:-mx-2 ${size}`} style={{ animationDelay: `${i * -0.7}s` }}>
          <Face avatar={avatar} cutout className="size-full transition-transform duration-200 hover:scale-110" />
        </span>
      ))}
    </div>
  );
}
