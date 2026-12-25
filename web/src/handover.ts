import { useEffect } from 'react';
import { lastWrite, useHub, type Role } from './api';

// Demo only. When a step is finished, the next one often belongs to someone else. The demo then
// goes back to the top of the page, changes to that person, and says so.

/** The step last seen for each incident, so that opening a page never changes the role by itself. */
const seen = new Map<number, string>();
/** Set while the demo runs by itself, because it changes role through the menu itself. */
export const pilot = { busy: false };
/** The demo jumped to another stage: treat its next step as new. */
export const expectHandover = (id: number) => seen.set(id, '');

export function useHandover(d: any) {
  const { state, switchTo, handover } = useHub();
  const id = d?.incident.id as number | undefined;
  const role = (d?.next.role ?? null) as Role | null;
  const step = d ? `${d.next.key}:${d.next.part_id ?? ''}:${role}` : undefined;
  useEffect(() => {
    if (!id || !step) return;
    const before = seen.get(id);
    seen.set(id, step);
    // Only follow work done in this window. Another window may be open as someone else.
    if (!state.demo || pilot.busy || before === undefined || before === step || Date.now() - lastWrite() > 60_000) return;
    handover(null);
    window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    if (!role || role === state.user.role || state.user.role === 'viewer') return;
    switchTo(role).then((ok) => { if (ok) handover(role, d.next.text); });
  }, [id, step]);
}
