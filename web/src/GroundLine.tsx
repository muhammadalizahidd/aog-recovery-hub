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
  // Labels that would overlap are left off the line, the middle ones first. The spoken label and the phone list keep them all.
  const spots = marks.map((m, i) => {
    const at = x(m.at);
    const align = at > 85 ? 'end' : at < 8 ? 'begin' : '';
    const wide = (m.label.length + (m.time?.length ?? 0) + 1) * 0.62;
    const left = align === 'end' ? at - wide : align ? at : at - wide / 2;
    return { m, i, at, align, side: i % 2 ? 'below' : 'above', from: left, to: left + wide };
  });
  const placed: typeof spots = [];
  for (const s of [spots[0], spots.at(-1), ...spots.slice(1, -1)]) if (s && !placed.some((p) => p === s || (p.side === s.side && p.from < s.to && s.from < p.to))) placed.push(s);
  return (
    <>
    <div className="ground" role="img" aria-label={label}>
      <i className="taxi" style={{ left: `${a}%`, width: `${n - a}%` }} />
      {!done && e > n && <i className="taxi ahead" style={{ left: `${n}%`, width: `${e - n}%` }} />}
      <i className="stop" style={{ left: `${a}%` }} />
      {!done && e > n && <i className="stop" style={{ left: `${e}%` }} />}
      {placed.map(({ m, i, at, align, side }) => (
        <span key={i} className={`mark ${side} ${align}`} style={{ left: `${at}%` } as CSSProperties}>
          <b>{m.time}</b> {m.label}
        </span>
      ))}
      <span className="craft" style={{ left: `clamp(30px, ${n}%, calc(100% - 12px))`, '--start': `max(30px, ${a}%)` } as CSSProperties}><Plane /></span>
    </div>
    {/* Phones have no room for labels on the line, so they get this list. */}
    {marks.length > 0 && <ul className="marks phone" aria-hidden="true">{marks.map((m, i) => <li key={i}><b>{m.time}</b>{m.label}</li>)}</ul>}
    </>
  );
}
