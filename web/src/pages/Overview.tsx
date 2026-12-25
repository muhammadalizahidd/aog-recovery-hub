import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { api, useHub, type Role } from '../api';
import { ROLES } from '../../../shared/rules.js';
import { clock, date, fromLocal, ms, span, toLocal, when } from '../format';
import { ACTION, REASONS, REPORTS, departure, fillEmpty } from '../samples';
import { Autofill, Dialog, Do, Field, Locked, Mode, RoleBadge } from '../ui';
import { can } from '../../../shared/permissions.js';
import { Steps } from '../Steps';
import { AddPart } from './Incident';

const LOUD = ['overdue', 'delay'];
const KEY = ['approved', 'eta', 'released', 'closed', 'opened'];

/** Opens whatever a source label points to: a message, or an entry in the history. */
function useSources(d: any) {
  const [mail, setMail] = useState<any>();
  const navigate = useNavigate();
  const follow = (ref: string) => {
    const id = Number(ref.slice(1));
    if (ref[0] === 'm') setMail(d.messages.find((m: any) => m.id === id));
    else navigate(`/incidents/${d.incident.id}/history#e${id}`);
  };
  const dialog = mail && (
    <Dialog title={mail.subject} onClose={() => setMail(undefined)}>
      <p className="quiet">{mail.sender}{mail.recipient ? ` to ${mail.recipient}` : ''}, {when(mail.sent_at, d.now)}</p>
      <div className="mail"><p>{mail.body}</p></div>
    </Dialog>
  );
  return { d, follow, setMail, dialog };
}

export function Overview({ d, over }: { d: any; over: boolean }) {
  const { state, run } = useHub();
  const { dialog, setMail, ...sources } = useSources(d);
  const i = d.incident;
  const draft = d.updates.find((u: any) => u.status === 'draft');
  const sent = d.updates.filter((u: any) => u.status === 'sent').reverse();
  return (
    <div className="split">
      <section>
        <h2>Who does what</h2>
        <Steps d={d} />
      </section>
      <aside>
        <section id="update">
          <h2>Customer update {draft && <Mode mode={draft.ai_mode} />}</h2>
          {draft ? <Draft key={draft.id} u={draft} {...sources} /> : <p className="quiet">{sent.length ? 'Nothing is waiting for approval.' : 'Nothing sent yet. A draft appears when a supplier is approved.'}</p>}
          {!draft && !over && can(state.user.role, 'draftUpdate') && <Do work={() => run(() => api('POST', `/incidents/${i.id}/updates`), 'Draft ready')}>Draft an update now</Do>}
          {sent.length > 0 && (
            <ul className="lines">{sent.map((u: any) => (
              <li key={u.id}><details><summary>{u.subject}</summary>{u.lines.map((l: any, n: number) => <p key={n}>{l.text}</p>)}<small className="quiet">Approved by {u.approved_by} at {when(u.approved_at, d.now)}</small></details></li>
            ))}</ul>
          )}
        </section>
        {d.missing.length > 0 && (
          <section><h2>Missing information</h2>
            <ul className="lines">{d.missing.map((m: any) => <li key={m.label}><span><b>{m.label}</b><br />{m.question}</span></li>)}</ul>
          </section>
        )}
        <Actions d={d} over={over} />
        {!over && (i.status === 'received' || i.released_at) && (
          <section><h2>Needed before closing</h2>
            <ul className="ticks">{d.checks.map((c: any) => <li key={c.label} className={c.ok ? 'ok' : ''}><span className="sr">{c.ok ? 'Done: ' : 'Not done: '}</span>{c.label}</li>)}</ul>
          </section>
        )}
        {d.etas.length > 0 && (
          <section><h2>When the part arrives</h2>
            <ul className="lines">{[...d.etas].reverse().map((e: any, n: number) => (
              <li key={e.id} className={n ? 'old' : ''}><span><b>{n ? <s>{when(e.part_eta, d.now)}</s> : when(e.part_eta, d.now)}</b><br />{e.reason}</span><span className="quiet">Flying by {when(e.rts_eta, d.now)}</span></li>
            ))}</ul>
          </section>
        )}
        <Details d={d} over={over} />
      </aside>
      {dialog}
    </div>
  );
}

export function Messages({ d }: { d: any }) {
  const { dialog, setMail } = useSources(d);
  return (
    <div className="narrow">
      <p className="lead">Every note, email and notice for this aircraft, newest first. Sending is simulated.</p>
      <ul className="lines">{[...d.messages].reverse().map((m: any) => (
        <li key={m.id}><button type="button" className="link" onClick={() => setMail(m)}><b>{m.sender}{m.recipient ? ` to ${m.recipient}` : ''}</b><br />{m.subject}</button><span className="quiet">{when(m.sent_at, d.now)}</span></li>
      ))}</ul>
      {dialog}
    </div>
  );
}

export function History({ d }: { d: any }) {
  const { state, run } = useHub();
  const { dialog, setMail, ...sources } = useSources(d);
  const { hash } = useLocation();
  const i = d.incident;
  const summary = d.ai.find((a: any) => a.kind === 'summary');
  useEffect(() => {
    if (!hash) return;
    const t = setTimeout(() => {
      const el = document.getElementById(hash.slice(1));
      el?.scrollIntoView({ block: 'center' });
      el?.focus({ preventScroll: true });
    }, 60);
    return () => clearTimeout(t);
  }, [hash]);
  return (
    <div className="narrow">
      <div className="reading">
        <h2>Summary {summary && <Mode mode={summary.mode} />}</h2>
        {summary ? <Cited lines={summary.output.lines} {...sources} /> : <p className="quiet">Ask AI to sum up the messages and events. Each sentence links to its source.</p>}
        {summary && ms(summary.created_at) < ms(d.now) && <p className="quiet">Written at {when(summary.created_at, d.now)}.</p>}
        {can(state.user.role, 'summarize') && <Do work={() => run(() => api('POST', `/incidents/${i.id}/summary`))}>{summary ? 'Summarize again' : 'Summarize'}</Do>}
      </div>
      <h2>Everything that happened</h2>
      <ol className="events">
        {[...d.events].reverse().map((e: any) => (
          <li key={e.id} id={`e${e.id}`} tabIndex={-1} className={LOUD.includes(e.type) ? 'loud' : KEY.includes(e.type) ? 'key' : ''}>
            <time dateTime={e.at} title={`${date(e.at)}, Central`}>{clock(e.at)}<small>+{span(i.grounded_at, e.at)}</small></time>
            <div><b>{e.title}</b>{e.detail && <p>{e.detail}</p>}<small>{e.actor}{e.actor_kind === 'simulator' ? ', simulated' : e.actor_kind === 'system' ? ', automatic' : ''}</small></div>
          </li>
        ))}
      </ol>
      {dialog}
    </div>
  );
}

type Src = { d: any; follow: (ref: string) => void };
function Cited({ lines, d, follow }: { lines: any[] } & Src) {
  const name = (ref: string) => {
    const id = Number(ref.slice(1));
    if (ref[0] === 'm') {
      const m = d.messages.find((x: any) => x.id === id);
      return m && `${m.sender}, ${clock(m.sent_at)}`;
    }
    const e = d.events.find((x: any) => x.id === id);
    return e && `History, ${clock(e.at)}`;
  };
  return (
    <div className="cited">
      {lines.map((l, n) => (
        <p key={n}>{l.text}{' '}
          {l.refs.map((r: string) => name(r) && <button type="button" key={r} className="source" onClick={() => follow(r)}>{name(r)}</button>)}
          {!l.refs.length && <em>{l.edited_by ? `Written by ${l.edited_by}` : 'No source'}</em>}
        </p>
      ))}
    </div>
  );
}

function Draft({ u, ...src }: { u: any } & Src) {
  const { state, run } = useHub();
  const [edit, setEdit] = useState<{ subject: string; body: string }>();
  const role = state.user.role;
  if (edit) {
    const lines = edit.body.split(/\n+/).map((l) => l.trim()).filter(Boolean);
    return (
      <div className="draft">
        <Field label="Subject"><input value={edit.subject} onChange={(e) => setEdit({ ...edit, subject: e.target.value })} /></Field>
        <Field label="Message, one statement per line"><textarea rows={9} value={edit.body} onChange={(e) => setEdit({ ...edit, body: e.target.value })} /></Field>
        <div className="row">
          <Do kind="solid" disabled={!lines.length || !edit.subject.trim()} work={async () => { if (await run(() => api('PATCH', `/updates/${u.id}`, { subject: edit.subject, lines }), 'Draft saved')) setEdit(undefined); }}>Save</Do>
          <button type="button" onClick={() => setEdit(undefined)}>Discard changes</button>
        </div>
      </div>
    );
  }
  return (
    <div className="draft">
      <h3>{u.subject}</h3>
      <Cited lines={u.lines} {...src} />
      <div className="row">
        {can(role, 'approveUpdate') && <Do data-auto="send-update" kind="solid" work={() => run(() => api('POST', `/updates/${u.id}/approve`), 'Update sent (simulated)')}>Approve and send</Do>}
        {can(role, 'draftUpdate') && <button type="button" onClick={() => setEdit({ subject: u.subject, body: u.lines.map((l: any) => l.text).join('\n\n') })}>Edit</button>}
      </div>
      {!can(role, 'approveUpdate') && <Locked perm="approveUpdate" />}
    </div>
  );
}

function Actions({ d, over }: { d: any; over: boolean }) {
  const { state, run } = useHub();
  const [adding, setAdding] = useState(false);
  const [v, setV] = useState({ title: '', owner_role: 'coordinator', due: '60' });
  const role = state.user.role;
  const auto = (a: any) => /^(triage|confirm:|review:|receive:)/.test(a.key ?? '');
  const open = d.actions.filter((a: any) => !a.done_at);
  const done = d.actions.filter((a: any) => a.done_at);
  return (
    <section>
      <h2>Open actions</h2>
      {!open.length && <p className="quiet">None.</p>}
      <ul className="lines">{open.map((a: any) => (
        <li key={a.id}>
          <span><b>{a.title}</b><br /><RoleBadge role={a.owner_role} /> {a.escalated_at ? <em className="late">overdue, escalated</em> : `due ${when(a.due_at, d.now)}`}</span>
          {!auto(a) && (role === a.owner_role || role === 'manager') && <Do data-auto={`done-${a.id}`} work={() => run(() => api('POST', `/actions/${a.id}/done`))}>Done</Do>}
        </li>
      ))}</ul>
      {done.length > 0 && <details><summary>{done.length} finished</summary><ul className="lines">{done.map((a: any) => <li key={a.id}><span>{a.title}</span><span className="quiet">{a.done_by}, {when(a.done_at, d.now)}</span></li>)}</ul></details>}
      {!over && can(role, 'manageActions') && (adding ? (
        <div className="draft">
          <Field label="Action"><input value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} /></Field>
          <div className="row end">
            <Field label="Owner"><select value={v.owner_role} onChange={(e) => setV({ ...v, owner_role: e.target.value })}>{(['coordinator', 'reviewer', 'manager'] as Role[]).map((r) => <option key={r} value={r}>{(ROLES as Record<string, string>)[r]}</option>)}</select></Field>
            <Field label="Due in"><select value={v.due} onChange={(e) => setV({ ...v, due: e.target.value })}><option value="30">30 minutes</option><option value="60">1 hour</option><option value="240">4 hours</option><option value="1440">1 day</option></select></Field>
          </div>
          <div className="row">
            <Do kind="solid" disabled={!v.title.trim()} work={async () => { if (await run(() => api('POST', `/incidents/${d.incident.id}/actions`, { title: v.title, owner_role: v.owner_role, due_minutes: Number(v.due) }))) { setAdding(false); setV({ ...v, title: '' }); } }}>Add action</Do>
            <Autofill auto="fill-action" disabled={Boolean(v.title)} fill={() => setV({ ...v, title: ACTION })} />
            <button type="button" onClick={() => setAdding(false)}>Cancel</button>
          </div>
        </div>
      ) : <button type="button" onClick={() => setAdding(true)}>Add an action</button>)}
    </section>
  );
}

function Details({ d, over }: { d: any; over: boolean }) {
  const { state, run } = useHub();
  const i = d.incident;
  const [open, setOpen] = useState<'edit' | 'part' | 'cancel' | null>(null);
  const [reason, setReason] = useState('');
  const start = { fault: i.fault, next_flight: i.next_flight ?? '', next_at: i.next_flight_at ? toLocal(i.next_flight_at) : '', passengers: i.passengers ?? '', contact: i.contact ?? '' };
  const [v, setV] = useState(start);
  const set = (k: keyof typeof v) => ({ value: v[k], onChange: (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value }) });
  const role = state.user.role;
  return (
    <section>
      <h2>Details</h2>
      <dl className="facts">
        <dt>Operator</dt><dd>{i.operator}</dd>
        <dt>Aircraft type</dt><dd>{i.aircraft_type ?? 'Not recorded'}</dd>
        <dt>Contact</dt><dd>{i.contact ?? 'Not recorded'}</dd>
        <dt>Owner</dt><dd>{i.owner}</dd>
        <dt>Urgency set because</dt><dd>{i.urgency_reason ?? 'Not set'}</dd>
        {i.release_ref && <><dt>Release reference</dt><dd>{i.release_ref}</dd></>}
        {i.cancel_reason && <><dt>Cancelled because</dt><dd>{i.cancel_reason}</dd></>}
      </dl>
      {!over && (
        <div className="row">
          {can(role, 'editIncident') && <button type="button" onClick={() => { setV(start); setOpen('edit'); }}>Edit details</button>}
          {can(role, 'addPart') && !i.released_at && <button type="button" onClick={() => setOpen('part')}>Add a part</button>}
          {can(role, 'cancelIncident') && <button type="button" onClick={() => setOpen('cancel')}>Cancel incident</button>}
        </div>
      )}
      {open === 'edit' && (
        <Dialog title="Edit details" onClose={() => setOpen(null)}>
          <Field label="Fault"><input {...set('fault')} /></Field>
          <Field label="Next affected flight"><input {...set('next_flight')} /></Field>
          <Field label="Departs, Central"><input type="datetime-local" {...set('next_at')} /></Field>
          <Field label="Passengers affected"><input type="number" min="0" max="1000" {...set('passengers')} /></Field>
          <Field label="Station contact"><input {...set('contact')} /></Field>
          <div className="row">
          <Do kind="solid" work={async () => {
            if (await run(() => api('PATCH', `/incidents/${i.id}`, { fault: v.fault, next_flight: v.next_flight, next_flight_at: v.next_at ? fromLocal(v.next_at) : null, passengers: v.passengers === '' ? null : Number(v.passengers), contact: v.contact }), 'Details saved')) setOpen(null);
          }}>Save details</Do>
          <Autofill auto="fill-details" disabled={Object.values(v).every((x) => x !== '')} fill={() => {
            const pick = REPORTS.find((r) => r.registration === i.registration) ?? REPORTS[1];
            setV(fillEmpty(v, { fault: pick.fault, next_flight: pick.next_flight, passengers: pick.passengers, contact: `${i.station} line desk, 555-0118`, next_at: departure(pick, state.now) }));
          }} />
          </div>
        </Dialog>
      )}
      {open === 'part' && <Dialog title="Add a part" onClose={() => setOpen(null)}><AddPart id={i.id} onDone={() => setOpen(null)} /></Dialog>}
      {open === 'cancel' && (
        <Dialog title="Cancel this incident" onClose={() => setOpen(null)}>
          <p>The incident moves to the history. Scheduled deliveries and open actions stop.</p>
          <Field label="Reason"><input value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          <div className="row">
          <Do kind="danger" disabled={!reason.trim()} work={async () => { if (await run(() => api('POST', `/incidents/${i.id}/cancel`, { reason }), 'Incident cancelled')) setOpen(null); }}>Cancel incident</Do>
          <Autofill auto="fill-cancel" disabled={Boolean(reason)} fill={() => setReason(REASONS.cancel)} />
          </div>
        </Dialog>
      )}
    </section>
  );
}
