import { FLOW, stepIndex } from '../../shared/flow.js';
import { useHub, type Role } from './api';
import { RoleBadge } from './ui';

const OUTSIDE: Record<string, string> = { delivery: 'Courier, simulated' };

/** Every step of a recovery with its owner. With an incident, it also shows progress. */
export function Steps({ d }: { d?: any }) {
  const { state } = useHub();
  const cancelled = d?.incident.status === 'cancelled';
  const now = d && !cancelled ? stepIndex(d.next, d.incident) : -1;
  return (
    <ol className={`steps${d ? '' : ' plain-steps'}`}>
      {FLOW.map((s, n) => {
        const mode = !d || cancelled ? '' : n < now ? 'done' : n === now ? 'now' : 'later';
        const owner = (n === now ? d.next.role : s.role) as Role | null;
        return (
          <li key={s.key} className={mode} aria-current={mode === 'now' ? 'step' : undefined}>
            <span className="dot">{mode === 'done' ? <><span aria-hidden="true">✓</span><span className="sr">Done</span></> : n + 1}</span>
            <div><b>{s.title}</b>{(!d || mode === 'now') && <p>{s.why}</p>}</div>
            <RoleBadge role={owner} outside={OUTSIDE[s.key] ?? 'Suppliers, simulated'} />
            {mode === 'now' && owner === state.user.role && <em>Your turn</em>}
          </li>
        );
      })}
    </ol>
  );
}
