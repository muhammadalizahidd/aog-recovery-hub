import { ArrowRight, Check, Lock, X } from 'lucide-react';
import { useEffect, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { useBusy, useHub, type Role } from './api';
import { PERMISSIONS, can, rolesOf } from '../../shared/permissions.js';
import { initials, roleName, roleTitle } from './format';

export type Permission = keyof typeof PERMISSIONS;

export const PLANE = 'M97 50C95 46.500 88 45 82 45L60 45 38 10 30 10 42 45 18 45.500 10 34 5 34 9 50 5 66 10 66 18 54.500 42 55 30 90 38 90 60 55 82 55C88 55 95 53.500 97 50Z';
export const Plane = ({ className }: { className?: string }) => (
  <svg className={className} viewBox="0 0 100 100" aria-hidden="true"><path d={PLANE} /></svg>
);

/** The two stripes on the fin of the aircraft. */
export const Brand = () => <><svg viewBox="0 0 32 32" aria-hidden="true"><path d="M2.500 27 14 5h6.500L9 27ZM14.500 27 22 12.600h6.500L21 27Z" /></svg>AOG Recovery</>;

/** The dark top of a page: its title, and what is being looked at. */
export const Band = ({ children, className = '' }: { children: ReactNode; className?: string }) => <div className={`band ${className}`}>{children}</div>;
export const Tick = () => <Check className="tick" aria-hidden="true" />;
export const Arrow = () => <ArrowRight aria-hidden="true" />;

/** A button that runs async work and cannot be pressed twice. */
export function Do({ work, children, kind = '', ...rest }: { work: () => Promise<unknown>; kind?: string } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'>) {
  const [busy, start] = useBusy();
  return (
    <button type="button" className={kind} {...rest} disabled={busy || rest.disabled} aria-busy={busy} onClick={() => start(work)}>
      {children}
    </button>
  );
}

export function Field({ label, hint, flag, className = '', children }: { label: string; hint?: ReactNode; flag?: boolean; className?: string; children: ReactNode }) {
  return (
    <label className={`field${flag ? ' flag' : ''} ${className}`}>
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
  sample: ['Read in advance', 'The AI service is not connected. This reading was stored with the report.'],
  template: ['Template', 'The AI service is not connected. This was filled in from a template.'],
};
export const Mode = ({ mode }: { mode: string }) => <span className="mode" title={MODES[mode][1]}>{MODES[mode][0]}</span>;

export const Avatar = ({ name }: { name: string }) => <span className="avatar" aria-hidden="true">{initials(name)}</span>;

/** The same person as a small tag, for use beside text. */
export function RoleBadge({ role }: { role: Role }) {
  const { state } = useHub();
  const mine = rolesOf(state.user.role).includes(role);
  return <span className={`role${mine ? ' me' : ''}`}><Avatar name={mine ? state.user.name : state.team[role]} />{mine ? 'You' : state.team[role]}<small>{roleTitle(role)}</small></span>;
}

/** Shown in place of a control that this role may not use: what it is, and who can. */
export function Locked({ perm }: { perm: Permission }) {
  const { label, roles } = PERMISSIONS[perm];
  return (
    <div className="locked">
      <p><Lock aria-hidden="true" />{label}: {roles.map(roleName).join(' or ')} only</p>
    </div>
  );
}

/** Children for roles that may do this, a padlock for everyone else. */
export function Guard({ perm, children }: { perm: Permission; children: ReactNode }) {
  const { state } = useHub();
  return can(state.user.role, perm) ? <>{children}</> : <Locked perm={perm} />;
}

export function Dialog({ title, onClose, side, wide, children }: { title: string; onClose: () => void; side?: boolean; wide?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    if (!el.open) el.showModal();
  }, []);
  return (
    <dialog ref={ref} className={side ? 'side' : wide ? 'wide-dialog' : ''} aria-label={title} onClose={onClose} onClick={(e) => e.target === ref.current && ref.current.close()}>
      <div className="dialog">
        <header>
          <h2>{title}</h2>
          <button type="button" className="plain close" onClick={() => ref.current!.close()}><X aria-hidden="true" />Close</button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

export const Loading = ({ error, text = 'Loading' }: { error?: Error; text?: string }) =>
  error ? <p className="notice" role="alert">{error.message}</p> : <Band className="wait"><p className="loading" role="status">{text}</p></Band>;
