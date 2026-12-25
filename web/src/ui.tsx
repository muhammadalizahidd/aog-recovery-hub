import { useEffect, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { useBusy, useHub, type Role } from './api';
import { PERMISSIONS, can } from '../../shared/permissions.js';
import { initials, roleName, roleTitle } from './format';

export type Permission = keyof typeof PERMISSIONS;

export const PLANE = 'M97 50C95 46.500 88 45 82 45L60 45 38 10 30 10 42 45 18 45.500 10 34 5 34 9 50 5 66 10 66 18 54.500 42 55 30 90 38 90 60 55 82 55C88 55 95 53.500 97 50Z';
export const Plane = ({ className }: { className?: string }) => (
  <svg className={className} viewBox="0 0 100 100" aria-hidden="true"><path d={PLANE} /></svg>
);

/** A button that runs async work and cannot be pressed twice. */
export function Do({ work, children, kind = '', ...rest }: { work: () => Promise<unknown>; kind?: string } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'>) {
  const [busy, start] = useBusy();
  return (
    <button type="button" className={kind} {...rest} disabled={busy || rest.disabled} aria-busy={busy} onClick={() => start(work)}>
      {children}
    </button>
  );
}

/** Fills the empty fields of the form around it with sample values. Demo only. */
export function Autofill({ fill, disabled, auto }: { fill: () => unknown; disabled?: boolean; auto?: string }) {
  const { state, say } = useHub();
  const [busy, start] = useBusy();
  const ref = useRef<HTMLButtonElement>(null);
  if (!state.demo) return null;
  const work = async () => {
    const box = ref.current!.closest('form, dialog, .draft, .row')!;
    const fields = () => [...box.querySelectorAll<HTMLInputElement>('input:not([type=radio]), select, textarea')];
    const before = new Map(fields().map((f) => [f, f.value]));
    try {
      await fill();
    } catch (e) {
      return say((e as Error).message, true);
    }
    await new Promise((r) => setTimeout(r, 30));
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    fields().filter((f) => before.get(f) !== f.value).forEach((f, n) => f.animate(
      [{ color: 'transparent', background: 'var(--taxi)' }, { color: 'var(--ink)', background: 'var(--secondary-tint)', offset: 0.6 }, {}],
      { duration: 800, delay: n * 220, fill: 'backwards', easing: 'ease-out' }));
  };
  return <button ref={ref} type="button" className="autofill" data-auto={auto} disabled={busy || disabled} title="Fill the empty fields with sample data" onClick={() => start(work)}>Autofill</button>;
}

export function Field({ label, hint, flag, children }: { label: string; hint?: ReactNode; flag?: boolean; children: ReactNode }) {
  return (
    <label className={`field${flag ? ' flag' : ''}`}>
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}

export const Urgency = ({ level }: { level: string | null }) => (
  <span className={`urgency ${level ?? 'none'}`}>{level ? level[0].toUpperCase() + level.slice(1) : 'Not triaged'}</span>
);

const MODES: Record<string, [string, string]> = {
  live: ['AI draft', 'Written by the AI service. A person must check it.'],
  sample: ['Saved sample', 'The AI service is not in use. This is stored sample output.'],
  template: ['Template', 'The AI service is not in use. This was filled in from a template.'],
};
export const Mode = ({ mode }: { mode: string }) => <span className="mode" title={MODES[mode][1]}>{MODES[mode][0]}</span>;

export const Avatar = ({ name }: { name: string }) => <span className="avatar" aria-hidden="true">{initials(name)}</span>;

/** The same person as a small tag, for use beside text. */
export function RoleBadge({ role, outside = 'Outside the team' }: { role: Role | null; outside?: string }) {
  const { state } = useHub();
  if (!role) return <span className="role outside">{outside}</span>;
  const mine = role === state.user.role;
  return <span className={`role${mine ? ' me' : ''}`}><Avatar name={state.team[role]} />{mine ? 'You' : state.team[role]}<small>{roleTitle(role)}</small></span>;
}

/** Changes straight to the person who can do this step. Any other role is in the account menu. */
export function ChangeRole({ to, step }: { to: Role; step: string }) {
  const { state, switchTo, handover } = useHub();
  return state.demo ? <Do data-auto="change-role" work={async () => { if (await switchTo(to)) handover(to, step); }}>Change to {state.team[to]}</Do> : null;
}

/** Shown in place of a control that this role may not use: what it is, and who can. */
export function Locked({ perm, change }: { perm: Permission; change?: boolean }) {
  const { label, roles } = PERMISSIONS[perm];
  return (
    <div className="locked">
      <p><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 7V5a4 4 0 0 1 8 0v2h1v7H3V7h1Zm2 0h4V5a2 2 0 0 0-4 0v2Z" /></svg>{label}: {roles.map(roleName).join(' or ')} only</p>
      {change && <ChangeRole to={roles[0] as Role} step={`${label}.`} />}
    </div>
  );
}

/** Children for roles that may do this, a padlock for everyone else. */
export function Guard({ perm, change, children }: { perm: Permission; change?: boolean; children: ReactNode }) {
  const { state } = useHub();
  return can(state.user.role, perm) ? <>{children}</> : <Locked perm={perm} change={change} />;
}

export function Dialog({ title, onClose, side, children }: { title: string; onClose: () => void; side?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    if (!el.open) el.showModal();
  }, []);
  return (
    <dialog ref={ref} className={side ? 'side' : ''} aria-label={title} onClose={onClose} onClick={(e) => e.target === ref.current && ref.current.close()}>
      <div className="dialog">
        <header>
          <h2>{title}</h2>
          <button type="button" className="plain" onClick={() => ref.current!.close()}>Close</button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

export const Loading = ({ error, text = 'Loading' }: { error?: Error; text?: string }) =>
  error ? <p className="notice" role="alert">{error.message}</p> : <p className="quiet loading" role="status">{text}</p>;
