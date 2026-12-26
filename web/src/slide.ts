import { useLayoutEffect, useRef } from 'react';

/** Slides the children of a list to their new place when their order changes. Each child needs data-id. */
export function useSlide<T extends HTMLElement = HTMLDivElement>(order: string) {
  const ref = useRef<T>(null);
  const was = useRef(new Map<string, { x: number; y: number }>());
  useLayoutEffect(() => {
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const seen = new Map<string, { x: number; y: number }>();
    for (const el of (ref.current?.children ?? []) as Iterable<HTMLElement>) {
      const key = el.dataset.id!;
      const place = { x: el.offsetLeft, y: el.offsetTop };
      const old = was.current.get(key);
      seen.set(key, place);
      const [dx, dy] = old ? [old.x - place.x, old.y - place.y] : [0, 0];
      if (!still && Math.hypot(dx, dy) > 4) el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: 520, easing: 'cubic-bezier(.16,1,.3,1)' });
    }
    was.current = seen;
  }, [order]);
  return ref;
}
