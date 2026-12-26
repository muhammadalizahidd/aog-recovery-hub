import { useEffect, useRef, type ReactNode } from 'react';

/** A button with a panel under it. Closes on Escape, on a click elsewhere, and when focus leaves. */
export function Menu({ label, title, open, setOpen, children, className = '' }: { className?: string; label: ReactNode; title: string; open: boolean; setOpen: (open: boolean) => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      button.current?.focus();
    };
    const away = (e: Event) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('keydown', key);
    document.addEventListener('pointerdown', away);
    document.addEventListener('focusin', away);
    return () => {
      document.removeEventListener('keydown', key);
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('focusin', away);
    };
  }, [open, setOpen]);
  return (
    <div className={`menu ${className}`} ref={box}>
      <button type="button" className="menu-button" ref={button} title={title} aria-expanded={open} onClick={() => setOpen(!open)}>
        {label}
        <svg className="chevron" viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4" /></svg>
      </button>
      {open && <div className="menu-panel">{children}</div>}
    </div>
  );
}
