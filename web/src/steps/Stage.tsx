import { ArrowLeft, ArrowRight } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { api, useBusy, useData, useHub, type Role } from '../api';
import { FLOW, STEP_KEYS } from '../../../shared/flow.js';
import { can, rolesOf } from '../../../shared/permissions.js';
import { clock, roleName } from '../format';
import type { About } from '../about';
import { InfoMark } from '../InfoMark';
import { Dialog, Do, type Permission } from '../ui';

export type Problem = { field?: string; text: string };
export type Main = {
  label: string;
  perm: Permission;
  /** What is missing. The button always answers, so nobody has to guess why it does nothing. */
  check?: () => (Problem | false | null | undefined | '')[];
  /** What else will change. Shown before saving. */
  impact?: string[];
  /** The change cancels an order, which the duty manager must confirm. */
  cancels?: boolean;
  work: () => Promise<unknown>;
  /** Stay on this step afterwards, for example to read the replies. */
  stay?: boolean;
  done?: string;
};
type Props = {
  step: string; d?: any; title?: string; lead?: ReactNode; main?: Main | null; more?: ReactNode; dirty?: boolean; children?: ReactNode;
};

/** One step: its form, what is wrong with it, and the bar with Back and the main button. */
export function Stage({ step, d, title, lead, main, more, dirty, children }: Props) {
  const { state, run } = useHub();
  const navigate = useNavigate();
  const { state: from } = useLocation();
  const box = useRef<HTMLElement>(null);
  const head = useRef<HTMLHeadingElement>(null);
  const [problems, setProblems] = useState<Problem[]>([]);
  // The list is kept as it was when the question was asked, because saving clears the form behind it.
  const [asking, setAsking] = useState<Pick<Main, 'impact' | 'cancels'>>();
  const [target, setTarget] = useState<{ key: string; version: number }>();
  const [busy, start] = useBusy();
  const n = STEP_KEYS.indexOf(step);
  const info = FLOW[n];
  const mine = d?.steps[n];
  const over = ['closed', 'cancelled'].includes(d?.incident.status);
  const at = d?.steps.findIndex((s: any) => s.current) ?? 0;
  const allowed = main && can(state.user.role, main.perm);
  const to = (key: string) => navigate(`/incidents/${d.incident.id}/${key}`, { state: { moved: true } });

  // After a move, the new step starts at its top, and its heading takes the focus for keyboard and screen reader users.
  const top = () => {
    head.current?.focus({ preventScroll: true });
    const bar = document.querySelector('.stepbar')!;
    const y = box.current!.getBoundingClientRect().top + scrollY - bar.getBoundingClientRect().height - parseFloat(getComputedStyle(bar).top) - 14;
    if (scrollY > y) window.scrollTo(0, y);
  };
  useEffect(() => { if (from?.moved) top(); }, [step, from]);
  // The next step opens once this page holds the saved record, so it never shows old data first.
  useEffect(() => {
    if (!target || !d || d.incident.version < target.version) return;
    setTarget(undefined);
    to(target.key);
  }, [target, d]);

  const go = async () => {
    const done = await run<any>(async () => (await main!.work()) ?? {}, main!.done);
    if (!done) return;
    setAsking(undefined);
    if (main!.stay) return top();
    const id = done.id ?? d.incident.id;
    const fresh = await api('GET', `/incidents/${id}`);
    const next = fresh.steps.find((s: any) => s.current)?.key;
    if (next && !d) navigate(`/incidents/${id}/${next}`, { state: { moved: true } });
    else if (next && next !== step) setTarget({ key: next, version: fresh.incident.version });
  };
  const press = () => {
    const found = (main!.check?.() ?? []).filter(Boolean) as Problem[];
    setProblems(found);
    if (found.length) {
      const first = found.find((p) => p.field);
      if (first) box.current!.querySelector<HTMLElement>(`[name="${first.field}"]`)?.focus();
      return;
    }
    if (main!.impact?.length) setAsking({ impact: main!.impact, cancels: main!.cancels });
    else start(go);
  };
  // Enter in a text field presses the main button, as in any form.
  const enter = (e: React.KeyboardEvent) => {
    const el = e.target as HTMLElement;
    if (e.key !== 'Enter' || el.tagName !== 'INPUT' || ['checkbox', 'radio', 'range', 'search', 'file'].includes((el as HTMLInputElement).type) || el.closest('dialog') || !allowed || busy) return;
    e.preventDefault();
    press();
  };

  const last = d?.events.at(-1);
  let side = '';
  if (dirty) side = 'Not saved yet. Your input is kept in this tab';
  else if (last) side = `Saved ${clock(last.at)}`;
  return (
    <section className="stage" ref={box} onKeyDown={enter} aria-labelledby="stage-title">
      <div className="stage-body">
        <header>
          <div className="titled"><h2 id="stage-title" ref={head} tabIndex={-1}>{title ?? info.task}</h2><InfoMark of={step as About} name="this step" /></div>
          <p className="quiet">{lead ?? info.why}</p>
        </header>
        {mine?.reason && <p className="again"><b>Needs attention.</b> {mine.reason}</p>}
        {problems.length > 0 && (
          <div className="notice" role="alert"><b>{problems.length === 1 ? 'One thing is missing' : `${problems.length} things are missing`}</b><ul>{problems.map((p) => <li key={p.text}>{p.text}</li>)}</ul></div>
        )}
        {children}
      </div>
      <footer className="acts">
        {n > 0 && d ? <button type="button" className="plain" onClick={() => to(STEP_KEYS[n - 1])}><ArrowLeft aria-hidden="true" />Back</button> : <Link className="button plain" to="/"><ArrowLeft aria-hidden="true" />All aircraft</Link>}
        <p className="saved">{side}</p>
        {more}
        {over ? (n < FLOW.length - 1 && <button type="button" className="solid" onClick={() => to(STEP_KEYS[n + 1])}>Next<ArrowRight aria-hidden="true" /></button>)
          : allowed ? <button type="button" className="solid" disabled={busy || Boolean(target)} aria-busy={busy || Boolean(target)} onClick={press}>{main.label}<ArrowRight aria-hidden="true" /></button>
            : d && mine.state === 'done' && n < at ? <button type="button" className="solid" onClick={() => to(STEP_KEYS[n + 1])}>Next<ArrowRight aria-hidden="true" /></button>
              : d && n !== at ? <button type="button" className="solid" onClick={() => to(STEP_KEYS[at])}>Go to {FLOW[at].title}<ArrowRight aria-hidden="true" /></button>
                : d && <Waiting d={d} />}
      </footer>
      {asking && main && (
        <Dialog title="This also changes other steps" onClose={() => setAsking(undefined)}>
          <ul className="impact">{asking.impact!.map((l) => <li key={l}>{l}</li>)}</ul>
          {asking.cancels && !can(state.user.role, 'withdrawOrder')
            ? <p>A supplier already has this order. Only the duty manager can cancel it. Ask {state.team.manager}.</p>
            : <div className="row"><Do kind={asking.cancels ? 'danger' : 'solid'} work={go}>{asking.cancels ? 'Cancel the order and save' : 'Save the change'}</Do><button type="button" onClick={(e) => e.currentTarget.closest('dialog')!.close()}>Do not save</button></div>}
        </Dialog>
      )}
    </section>
  );
}

/** The step belongs to somebody else. Say who, and offer the user their own next task. */
function Waiting({ d }: { d: any }) {
  const { state } = useHub();
  const { data } = useData<any[]>('/incidents');
  const navigate = useNavigate();
  const mine = data?.find((i) => i.id !== d.incident.id && rolesOf(state.user.role).includes(i.next.role));
  const role = d.next.role as Role;
  return (
    <>
      <p className="waiting"><b>Next: {state.team[role]}</b><span>{roleName(role)}</span></p>
      {mine && <button type="button" className="solid" onClick={() => navigate(`/incidents/${mine.id}/${mine.next.step}`)}>My next task: {mine.registration}<ArrowRight aria-hidden="true" /></button>}
    </>
  );
}

/** The part to work on, when an incident needs more than one: the first that is not finished here. */
export function usePart(d: any, open: (p: any) => boolean) {
  const [picked, setPicked] = useState<number>();
  const part = d.parts.find((p: any) => p.id === picked) ?? d.parts.find(open) ?? d.parts[0];
  const tabs = d.parts.length > 1 && (
    <div className="part-tabs" role="group" aria-label="Part">
      {d.parts.map((p: any) => <button type="button" key={p.id} aria-pressed={p.id === part.id} onClick={() => setPicked(p.id)}><b>{p.part_number}</b>{open(p) ? 'To do' : 'Done'}</button>)}
    </div>
  );
  return { part, tabs, release: () => setPicked(undefined), stayOn: setPicked };
}

/** Adds the version that the user was looking at, so that nobody overwrites newer changes by accident. */
export const at = (path: string, d: any) => `${path}?v=${d.incident.version}`;
