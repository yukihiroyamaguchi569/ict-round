import { afterEach, beforeEach, vi } from 'vitest';
import { cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { IDBFactory } from 'fake-indexeddb';

// jsdom provides a real localStorage; clear it so state does not leak between tests.
// jsdom has no IndexedDB; each test gets an empty in-memory one, so a round draft kept by one
// test never shows up in the next. Assigned directly so vi.unstubAllGlobals() keeps it.
beforeEach(() => {
  localStorage.clear();
  globalThis.indexedDB = new IDBFactory();
});

// Vitest globals are disabled, so Testing Library cannot register its auto-cleanup.
afterEach(() => {
  cleanup();
});

// jsdom has no matchMedia; components use it to detect standalone (installed PWA) mode.
window.matchMedia = vi.fn((query: string) => ({
  matches: false,
  media: query,
  onchange: null,
  addListener: vi.fn(),
  removeListener: vi.fn(),
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
  dispatchEvent: vi.fn(),
}));
