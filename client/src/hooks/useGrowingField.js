import { useLayoutEffect } from 'react';

/** Keeps a text box as tall as its text. `shown` changes when the box appears again. */
export function useGrowingField(ref, text, shown) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [ref, text, shown]);
}
