import { useCallback, useState } from 'react';

type Values = Record<string, string>;
type Edits = Record<string, { v: string; base: string }>;
const read = (key: string): Edits => {
  try { return JSON.parse(sessionStorage.getItem(key) ?? '{}'); } catch { return {}; }
};

/**
 * A form that keeps unfinished input in this tab, so that leaving a step or reloading loses nothing.
 * Only edited fields are kept. The rest always follows the saved record.
 */
export function useForm<T extends Values>(name: string, saved: T) {
  const key = `aog-form:${name}`;
  const [held, setHeld] = useState(() => ({ key, edits: read(key) }));
  const edits = held.key === key ? held.edits : read(key);
  const put = useCallback((change: (old: Edits) => Edits) => setHeld((h) => {
    const next = change(h.key === key ? h.edits : read(key));
    try { if (Object.keys(next).length) sessionStorage.setItem(key, JSON.stringify(next)); else sessionStorage.removeItem(key); } catch { /* storage is blocked */ }
    return { key, edits: next };
  }), [key]);
  const v = { ...saved } as T;
  for (const [k, e] of Object.entries(edits)) if (k in saved) (v as Values)[k] = e.v;
  const change = (values: Partial<T>) => put((old) => {
    const next = { ...old };
    for (const [k, x] of Object.entries(values) as [string, string][]) {
      if (x === saved[k]) delete next[k];
      else next[k] = { v: x, base: old[k]?.base ?? saved[k] };
    }
    return next;
  });
  return {
    v, change,
    dirty: Object.entries(edits).some(([k, e]) => k in saved && e.v !== saved[k]),
    clear: () => put(() => ({})),
    /** What somebody else saved in this field after the user began to edit it. */
    moved: (k: keyof T & string) => (edits[k] && edits[k].base !== saved[k] && edits[k].v !== saved[k] ? saved[k] || 'empty' : undefined),
    set: (k: keyof T & string) => ({ name: k, value: v[k], onChange: (e: { target: { value: string } }) => change({ [k]: e.target.value } as Partial<T>) }),
  };
}
export type Form<T extends Values> = ReturnType<typeof useForm<T>>;
