import { Check } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { api, useHub } from '../api';
import { DOCS } from '../../../shared/rules.js';
import { can } from '../../../shared/permissions.js';
import { isOrdered } from '../../../shared/flow.js';
import { fromLocal, ms, toLocal, when } from '../format';
import { useForm } from '../form';
import { Dialog, Do, Field } from '../ui';
import { Stage, at, usePart } from './Stage';

const LEGS = [['ordered', 'Ordered'], ['dispatched', 'Dispatched'], ['arrived', 'At the aircraft'], ['received', 'Checked']];

/** Step 7: from the supplier's shelf to the aircraft, and the check against the order. */
export function DeliveryStep({ d }: { d: any }) {
  const { state, run } = useHub();
  const role = state.user.role;
  const i = d.incident;
  const { part, tabs, release } = usePart(d, (p) => p.status !== 'received');
  const [open, setOpen] = useState<'eta' | 'problem' | 'details'>();
  const f = useForm(`${i.id}:delivery:${part.id}`, { carrier: part.carrier ?? '', tracking: part.tracking ?? '', eta: part.eta ? toLocal(part.eta) : '' });
  const [ticks, setTicks] = useState<string[]>([]);
  const at_ = LEGS.findIndex(([k]) => k === part.status);
  const over = ['closed', 'cancelled'].includes(i.status);
  const supplier = d.requests.find((r: any) => r.part_id === part.id && r.quote?.status === 'approved');
  const late = part.eta && ['ordered', 'dispatched'].includes(part.status) && ms(part.eta) < Date.now();
  const blocked = Boolean(i.needs.documents || i.needs.decision);
  const eta = f.v.eta && f.v.eta !== toLocal(part.eta) ? fromLocal(f.v.eta) : null;
  const checks = [
    ['number', `The part number is ${part.part_number}`], ['quantity', `The quantity is ${part.quantity}`], ['condition', `The condition matches the quote: ${supplier?.quote.condition.toLowerCase() ?? part.condition.toLowerCase()}`],
    ['papers', `The papers are in the box: ${part.required_docs.map((k: keyof typeof DOCS) => DOCS[k].toLowerCase()).join(', ')}`],
  ];
  const post = (path: string, body?: unknown) => async () => { await api('POST', at(`/parts/${part.id}/${path}`, d), body); f.clear(); setTicks([]); release(); };
  const details = { carrier: f.v.carrier, tracking: f.v.tracking, ...(eta && { eta }) };
  const future = () => [!f.v.carrier.trim() && { field: 'carrier', text: 'Enter who carries the part.' }, eta && ms(eta) < Date.now() && { field: 'eta', text: 'The arrival time is in the past.' }];
  const main = {
    ordered: { label: 'Record the dispatch', perm: 'trackDelivery' as const, check: future, work: post('dispatch', details), stay: true, done: 'Dispatch recorded' },
    dispatched: { label: 'Record the arrival', perm: 'trackDelivery' as const, work: post('arrive'), stay: true, done: 'Arrival recorded' },
    arrived: {
      label: 'Accept part and continue', perm: 'receivePart' as const, work: post('receive'), done: 'Part accepted',
      check: () => [...checks.map(([k, t]) => !ticks.includes(k) && { field: k, text: `Check this first: ${t.replace(/^./, (c) => c.toLowerCase())}.` }), blocked && { text: 'Settle the documents and the supplier decision for this part first.' }],
    },
    received: { label: 'Next', perm: 'view' as const, work: async () => {} },
  }[part.status as 'ordered'];
  return (
    <Stage step="delivery" d={d} main={main} dirty={f.dirty}
      more={!over && <>
        {part.status === 'dispatched' && can(role, 'trackDelivery') && <button type="button" className="plain" onClick={() => setOpen('eta')}>Change arrival time</button>}
        {['dispatched', 'arrived', 'received'].includes(part.status) && !i.released_at && can(role, 'reportProblem') && <button type="button" className="plain" onClick={() => setOpen('problem')}>Report a problem</button>}
      </>}>
      {tabs}
      <ol className="legs">{LEGS.map(([k, label], n) => <li key={k} className={n < at_ || part.status === 'received' ? 'done' : n === at_ ? 'now' : ''} aria-current={n === at_ ? 'step' : undefined}><span>{n < at_ || part.status === 'received' ? <Check className="tick" aria-hidden="true" /> : n + 1}</span>{label}</li>)}</ol>
      {part.problem && <p className="again"><b>Open problem.</b> {part.problem}</p>}
      <dl className="facts">
        <dt>Part</dt><dd>{part.quantity} × {part.description}, {part.part_number}</dd>
        <dt>Supplier</dt><dd>{supplier?.supplier ?? 'Not recorded'}</dd>
        {part.eta && !part.arrived_at && <><dt>Due at the aircraft</dt><dd className={late ? 'late' : ''}>{when(part.eta, d.now)}{late ? '. This time has passed. Record the arrival, or enter a new time.' : ''}</dd></>}
        {part.carrier && part.status !== 'ordered' && <><dt>Carrier</dt><dd>{part.carrier}{part.tracking ? `, ${part.tracking}` : ''} {part.status === 'dispatched' && !over && can(role, 'trackDelivery') && <button type="button" className="link" onClick={() => setOpen('details')}>Correct</button>}</dd></>}
        {part.arrived_at && <><dt>Arrived</dt><dd>{when(part.arrived_at, d.now)}</dd></>}
        {i.rts_eta && !i.released_at && <><dt>Back in service</dt><dd>About {when(i.rts_eta, d.now)}, with 4 hours for fitting and checks</dd></>}
      </dl>
      {part.status === 'ordered' && !over && (
        <fieldset className="grid bare" disabled={!can(role, 'trackDelivery')}>
          <Field label="Carrier"><input {...f.set('carrier')} placeholder="Courier or airline" /></Field>
          <Field label="Tracking number, if there is one"><input className="mono" {...f.set('tracking')} /></Field>
          <Field label="Arrives, Central" hint="From the quote. Change it if the carrier gave another time."><input type="datetime-local" {...f.set('eta')} /></Field>
        </fieldset>
      )}
      {part.status === 'arrived' && !over && (
        <fieldset className="checks" disabled={!can(role, 'receivePart')}><legend>Compare the part with the order</legend>
          {checks.map(([k, t]) => <label key={k}><input type="checkbox" name={k} checked={ticks.includes(k)} onChange={(e) => setTicks(e.target.checked ? [...ticks, k] : ticks.filter((x) => x !== k))} /><span>{t}</span></label>)}
        </fieldset>
      )}
      {part.status !== 'ordered' && isOrdered(part) && !over && !i.released_at && can(role, 'trackDelivery') && (
        <p className="quiet">Recorded by mistake? <Do kind="link" work={() => run(() => api('POST', `/parts/${part.id}/undo-delivery`), 'Entry taken back')}>Take back “{LEGS[at_][1]}”</Do></p>
      )}
      {open === 'eta' && <Eta part={part} d={d} onClose={() => setOpen(undefined)} />}
      {open === 'details' && (
        <Dialog title="Correct the delivery details" onClose={() => { f.clear(); setOpen(undefined); }}>
          <Field label="Carrier"><input {...f.set('carrier')} /></Field><Field label="Tracking number"><input className="mono" {...f.set('tracking')} /></Field>
          <Do kind="solid" work={async () => { if (await run(async () => { await post('dispatch', { carrier: f.v.carrier, tracking: f.v.tracking })(); return {}; }, 'Delivery details saved')) setOpen(undefined); }}>Save</Do>
        </Dialog>
      )}
      {open === 'problem' && <ProblemDialog part={part} onClose={() => setOpen(undefined)} />}
    </Stage>
  );
}

function Eta({ part, d, onClose }: { part: any; d: any; onClose: () => void }) {
  const { run } = useHub();
  const [v, setV] = useState({ eta: toLocal(part.eta), reason: '' });
  const [bad, setBad] = useState('');
  const save = async () => {
    if (!v.eta || ms(fromLocal(v.eta)) < Date.now()) return setBad('Enter a time in the future.');
    if (!v.reason.trim()) return setBad('Write a short reason first.');
    if (await run(() => api('POST', at(`/parts/${part.id}/eta`, d), { eta: fromLocal(v.eta), reason: v.reason }), 'Arrival time changed. A customer update is ready')) onClose();
  };
  return (
    <Dialog title="Change the arrival time" onClose={onClose}>
      <Field label="Arrives, Central"><input type="datetime-local" value={v.eta} onChange={(e) => setV({ ...v, eta: e.target.value })} /></Field>
      <Field label="Reason, kept in the history"><input value={v.reason} placeholder="For example: missed the connection in Denver" onChange={(e) => setV({ ...v, reason: e.target.value })} /></Field>
      {bad && <p className="notice" role="alert">{bad}</p>}
      <ul className="impact"><li>The expected return to service moves with it.</li><li>A new customer update is drafted for approval.</li></ul>
      <Do kind="solid" work={save}>Save the new time</Do>
    </Dialog>
  );
}

const KINDS: [string, string, string][] = [
  ['wrong', 'Wrong part', 'The order ends. You go back to the Decision step to choose another supplier.'],
  ['damaged', 'Damaged part', 'The order ends. You go back to the Decision step to choose another supplier.'],
  ['documents', 'Documents missing or wrong', 'The part stays here. You go back to the Documents step to get the papers.'],
];
function ProblemDialog({ part, onClose }: { part: any; onClose: () => void }) {
  const { run } = useHub();
  const navigate = useNavigate();
  const [kind, setKind] = useState('');
  const [detail, setDetail] = useState('');
  const [docs, setDocs] = useState<string[]>([]);
  const [bad, setBad] = useState('');
  const chosen = KINDS.find(([k]) => k === kind);
  const save = async () => {
    if (!chosen) return setBad('Choose what is wrong.');
    if (kind === 'documents' && !docs.length) return setBad('Choose which documents are missing or wrong.');
    if (!detail.trim()) return setBad('Describe the problem in a few words.');
    if (await run(() => api('POST', `/parts/${part.id}/problem`, { kind, detail, docs }), 'Problem recorded')) {
      onClose();
      navigate(`/incidents/${part.incident_id}/${kind === 'documents' ? 'documents' : 'decision'}`, { state: { moved: true } });
    }
  };
  return (
    <Dialog title={`Problem with ${part.part_number}`} onClose={onClose}>
      <fieldset className="checks"><legend>What is wrong?</legend>{KINDS.map(([k, t]) => <label key={k}><input type="radio" name="problem" checked={kind === k} onChange={() => setKind(k)} /><span>{t}</span></label>)}</fieldset>
      {kind === 'documents' && <fieldset className="checks"><legend>Which documents?</legend>{part.required_docs.map((k: keyof typeof DOCS) => <label key={k}><input type="checkbox" checked={docs.includes(k)} onChange={(e) => setDocs(e.target.checked ? [...docs, k] : docs.filter((x) => x !== k))} /><span>{DOCS[k]}</span></label>)}</fieldset>}
      <Field label="Details, kept in the history"><textarea rows={3} maxLength={500} value={detail} onChange={(e) => setDetail(e.target.value)} /></Field>
      {chosen && <ul className="impact"><li>{chosen[2]}</li></ul>}
      {bad && <p className="notice" role="alert">{bad}</p>}
      <Do kind="danger" work={save}>Record the problem</Do>
    </Dialog>
  );
}
