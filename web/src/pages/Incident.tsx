import { useState } from 'react';
import { Link, NavLink, Route, Routes, useLocation, useNavigate, useParams } from 'react-router';
import { api, useData, useHub } from '../api';
import { ms, roleName, span, when } from '../format';
import { GroundLine, type Mark } from '../GroundLine';
import { FLOW, stepIndex } from '../../../shared/flow.js';
import { ChangeRole, Autofill, Do, Field, Loading, RoleBadge, Urgency } from '../ui';
import { PART, fillEmpty, releaseRef } from '../samples';
import { useHandover } from '../handover';
import { History, Messages, Overview } from './Overview';
import { Suppliers } from './Suppliers';

export function Incident() {
  const { id } = useParams();
  const { data: d, error } = useData(`/incidents/${id}`);
  const { state } = useHub();
  useHandover(d);
  if (!d) return <Loading error={error} />;
  const i = d.incident;
  const over = ['closed', 'cancelled'].includes(i.status);
  const end = i.released_at ?? i.closed_at;
  const at = end ?? d.now;
  const ahead = !end && i.rts_eta && ms(i.rts_eta) > ms(d.now) ? i.rts_eta : null;
  const from = ms(i.grounded_at);
  const to = Math.max(ms(ahead ?? at), from + 3_600_000 * 2);
  const all: (Mark | false | null)[] = [
    { at: i.grounded_at, label: 'Grounded' },
    i.approved_at && i.part_eta && { at: i.approved_at, label: 'Supplier approved' },
    i.part_eta && { at: i.received_at ?? i.part_eta, label: i.received_at ? 'Part received' : 'Part due' },
    ahead ? { at: ahead, label: 'Back in service, estimated' } : i.released_at && { at: i.released_at, label: 'Released' },
  ];
  const marks = all.filter((m): m is Mark => Boolean(m)).map((m) => ({ ...m, time: when(m.at, i.grounded_at) }));

  return (
    <div className="incident">
      <div className="crumbs">
        <Link className="back" to="/">All aircraft</Link>
        <a className="back phone" href={`/api/incidents/${id}/report.pdf`} target="_blank" rel="noreferrer">PDF report</a>
      </div>
      <div className="title">
        <div>
          <h1 className="reg">{i.registration}</h1>
          <p className="lead">{i.station}. {i.fault}.</p>
          <p className="quiet"><Urgency level={i.urgency} /> {i.ref}. {i.next_flight ? `${i.next_flight}${i.next_flight_at ? ` at ${when(i.next_flight_at, d.now)}` : ''}` : 'No flight recorded'}{i.passengers != null ? `, ${i.passengers} passengers` : ''}</p>
        </div>
        <p className="elapsed"><b>{span(i.grounded_at, at)}</b><span>{end ? 'on the ground in total' : 'on the ground'}</span></p>
      </div>
      <GroundLine from={from} to={to} start={i.grounded_at} now={at} end={ahead} done={Boolean(end)} marks={marks}
        label={marks.map((m) => `${m.label} ${m.time}`).join(', ')} />
      <Next key={`${d.next.key}-${d.next.role}-${state.user.role}`} d={d} />
      <nav className="tabs" aria-label="Incident">
        <NavLink to={`/incidents/${id}`} end>Steps<span className="wide-only">&nbsp;and updates</span></NavLink>
        <NavLink to={`/incidents/${id}/suppliers`}>Suppliers</NavLink>
        <NavLink to={`/incidents/${id}/messages`}>Messages</NavLink>
        <NavLink to={`/incidents/${id}/history`}>History</NavLink>
        <a className="wide-only" href={`/api/incidents/${id}/report.pdf`} target="_blank" rel="noreferrer">PDF report</a>
      </nav>
      <Routes>
        <Route index element={<Overview d={d} over={over} />} />
        <Route path="suppliers" element={<Suppliers d={d} />} />
        <Route path="messages" element={<Messages d={d} />} />
        <Route path="history" element={<History d={d} />} />
      </Routes>
    </div>
  );
}

/** What must happen next, whose job it is, and the control to do it. */
function Next({ d }: { d: any }) {
  const { state } = useHub();
  const n = d.next;
  const at = stepIndex(n, d.incident);
  const step = d.incident.status === 'cancelled' ? undefined : FLOW[at];
  const mine = n.role === state.user.role;
  return (
    <section className={`next ${mine ? 'mine' : 'theirs'}`} aria-label="Next step">
      <div>
        <p className="turn-line">
          {step && <span>Step {at + 1} of {FLOW.length}</span>}
          {mine ? <strong>Your turn</strong> : n.role ? <strong>Waiting for the {roleName(n.role)}</strong> : step && <strong>Nobody needs to act</strong>}
        </p>
        <h2>{n.text}</h2>
        {step && <p>{step.why}</p>}
      </div>
      {mine && <NextControl key={`${n.key}-${n.part_id ?? ''}`} d={d} />}
      {!mine && n.role && state.demo && (
        <div className="stack"><RoleBadge role={n.role} /><ChangeRole to={n.role} step={n.text} /></div>
      )}
      {n.key === 'wait' && state.demo && (
        <button type="button" className="solid" onClick={() => document.getElementById('run-clock')?.click()}>Run the clock</button>
      )}
    </section>
  );
}

function NextControl({ d }: { d: any }) {
  const { run } = useHub();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const n = d.next;
  const id = d.incident.id;
  const part = d.parts.find((p: any) => p.id === n.part_id);
  const [level, setLevel] = useState<string>(d.suggested.level);
  const [text, setText] = useState(n.key === 'confirm_part' ? part.part_number : '');
  const post = (path: string, body: unknown, done: string) => () => run(() => api('POST', path, body), done);
  const go = (to: string, label: string) => <button type="button" className="solid" data-auto={n.key === 'send_requests' ? 'choose-suppliers' : undefined} onClick={() => navigate(to)}>{label}</button>;

  switch (n.key) {
    case 'triage':
      return (
        <div className="row end">
          <fieldset className="segments"><legend>Suggested: {d.suggested.level}. {d.suggested.rule}.</legend>
            {['critical', 'high', 'standard'].map((l) => (
              <label key={l}><input type="radio" name="urgency" checked={level === l} onChange={() => setLevel(l)} /><span>{l[0].toUpperCase() + l.slice(1)}</span></label>
            ))}
          </fieldset>
          <Do data-auto="set-urgency" kind="solid" work={post(`/incidents/${id}/triage`, { urgency: level }, 'Urgency set')}>Set urgency</Do>
        </div>
      );
    case 'add_part': return <AddPart id={id} />;
    case 'confirm_part':
      return (
        <div className="row end">
          <Field label="Part number"><input className="mono" value={text} onChange={(e) => setText(e.target.value)} /></Field>
          <Do data-auto="confirm-part" kind="solid" work={post(`/parts/${n.part_id}/confirm`, { part_number: text }, 'Part number confirmed')}>Confirm</Do>
        </div>
      );
    case 'send_requests': return go(`/parts?part=${n.part_id}`, 'Choose suppliers');
    case 'read_quote': case 'review_docs': case 'approve': case 'blocked': return pathname.endsWith('/suppliers') ? <p>Do this below, on this page.</p> : go(`/incidents/${id}/suppliers`, 'Open the suppliers page');
    case 'approve_update':
      return <button type="button" className="solid" onClick={() => { navigate(`/incidents/${id}`); setTimeout(() => document.getElementById('update')?.scrollIntoView({ block: 'center' }), 50); }}>Read the draft</button>;
    case 'receive': return <Do data-auto="receive" kind="solid" work={post(`/parts/${n.part_id}/receive`, {}, 'Part received')}>It matches the order</Do>;
    case 'release':
      return (
        <div className="row end">
          <Field label="Release reference, from your maintenance records"><input data-auto="release-ref" className="mono" value={text} placeholder="SYN-REL-…" onChange={(e) => setText(e.target.value)} /></Field>
          <Autofill auto="fill-release" disabled={Boolean(text)} fill={() => setText(releaseRef(id))} />
          <Do data-auto="release" kind="solid" disabled={!text.trim()} work={post(`/incidents/${id}/release`, { reference: text }, 'Release recorded')}>Record release</Do>
        </div>
      );
    case 'draft_final': return <Do data-auto="draft-final" kind="solid" work={post(`/incidents/${id}/updates`, {}, 'Draft ready')}>Draft the update</Do>;
    case 'close': return <Do data-auto="close" kind="solid" work={post(`/incidents/${id}/close`, {}, 'Incident closed')}>Close incident</Do>;
    default: return null;
  }
}

export function AddPart({ id, onDone }: { id: number; onDone?: () => void }) {
  const { run } = useHub();
  const [v, setV] = useState({ part_number: '', description: '', quantity: '1' });
  const set = (k: keyof typeof v) => ({ value: v[k], onChange: (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value }) });
  return (
    <div className="row end">
      <Field label="Part number"><input className="mono" placeholder="SYN-…" {...set('part_number')} /></Field>
      <Field label="Description"><input {...set('description')} /></Field>
      <Field label="Quantity"><input type="number" min="1" className="short" {...set('quantity')} /></Field>
      <Autofill auto="fill-part" disabled={Object.values(v).every(Boolean)} fill={() => setV(fillEmpty(v, PART))} />
      <Do data-auto="add-part" kind="solid" disabled={!v.part_number || !v.description} work={async () => {
        if (await run(() => api('POST', `/incidents/${id}/parts`, { ...v, quantity: Number(v.quantity) }), 'Part added')) onDone?.();
      }}>Add part</Do>
    </div>
  );
}
