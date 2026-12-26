import { useState } from 'react';
import { api, useData, useHub } from '../api';
import { CONDITIONS, DOCS, expired } from '../../../shared/rules.js';
import { quoteImpact } from '../../../shared/impact.js';
import { requestEmail } from '../../../shared/email.js';
import { isOrdered, liveRequests, openQuotes } from '../../../shared/flow.js';
import { can } from '../../../shared/permissions.js';
import { hours, money, when } from '../format';
import { useForm } from '../form';
import { Dialog, Do, Field } from '../ui';
import { Stage, at, usePart } from './Stage';

export const RISK: Record<string, string> = { low: 'Low', medium: 'Medium', high: 'High' };

/** Step 3: ask suppliers, and check what they answered. */
export function QuotesStep({ d }: { d: any }) {
  const { state } = useHub();
  const { data: suppliers } = useData<any[]>('/suppliers');
  const pending = (p: any) => !isOrdered(p) && (openQuotes(d, p).some((r: any) => r.quote.status === 'received') || !openQuotes(d, p).length);
  const { part, tabs, release } = usePart(d, pending);
  const [picked, setPicked] = useState<number[]>();
  const [asking, setAsking] = useState(false);
  const [editing, setEditing] = useState<number>();
  const requests = liveRequests(d, part);
  const usable = openQuotes(d, part);
  const fresh = usable.filter((r: any) => r.quote.status === 'received');
  const locked = part.status === 'needed';
  const may = can(state.user.role, 'sendRequests') && !isOrdered(part) && !locked;
  const asked = new Set(requests.filter((r: any) => usable.includes(r) || r.status === 'declined').map((r: any) => r.supplier_id));
  const free = (suppliers ?? []).filter((s) => !asked.has(s.id));
  const choosing = !locked && !isOrdered(part) && (!usable.length || asking);
  const chosen = (picked ?? (usable.length ? [] : free.map((s) => s.id))).filter((id) => free.some((s) => s.id === id));
  const mail = suppliers?.length ? requestEmail(suppliers[0], part, d.incident) : null;
  const rows = requests.filter((r: any) => r.quote).sort((a: any, b: any) => a.quote.lead_minutes - b.quote.lead_minutes);
  const declined = requests.filter((r: any) => r.status === 'declined');
  const edited = requests.find((r: any) => r.id === editing);
  const done = () => { setPicked(undefined); setAsking(false); release(); };

  const send = {
    label: `Send ${chosen.length || ''} request${chosen.length === 1 ? '' : 's'}`.replace('  ', ' '), perm: 'sendRequests' as const, stay: true, done: 'Requests sent. The replies are below',
    check: () => [!chosen.length && { field: 'supplier', text: 'Choose at least one supplier.' }],
    work: async () => { await api('POST', at(`/parts/${part.id}/requests`, d), { supplier_ids: chosen }); done(); },
  };
  const accept = {
    label: fresh.length ? `Accept ${fresh.length} quote${fresh.length === 1 ? '' : 's'} and continue` : 'Next', perm: 'confirmQuote' as const, done: fresh.length ? 'Quotes accepted' : undefined,
    work: async () => { if (fresh.length || d.incident.needs.quotes) await api('POST', at(`/parts/${part.id}/accept-quotes`, d)); done(); },
  };
  return (
    <Stage step="quotes" d={d} main={locked ? null : choosing ? send : accept}
      title={rows.length && !choosing ? 'Check the quotes' : undefined}
      lead={rows.length && !choosing ? 'Each reply has been read for you. Open a row to compare it with the message, and correct it if it is wrong.' : undefined}
      more={may && usable.length > 0 && free.length > 0 ? <button type="button" className="plain" onClick={() => { setAsking(!asking); setPicked(undefined); }}>{asking ? 'Back to the quotes' : 'Ask more suppliers'}</button> : null}>
      {tabs}
      <p><b>{part.quantity} × {part.description}</b> <span className="mono">{part.part_number}</span>, {part.condition.toLowerCase()} or better</p>
      {choosing && (
        <>
          <fieldset className="picker" disabled={!may}><legend>Suppliers <button type="button" className="link" onClick={() => setPicked(chosen.length === free.length ? [] : free.map((s) => s.id))}>{chosen.length === free.length ? 'Clear all' : 'Select all'}</button></legend>
            {free.map((s) => (
              <label key={s.id}><input type="checkbox" name="supplier" checked={chosen.includes(s.id)} onChange={(e) => setPicked(e.target.checked ? [...chosen, s.id] : chosen.filter((x) => x !== s.id))} /><span><b>{s.name}</b><small>{s.city}</small></span></label>
            ))}
          </fieldset>
          {mail && <details><summary>Read the message they get</summary><div className="mail"><b>{mail.subject}</b><p>{mail.body}</p></div></details>}
          <p className="fine">The suppliers are sample companies and answer at once. No email leaves this app.</p>
        </>
      )}
      {rows.length > 0 && !(choosing && usable.length > 0) && (
        <div className="scroll"><table className="rows quotes">
          <thead><tr><th>Supplier</th><th>To the aircraft</th><th>Price</th><th>Condition</th><th>Shipping risk</th><th>Documents</th><th><span className="sr">Open</span></th></tr></thead>
          <tbody>{rows.map((r: any) => {
            const q = r.quote;
            const n = part.required_docs.filter((k: string) => q.docs.includes(k)).length;
            const old = expired(q, d.now) && q.status !== 'approved';
            return (
              <tr key={r.id} className={['rejected', 'withdrawn'].includes(q.status) || old ? 'out' : ''} onClick={() => setEditing(r.id)}>
                <td><b>{r.supplier}</b><small>{old ? <em>Expired</em> : ['received', 'confirmed'].includes(q.status) ? `Valid until ${when(q.valid_until, d.now)}` : q.status === 'approved' ? 'Approved' : q.status === 'rejected' ? 'Rejected' : 'Order cancelled'}</small></td>
                <td data-label="To the aircraft">{hours(q.lead_minutes)}</td><td data-label="Price">{money(q.price_cents)}</td>
                <td data-label="Condition" className={CONDITIONS.indexOf(q.condition) > CONDITIONS.indexOf(part.condition) ? 'late' : ''}>{q.condition}</td>
                <td data-label="Shipping risk">{RISK[q.shipping_risk]}</td>
                <td data-label="Documents" className={n < part.required_docs.length ? 'late' : ''}>{n} of {part.required_docs.length}{q.part_number !== part.part_number && <em> Other part number</em>}</td>
                <td><button type="button" className="link" aria-label={`Open the quote from ${r.supplier}`} onClick={(e) => { e.stopPropagation(); setEditing(r.id); }}>Open</button></td>
              </tr>
            );
          })}</tbody>
        </table></div>
      )}
      {declined.length > 0 && !choosing && <p className="quiet">Could not help: {declined.map((r: any) => r.supplier).join(', ')}.</p>}
      {edited?.quote && <QuoteDialog key={edited.id} d={d} request={edited} part={part} onClose={() => setEditing(undefined)} />}
    </Stage>
  );
}

/** The supplier's own words beside the values taken from them. */
export function QuoteDialog({ d, request, part, onClose }: { d: any; request: any; part: any; onClose: () => void }) {
  const { state, run } = useHub();
  const q = request.quote;
  const mails = d.messages.filter((m: any) => m.request_id === request.id && m.kind === 'supplier');
  const valid = Math.round((Date.parse(q.valid_until) - Date.parse(request.replied_at)) / 3_600_000);
  const f = useForm(`${d.incident.id}:quote:${request.id}`, {
    part_number: q.part_number, price: String(q.price_cents / 100), lead_hours: String(+(q.lead_minutes / 60).toFixed(2)), condition: q.condition, location: q.location,
    shipping_risk: q.shipping_risk, shipping_note: q.shipping_note ?? '', valid_hours: String(valid),
  });
  const { v, set } = f;
  const [bad, setBad] = useState(false);
  const may = can(state.user.role, 'confirmQuote') && ['received', 'confirmed', 'approved'].includes(q.status) && part.status !== 'received' && !['closed', 'cancelled'].includes(d.incident.status);
  const values = {
    part_number: v.part_number.trim().toUpperCase(), price_cents: Math.round(Number(v.price) * 100), lead_minutes: Math.round(Number(v.lead_hours) * 60), condition: v.condition, location: v.location,
    shipping_risk: v.shipping_risk, shipping_note: v.shipping_note || null,
  };
  const { lines } = quoteImpact(d, request, values);
  const wrong = !(Number(v.price) > 0) || !(Number(v.lead_hours) > 0) || !(Number(v.valid_hours) > 0) || !v.location.trim() || !/^SYN-[0-9A-Z-]{2,30}$/.test(values.part_number);
  const save = async () => {
    if (wrong) return setBad(true);
    const { price_cents, lead_minutes, ...rest } = values;
    const done = await run(async () => (await api('POST', at(`/requests/${request.id}/quote`, d), { ...rest, price: Number(v.price), lead_hours: lead_minutes / 60, ...(Number(v.valid_hours) !== valid && { valid_hours: Number(v.valid_hours) }) })) ?? {}, 'Quote corrected');
    if (done) { f.clear(); onClose(); }
  };
  return (
    <Dialog title={request.supplier} wide onClose={onClose}>
      <div className="reader">
        <div>{mails.map((m: any) => <div key={m.id} className="mail"><b>{m.subject}</b><p>{m.body}</p></div>)}</div>
        <div>
          <fieldset className="grid bare" disabled={!may}>
            <Field label="Part number"><input className="mono" {...set('part_number')} /></Field>
            <Field label="Price, USD"><input type="number" min="1" step="any" {...set('price')} /></Field>
            <Field label="Hours to the aircraft"><input type="number" min="0.1" step="any" {...set('lead_hours')} /></Field>
            <Field label="Valid for, hours"><input type="number" min="1" step="any" {...set('valid_hours')} /></Field>
            <Field label="Location"><input {...set('location')} /></Field>
            <Field label="Condition"><select {...set('condition')}>{CONDITIONS.map((c) => <option key={c}>{c}</option>)}</select></Field>
            <Field label="Shipping risk"><select {...set('shipping_risk')}><option value="low">Low, direct</option><option value="medium">Medium</option><option value="high">High, tight connection</option></select></Field>
            <Field label="Route"><input {...set('shipping_note')} /></Field>
          </fieldset>
          <p className="quiet">Documents: {part.required_docs.map((k: keyof typeof DOCS) => `${DOCS[k]}${q.docs.includes(k) ? '' : ' (missing)'}`).join(', ')}.</p>
          {bad && wrong && <p className="notice" role="alert">Fill in every field with a valid value. Part numbers start with SYN-.</p>}
          {f.dirty && lines.length > 0 && <ul className="impact">{lines.map((l: string) => <li key={l}>{l}</li>)}</ul>}
          {may && f.dirty && <div className="row"><Do kind="solid" work={save}>Save the correction</Do><button type="button" onClick={f.clear}>Undo</button></div>}
        </div>
      </div>
    </Dialog>
  );
}
