import { Info } from 'lucide-react';
import { useId, useRef, type ReactNode } from 'react';
import { ABOUT, type About } from './about';

/** A small "i" that tells what a page is for. The browser closes it on Escape and on a click elsewhere. */
export function InfoMark({ of, name = 'this page' }: { of: About; name?: string }) {
  const id = `about${useId()}`;
  const button = useRef<HTMLButtonElement>(null);
  const place = (el: HTMLElement) => {
    const b = button.current!.getBoundingClientRect();
    const wide = document.documentElement.clientWidth;
    const width = Math.min(320, wide - 24);
    const left = Math.max(12, Math.min(b.left - 14, wide - width - 12));
    Object.assign(el.style, { width: `${width}px`, left: `${left + scrollX}px`, top: `${b.bottom + scrollY + 9}px` });
    // Near the bottom of the window it opens upwards.
    if (b.bottom + el.offsetHeight + 20 > innerHeight && b.top > el.offsetHeight + 20) el.style.top = `${b.top + scrollY - el.offsetHeight - 9}px`;
  };
  return (
    <>
      <button type="button" className="info-mark" ref={button} popoverTarget={id} aria-label={`About ${name}`} title={`About ${name}`}><Info aria-hidden="true" /></button>
      <div id={id} popover="auto" className="info-panel" role="note" onToggle={(e) => e.newState === 'open' && place(e.currentTarget)}>
        {ABOUT[of].map((t) => <p key={t}>{t}</p>)}
      </div>
    </>
  );
}

/** The title of a page with its info mark. */
export const Title = ({ about, children, className }: { about: About; children: ReactNode; className?: string }) => (
  <div className="titled"><h1 className={className}>{children}</h1><InfoMark of={about} /></div>
);
