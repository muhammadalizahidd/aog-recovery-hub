import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { api, useHub, type Role } from './api';
import { can, rolesOf } from '../../shared/permissions.js';
import { clock, date, fromLocal, ms, roleTitle, span, toLocal, when } from './format';
import { Confirm, FormDialog } from './FormDialog';
import { Dialog, Do, Field, Mode, RoleBadge } from './ui';

const LOUD = ['delay', 'problem', 'withdrawn', 'cancelled'];
const KEY = ['approved', 'eta', 'released', 'closed', 'opened', 'reopened'];
const TABS = ['Facts', 'Messages', 'Tasks', 'History'] as const;
type Tab = typeof TABS[number];

/** Everything on record about this aircraft, beside the step, so that nobody leaves the work to look something up. */
export function IncidentFile({ d }: { d: any }) {
  const [tab, setTab] = useState<Tab>('Facts');
  const open = d.actions.filter((a: any) => !a.done_at).length;
  return (
    <div className="file">
      <div className="file-tabs" role="tablist" aria-label="Incident file">
        {TABS.map((t) => <button type="button" role="tab" key={t} aria-selected={t === tab} onClick={() => setTab(t)}>{t}{t === 'Tasks' && open > 0 && <span>{open}</span>}</button>)}
      </div>
      <div className="file-body" role="tabpanel" aria-label={tab}>
        {tab === 'Facts' && <Facts d={d} />}
        {tab === 'Messages' && <Messages d={d} />}
        {tab === 'Tasks' && <Tasks d={d} />}
        {tab === 'History' && <History d={d} />}
      </div>
      <a className="file-pdf" href={`/api/incidents/${d.incident.id}/report.pdf`} target="_blank" rel="noreferrer">PDF report</a>
    </div>
  );
}

function Facts({ d }: { d: any }) {
  const i = d.incident;
  const landed = d.parts.length > 0 && d.parts.every((p: any) => p.arrived_at);
  const rows: [string, any][] = [
    ['Fault', i.fault], ['Grounded', when(i.grounded_at, d.now)], ['Next flight', i.next_flight && `${i.next_flight}${i.next_flight_at ? ` at ${when(i.next_flight_at, d.now)}` : ''}`], ['Passengers', i.passengers],
    ['Contact', i.contact], ['Aircraft type', i.aircraft_type], ['Urgency', i.urgency_reason], [landed ? 'Part arrived' : 'Part due', i.part_eta && when(i.part_eta, d.now)],
    [i.released_at ? 'Released' : 'Back in service', i.released_at ? when(i.released_at, d.now) : i.rts_eta && `About ${when(i.rts_eta, d.now)}`], ['Release reference', i.release_ref], ['Reference', i.ref], ['Opened by', i.owner],
  ];
  return (
    <>
      <dl className="facts">{rows.filter(([, v]) => v != null && v !== '').map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      {d.parts.length > 0 && <ul className="lines">{d.parts.map((p: any) => <li key={p.id}><span><b className="mono">{p.part_number}</b><br />{p.quantity} × {p.description}</span></li>)}</ul>}
      {d.missing.length > 0 && !['closed', 'cancelled'].includes(i.status) && <div className="missing"><h3>Still missing</h3><ul>{d.missing.map((m: any) => <li key={m.label}><b>{m.label}.</b> {m.question}</li>)}</ul></div>}
    </>
  );
}

export function MessageDialog({ m, d, onClose }: { m: any; d: any; onClose: () => void }) {
  return (
    <Dialog title={m.subject} onClose={onClose}>
      <p className="quiet">{m.sender}{m.recipient ? ` to ${m.recipient}` : ''}, {when(m.sent_at, d.now)}</p>
      <div className="mail"><p>{m.body}</p></div>
    </Dialog>
  );
}

function Messages({ d }: { d: any }) {
  const [mail, setMail] = useState<any>();
  return (
    <>
      <ul className="lines">{[...d.messages].reverse().map((m: any) => (
        <li key={m.id}><button type="button" className="link" onClick={() => setMail(m)}><b>{m.sender}{m.recipient ? ` to ${m.recipient}` : ''}</b><br />{m.subject}</button><span className="quiet">{when(m.sent_at, d.now)}</span></li>
      ))}</ul>
      {!d.messages.length && <p className="quiet">No messages yet.</p>}
      {mail && <MessageDialog m={mail} d={d} onClose={() => setMail(undefined)} />}
    </>
  );
}

const STEP_OF: Record<string, string> = { confirm: 'part', quotes: 'quotes', review: 'documents', receive: 'delivery' };

const over = (d: any) => ['closed', 'cancelled'].includes(d.incident.status);
const OWNERS = (['coordinator', 'reviewer', 'manager'] as Role[]).map((r): [string, string] => [r, roleTitle(r)]);

export function Tasks({ d, plain }: { d: any; plain?: boolean }) {
  const { state, run } = useHub();
  const [adding, setAdding] = useState(false);
  const [bad, setBad] = useState(false);
  const [v, setV] = useState({ title: '', owner_role: 'coordinator', due: '60' });
  const [ask, setAsk] = useState<{ kind: 'edit' | 'drop'; row: any }>();
  const mine = rolesOf(state.user.role);
  const may = !over(d) && can(state.user.role, 'manageActions');
  const open = d.actions.filter((a: any) => !a.done_at);
  const done = d.actions.filter((a: any) => a.done_at);
  const add = async () => {
    if (!v.title.trim()) return setBad(true);
    if (await run(() => api('POST', `/incidents/${d.incident.id}/actions`, { title: v.title, owner_role: v.owner_role, due_minutes: Number(v.due) }), 'Task added')) { setAdding(false); setBad(false); setV({ ...v, title: '' }); }
  };
  return (
    <>
      {plain && <h3>Open tasks</h3>}
      {!open.length && <p className="quiet">No open tasks.</p>}
      <ul className="lines">{open.map((a: any) => (
        <li key={a.id}>
          <span><b>{a.title}</b><br />{!a.key && may && !plain && <span className="tiny"><button type="button" className="link small" aria-label={`Edit task: ${a.title}`} onClick={() => setAsk({ kind: 'edit', row: a })}>Edit</button><button type="button" className="link small" aria-label={`Delete task: ${a.title}`} onClick={() => setAsk({ kind: 'drop', row: a })}>Delete</button></span>}<small>{roleTitle(a.owner_role)}, {a.overdue ? <em>overdue since {when(a.due_at, d.now)}</em> : `due ${when(a.due_at, d.now)}`}</small></span>
          {a.key ? <Link to={`/incidents/${d.incident.id}/${STEP_OF[a.key.split(':')[0]] ?? 'report'}`}>Open</Link>
            : may && (mine.includes(a.owner_role) || mine.includes('manager')) && <Do work={() => run(() => api('POST', `/actions/${a.id}/done`), 'Task done')}>Done</Do>}
        </li>
      ))}</ul>
      {!plain && done.length > 0 && <details><summary>{done.length} finished</summary><ul className="lines">{done.map((a: any) => <li key={a.id}><span>{a.title}</span><span className="quiet">{a.done_by}, {when(a.done_at, d.now)}{!a.key && may && <><br /><button type="button" className="link small" aria-label={`Open task again: ${a.title}`} onClick={() => run(() => api('POST', `/actions/${a.id}/reopen`), 'Task opened again')}>Open again</button></>}</span></li>)}</ul></details>}
      {!plain && may && (adding ? (
        <div className="draft">
          <Field label="Task" flag={bad && !v.title.trim()} hint={bad && !v.title.trim() ? 'Say what has to be done.' : undefined}><input autoFocus value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} /></Field>
          <div className="row end">
            <Field label="For"><select value={v.owner_role} onChange={(e) => setV({ ...v, owner_role: e.target.value })}>{OWNERS.map(([r, t]) => <option key={r} value={r}>{t}</option>)}</select></Field>
            <Field label="Due in"><select value={v.due} onChange={(e) => setV({ ...v, due: e.target.value })}><option value="30">30 minutes</option><option value="60">1 hour</option><option value="240">4 hours</option><option value="1440">1 day</option></select></Field>
          </div>
          <div className="row"><Do kind="solid" work={add}>Add task</Do><button type="button" onClick={() => setAdding(false)}>Cancel</button></div>
        </div>
      ) : <button type="button" onClick={() => setAdding(true)}>Add a task</button>)}
      {ask?.kind === 'edit' && (
        <FormDialog title="Edit the task" label="Save" done="Task saved" onClose={() => setAsk(undefined)}
          fields={[{ key: 'title', label: 'Task', wide: true }, { key: 'owner_role', label: 'For', options: OWNERS }, { key: 'due_at', label: 'Due, Central', type: 'datetime-local' }]}
          start={{ title: ask.row.title, owner_role: ask.row.owner_role, due_at: toLocal(ask.row.due_at) }}
          work={(v) => api('PATCH', `/actions/${ask.row.id}`, { ...v, due_at: v.due_at === toLocal(ask.row.due_at) ? ask.row.due_at : fromLocal(v.due_at) })} />
      )}
      {ask?.kind === 'drop' && <Confirm title="Delete this task" text={`"${ask.row.title}" is deleted. The history keeps a line about it.`} label="Delete task" done="Task deleted" onClose={() => setAsk(undefined)} work={() => api('DELETE', `/actions/${ask.row.id}`)} />}
    </>
  );
}

function History({ d }: { d: any }) {
  const { state, run } = useHub();
  const i = d.incident;
  const summary = d.ai.find((a: any) => a.kind === 'summary');
  return (
    <>
      <div className="reading">
        {summary && <><h3>Summary <Mode mode={summary.mode} /></h3><Sources d={d} lines={summary.output.lines} /><p className="quiet">Written at {when(summary.created_at, d.now)}.</p></>}
        {can(state.user.role, 'summarize') && <Do work={() => run(() => api('POST', `/incidents/${i.id}/summary`))}>{summary ? 'Summarize again' : 'Summarize the incident'}</Do>}
      </div>
      <ol className="events">{[...d.events].reverse().map((e: any) => <Entry key={e.id} e={e} start={i.grounded_at} />)}</ol>
    </>
  );
}
const Entry = ({ e, start }: { e: any; start: string }) => (
  <li className={LOUD.includes(e.type) ? 'loud' : KEY.includes(e.type) ? 'key' : ''}>
    <time dateTime={e.at} title={`${date(e.at)}, Central`}>{clock(e.at)}<small>{ms(e.at) < ms(start) ? date(e.at) : `+${span(start, e.at)}`}</small></time>
    <div><b>{e.title}</b>{e.detail && <p>{e.detail}</p>}<small>{e.actor}{e.actor_role ? `, ${roleTitle(e.actor_role)}` : e.actor_kind === 'system' ? ', automatic' : ''}</small></div>
  </li>
);

/** Sentences with a button for each record that they rest on. */
export function Sources({ d, lines }: { d: any; lines: any[] }) {
  const [mail, setMail] = useState<any>();
  const [event, setEvent] = useState<any>();
  const find = (ref: string) => (ref[0] === 'm' ? d.messages : d.events).find((x: any) => x.id === Number(ref.slice(1)));
  return (
    <div className="cited">
      {lines.map((l, n) => (
        <p key={n}>{l.text}{' '}
          {l.refs.map((r: string) => {
            const x = find(r);
            return x && <button type="button" key={r} className="source" onClick={() => (r[0] === 'm' ? setMail(x) : setEvent(x))}>{r[0] === 'm' ? `${x.sender}, ${clock(x.sent_at)}` : `History, ${clock(x.at)}`}</button>;
          })}
          {!l.refs.length && <em>{l.edited_by ? `Written by ${l.edited_by}` : 'No source'}</em>}
        </p>
      ))}
      {mail && <MessageDialog m={mail} d={d} onClose={() => setMail(undefined)} />}
      {event && <Dialog title="From the history" onClose={() => setEvent(undefined)}><ol className="events"><Entry e={event} start={d.incident.grounded_at} /></ol></Dialog>}
    </div>
  );
}

/** The current time, for elapsed times that grow while the page is open. */
export function useNow() {
  const [now, setNow] = useState(() => new Date().toISOString());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date().toISOString()), 20_000);
    return () => clearInterval(t);
  }, []);
  return now;
}
