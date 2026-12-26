import { useEffect, type RefObject } from 'react';

/** Writes how far the page has scrolled through an element, from 0 to 1, into its --p property. */
export function useProgress(ref: RefObject<HTMLElement | null>, mode: 'pinned' | 'entering') {
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const el = ref.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      if (r.bottom < -200 || r.top > innerHeight + 200) return;
      const p = mode === 'pinned' ? -r.top / Math.max(1, r.height - innerHeight) : (innerHeight - r.top) / Math.min(innerHeight + r.height, innerHeight * 1.6);
      el.style.setProperty('--p', Math.min(1, Math.max(0, p)).toFixed(4));
    };
    const ask = () => { frame ||= requestAnimationFrame(update); };
    update();
    addEventListener('scroll', ask, { passive: true });
    addEventListener('resize', ask);
    return () => { removeEventListener('scroll', ask); removeEventListener('resize', ask); cancelAnimationFrame(frame); };
  }, [ref, mode]);
}
