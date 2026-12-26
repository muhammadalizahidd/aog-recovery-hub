import { Check, ChevronDown, TriangleAlert } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { FLOW } from '../../shared/flow.js';

const WORD: Record<string, string> = { done: 'Done', current: 'Now', attention: 'Check again', later: 'Not started' };

/** The nine steps. Every one can be opened at any time. */
export function StepBar({ d, step }: { d?: any; step: string }) {
  const [open, setOpen] = useState(false);
  const nav = useRef<HTMLElement>(null);
  const n = FLOW.findIndex((s) => s.key === step);
  useEffect(() => setOpen(false), [step]);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => !nav.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', key); };
  }, [open]);
  const states = FLOW.map((_, k) => d?.steps[k].state ?? (k ? 'later' : 'current'));
  return (
    <nav className="stepbar" ref={nav} aria-label="Steps">
      <button type="button" className="stepbar-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>Step {n + 1} of {FLOW.length}</span><b>{FLOW[n].title}</b>{states.includes('attention') && <TriangleAlert aria-hidden="true" />}<ChevronDown aria-hidden="true" />
      </button>
      <ol className={open ? 'open' : ''}>
        {FLOW.map((s, k) => {
          const word = WORD[states[k]];
          const inner = <><i>{states[k] === 'done' ? <Check className="tick" aria-hidden="true" /> : states[k] === 'attention' ? <TriangleAlert aria-hidden="true" /> : k + 1}</i><span><b>{s.title}</b><small>{word}</small></span></>;
          return <li key={s.key} className={states[k]}>{d ? <Link to={`/incidents/${d.incident.id}/${s.key}`} state={{ moved: true }} aria-current={k === n ? 'step' : undefined}>{inner}</Link> : <span aria-current={k === n ? 'step' : undefined}>{inner}</span>}</li>;
        })}
      </ol>
    </nav>
  );
}
