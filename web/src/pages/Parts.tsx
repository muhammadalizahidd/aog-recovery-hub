import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { api, useData, useHub } from '../api';
import { DOCS } from '../../../shared/rules.js';
import { can } from '../../../shared/permissions.js';
import { requestEmail } from '../../../shared/email.js';
import { when } from '../format';
import { Dialog, Do, Field, Guard, Loading, Urgency } from '../ui';

const COLUMNS: [string, string[]][] = [
  ['Needed', ['needed']], ['Confirmed', ['confirmed']], ['Quotes requested', ['requested']],
  ['Quotes received', ['quoted']], ['Ordered', ['ordered', 'dispatched', 'arrived']], ['Received', ['received']],
];
const DETAIL: Record<string, string> = { ordered: 'Order placed', dispatched: 'On its way', arrived: 'At the aircraft, to be checked' };

export function Parts() {
  const { state } = useHub();
  const { data, error } = useData<any[]>('/parts');
  const [params, setParams] = useSearchParams();
  if (!data) return <Loading error={error} />;
  const open = data.find((p) => p.id === Number(params.get('part')));
  return (
    <>
      <h1>Parts we need</h1>
      <p className="lead">Each card is one part for one grounded aircraft. It moves from stage to stage as the team works. Select a card to act on it.</p>
      <div className="scroll">
        <div className="lanes">
          {COLUMNS.map(([label, keys]) => {
            const parts = data.filter((p) => keys.includes(p.status));
            return (
              <section key={label}>
                <h2>{label} <span>{parts.length}</span></h2>
                {parts.map((p) => (
                  <button type="button" key={p.id} className="part" onClick={() => setParams({ part: p.id })}>
                    <b className="mono">{p.part_number}</b>
                    <span>{p.quantity} × {p.description}</span>
                    <span>{p.registration}, {p.station}</span>
                    <Urgency level={p.urgency} />
                    <small>{p.eta && p.status !== 'received' ? `${DETAIL[p.status]}. ${when(p.eta, state.now)}` : p.requests.length > 0 && p.status !== 'received' ? `${p.requests.filter((r: any) => r.status === 'replied').length} of ${p.requests.length} replied` : ''}</small>
                  </button>
                ))}
              </section>
            );
          })}
        </div>
      </div>
      {open && <PartPanel key={open.id} part={open} onClose={() => setParams({})} />}
    </>
  );
}

function PartPanel({ part, onClose }: { part: any; onClose: () => void }) {
  const { state, run } = useHub();
  const { data: suppliers } = useData<any[]>('/suppliers');
  const [number, setNumber] = useState(part.part_number);
  const asked = part.requests.map((r: any) => r.supplier_id);
  const free = (suppliers ?? []).filter((s) => !asked.includes(s.id));
  const [picked, setPicked] = useState<number[] | null>(null);
  const chosen = (picked ?? free.map((s) => s.id)).filter((id) => free.some((s) => s.id === id));
  const [deadline, setDeadline] = useState('120');
  const role = state.user.role;
  const canAsk = ['confirmed', 'requested', 'quoted'].includes(part.status);
  const sample = free.find((s) => chosen.includes(s.id));
  const mail = sample && requestEmail(sample, part, part);
  return (
    <Dialog title={part.part_number} side onClose={onClose}>
      <dl className="facts">
        <dt>Part</dt><dd>{part.quantity} × {part.description}</dd>
        <dt>Aircraft</dt><dd><Link to={`/incidents/${part.incident_id}`}>{part.registration}, {part.station}</Link></dd>
        <dt>Condition</dt><dd>{part.condition} or better</dd>
        <dt>Documents</dt><dd>{part.required_docs.map((d: keyof typeof DOCS) => DOCS[d]).join(', ')}</dd>
        <dt>Confirmed by</dt><dd>{part.confirmed_by ?? 'Not confirmed'}</dd>
      </dl>

      {part.status === 'needed' && (
        <section>
          <h3>Confirm the part number</h3>
          <Guard perm="confirmPart" change>
            <div className="row end">
              <Field label="Part number"><input className="mono" value={number} onChange={(e) => setNumber(e.target.value)} /></Field>
              <Do kind="solid" work={() => run(() => api('POST', `/parts/${part.id}/confirm`, { part_number: number }), 'Part number confirmed')}>Confirm</Do>
            </div>
          </Guard>
        </section>
      )}

      {part.requests.length > 0 && (
        <section>
          <h3>Suppliers asked</h3>
          <ul className="lines">
            {part.requests.map((r: any) => (
              <li key={r.id}><span>{r.supplier}</span>
                <span className={r.status === 'overdue' ? 'late' : 'quiet'}>{r.status === 'replied' ? 'Replied' : r.status === 'overdue' ? 'Overdue' : `Due ${when(r.deadline_at, state.now)}`}</span></li>
            ))}
          </ul>
          <Link className="button" data-auto="compare" to={`/incidents/${part.incident_id}/suppliers`}>Compare suppliers</Link>
        </section>
      )}

      {canAsk && free.length > 0 && (
        <section>
          <h3>{asked.length ? 'Ask another supplier' : 'Request quotes'}</h3>
          <Guard perm="sendRequests" change>
              <fieldset className="checks">
                <legend className="sr">Suppliers</legend>
                {free.map((s) => (
                  <label key={s.id}>
                    <input type="checkbox" checked={chosen.includes(s.id)} onChange={(e) => setPicked(e.target.checked ? [...chosen, s.id] : chosen.filter((x) => x !== s.id))} />
                    <span>{s.name}</span><span className="quiet">{s.city}</span>
                  </label>
                ))}
              </fieldset>
              <Field label="Reply needed within">
                <select value={deadline} onChange={(e) => setDeadline(e.target.value)}>
                  <option value="60">1 hour</option><option value="120">2 hours</option><option value="240">4 hours</option><option value="480">8 hours</option>
                </select>
              </Field>
              {mail && <details open><summary>Message</summary><div className="mail"><b>{mail.subject}</b><p>{mail.body}</p></div></details>}
              <Do data-auto="send-requests" kind="solid" disabled={!chosen.length} work={() => run(() => api('POST', `/parts/${part.id}/requests`, { supplier_ids: chosen, deadline_minutes: Number(deadline) }), 'Requests sent (simulated)')}>
                Send to {chosen.length} supplier{chosen.length === 1 ? '' : 's'}
              </Do>
              <p className="fine">Simulated. No email leaves this app.</p>
          </Guard>
        </section>
      )}
      {['needed', 'confirmed'].includes(part.status) && can(role, 'addPart') && (
        <Do kind="plain" work={async () => { if (await run(() => api('DELETE', `/parts/${part.id}`), 'Part removed')) onClose(); }}>Remove this part</Do>
      )}
    </Dialog>
  );
}
