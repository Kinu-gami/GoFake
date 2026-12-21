import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';

// jsdom has none of these.
HTMLDialogElement.prototype.showModal ??= function showModal() { this.open = true; };
HTMLDialogElement.prototype.close ??= function close() { this.open = false; };
globalThis.IntersectionObserver = class {
  static latest = null;
  constructor(callback) { this.constructor.latest = this; this.callback = callback; }
  observe() {}
  disconnect() {}
  enter() { this.callback([{ isIntersecting: true }]); }
};
window.scrollTo = () => {};
Element.prototype.scrollIntoView = () => {};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
