import type { CSSProperties } from 'react';
import { ms } from './format';
import { Plane } from './ui';

export type Mark = { at: string; label: string; time?: string };

/**
 * The taxi line: solid for time already spent on the ground, dashed for time
 * still expected, with the aircraft at the present moment.
 */
export function GroundLine({ from, to, start, now, end, done, marks = [], label }: {
  from: number; to: number; start: string; now: string; end?: string | null; done?: boolean; marks?: Mark[]; label: string;
}) {
  const x = (t: string | number) => Math.min(100, Math.max(0, ((typeof t === 'number' ? t : ms(t)) - from) / (to - from) * 100));
  const [a, n] = [x(start), x(now)];
  const e = end && ms(end) > ms(now) ? x(end) : n;
  return (
    <>
    <div className="ground" role="img" aria-label={label}>
      <i className="taxi" style={{ left: `${a}%`, width: `${n - a}%` }} />
      {!done && e > n && <i className="taxi ahead" style={{ left: `${n}%`, width: `${e - n}%` }} />}
      <i className="stop" style={{ left: `${a}%` }} />
      {!done && e > n && <i className="stop" style={{ left: `${e}%` }} />}
      {marks.map((m, i) => (
        <span key={i} className={`mark ${i % 2 ? 'below' : 'above'}${x(m.at) > 85 ? ' end' : x(m.at) < 8 ? ' begin' : ''}`} style={{ left: `${x(m.at)}%` } as CSSProperties}>
          <b>{m.time}</b> {m.label}
        </span>
      ))}
      <span className="craft" style={{ left: `max(30px, ${n}%)`, '--start': `max(30px, ${a}%)` } as CSSProperties}><Plane /></span>
    </div>
    {/* Phones have no room for labels on the line, so they get this list. */}
    {marks.length > 0 && <ul className="marks phone" aria-hidden="true">{marks.map((m, i) => <li key={i}><b>{m.time}</b>{m.label}</li>)}</ul>}
    </>
  );
}
