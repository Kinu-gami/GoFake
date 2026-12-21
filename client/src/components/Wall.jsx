import { useLayoutEffect, useRef, useState } from 'react';

const ROW = 8;
const GAP = 24;

/** Two columns of cards of any height, without holes, and still newest first for keyboards and screen readers. */
export const Wall = ({ children }) => <div className="grid items-start gap-6 sm:auto-rows-[8px] sm:grid-cols-2 sm:gap-y-0">{children}</div>;

/** One card. It tells the grid how many rows it needs, again whenever it grows. */
export function Cell({ children }) {
  const inner = useRef(null);
  const [rows, setRows] = useState(30);
  useLayoutEffect(() => {
    const measure = () => setRows(Math.ceil((inner.current.offsetHeight + GAP) / ROW));
    measure();
    if (!window.ResizeObserver) return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(inner.current);
    return () => observer.disconnect();
  }, []);
  return (
    <div className="min-w-0 sm:[grid-row-end:var(--rows)]" style={{ '--rows': `span ${rows}` }}>
      <div ref={inner}>{children}</div>
    </div>
  );
}
