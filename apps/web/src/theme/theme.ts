import { useSyncExternalStore } from 'react';
import { local, STORAGE_KEYS } from '../lib/storage';

export type ThemePreference = 'light' | 'dark' | 'system';

const listeners = new Set<() => void>();

function readPreference(): ThemePreference {
  const saved = local.get(STORAGE_KEYS.theme);
  return saved === 'light' || saved === 'dark' ? saved : 'system';
}

let preference: ThemePreference = typeof window === 'undefined' ? 'system' : readPreference();

const systemDark = () =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-color-scheme: dark)').matches;

function apply() {
  const dark = preference === 'dark' || (preference === 'system' && systemDark());
  document.documentElement.classList.toggle('dark', dark);
}

export function setThemePreference(next: ThemePreference): void {
  preference = next;
  if (next === 'system') local.remove(STORAGE_KEYS.theme);
  else local.set(STORAGE_KEYS.theme, next);
  apply();
  for (const listener of listeners) listener();
}

/** Follow OS changes while the preference is "system". Call once at startup. */
export function initTheme(): void {
  apply();
  if (typeof window.matchMedia !== 'function') return;
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (preference === 'system') apply();
  });
}

export function useThemePreference(): ThemePreference {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => preference,
    () => preference,
  );
}
