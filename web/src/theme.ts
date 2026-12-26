import { useSyncExternalStore } from 'react';

/** The colours themselves are in styles.css. `dots` are the samples in the menu, `bar` colours the browser's own bar. */
export const THEMES = {
  green: { name: 'Green and gold', dots: ['#0f4a37', '#f0b429'], bar: '#07231a' },
  navy: { name: 'Navy and brass', dots: ['#22364f', '#d5ab6d'], bar: '#101c2c' },
} as const;
export type Theme = keyof typeof THEMES;

const KEY = 'aog-theme';
const saved = (): Theme => {
  try { return localStorage.getItem(KEY) === 'navy' ? 'navy' : 'green'; } catch { return 'green'; }
};
let theme = saved();
const listeners = new Set<() => void>();

export function applyTheme() {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', THEMES[theme].bar);
}
function change(next: Theme) {
  theme = next;
  applyTheme();
  listeners.forEach((l) => l());
}
export function setTheme(next: Theme) {
  try { localStorage.setItem(KEY, next); } catch { /* storage is blocked, so the choice lasts until the page closes */ }
  change(next);
}
// Other open tabs follow.
addEventListener('storage', (e) => { if (e.key === KEY) change(saved()); });

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const useTheme = () => useSyncExternalStore(subscribe, () => theme);

/** Each theme has its own set of aircraft pictures. */
export const picture = (name: string, of: Theme) => `/img/${of === 'navy' ? 'navy/' : ''}${name}.webp`;
