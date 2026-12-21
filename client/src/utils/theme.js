import { useSyncExternalStore } from 'react';

const KEY = 'gofake-theme';
export const THEMES = ['day', 'night'];
const root = document.documentElement;
const listeners = new Set();
const matches = (query) => window.matchMedia?.(query).matches ?? false;

export const prefersStill = () => matches('(prefers-reduced-motion: reduce)');
export const readTheme = () => root.dataset.theme ?? THEMES[0];

function apply(theme) {
  root.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', getComputedStyle(root).getPropertyValue('--color-canvas').trim());
  listeners.forEach((listener) => listener());
}

/** Called once before the first paint. Follows the device until someone chooses. */
export function startTheme() {
  let saved;
  try {
    saved = localStorage.getItem(KEY);
  } catch { /* storage is switched off */ }
  apply(THEMES.includes(saved) ? saved : THEMES[Number(matches('(prefers-color-scheme: dark)'))]);
}

export function changeTheme(theme) {
  try {
    localStorage.setItem(KEY, theme);
  } catch { /* the choice then lasts until the page closes */ }
  if (!document.startViewTransition || prefersStill()) return apply(theme);
  document.startViewTransition(() => apply(theme));
}

const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
export const useTheme = () => useSyncExternalStore(subscribe, readTheme);
