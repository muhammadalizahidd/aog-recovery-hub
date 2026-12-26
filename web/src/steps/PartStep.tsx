import { useState } from 'react';
import { api, useHub } from '../api';
import { CONDITIONS, DOCS, REQUIRED_DOCS } from '../../../shared/rules.js';
import { partImpact } from '../../../shared/impact.js';
import { can } from '../../../shared/permissions.js';
import { when } from '../format';
import { useForm } from '../form';
import { isOrdered } from '../../../shared/flow.js';
import { Confirm } from '../FormDialog';
import { Field } from '../ui';
import { Stage, at, usePart } from './Stage';

type DocKey = keyof typeof DOCS;
const BLANK = { part_number: '', description: '', quantity: '1', condition: 'Overhauled', docs: REQUIRED_DOCS.join() };

/** Step 2: the part that is needed, confirmed by a maintenance reviewer. */
export function PartStep({ d }: { d: any }) {
  const { state } = useHub();
  const i = d.incident;
  const [adding, setAdding] = useState(false);
  const [drop, setDrop] = useState(false);
  const { part: found, tabs, release } = usePart(d, (p) => p.status === 'needed');
  const part = adding ? undefined : found;
  const f = useForm<typeof BLANK>(`${i.id}:part:${part?.id ?? 'new'}`, part ? {
    part_number: part.part_number, description: part.description, quantity: String(part.quantity), condition: part.condition, docs: part.required_docs.join(),
  } : BLANK);
  const { v, set, moved } = f;
  const docs = v.docs ? v.docs.split(',') : [];
  const values = { part_number: v.part_number.trim().toUpperCase(), description: v.description.trim(), quantity: Number(v.quantity), condition: v.condition, required_docs: docs };
  const effect = part ? partImpact(d, part, values) : null;
  const confirms = can(state.user.role, 'confirmPart');
  const finished = part && part.status !== 'needed';
  const sealed = part?.status === 'received' || i.released_at || ['closed', 'cancelled'].includes(i.status);
  const toggle = (k: string) => f.change({ docs: REQUIRED_DOCS.filter((x) => (x === k ? !docs.includes(k) : docs.includes(x))).join() });
  const check = () => [
    !values.part_number && { field: 'part_number', text: 'Enter the part number.' },
    values.part_number && !/^SYN-[0-9A-Z-]{2,30}$/.test(values.part_number) && { field: 'part_number', text: 'Part numbers here start with SYN-.' },
    !values.description && { field: 'description', text: 'Describe the part.' },
    !(values.quantity >= 1) && { field: 'quantity', text: 'Enter a quantity of 1 or more.' },
    !docs.length && { field: 'docs', text: 'Choose at least one required document.' },
  ];
  const order = effect?.orders.length ? { cancel_order: true } : {};
  const save = async () => {
    if (!part) {
      const { id } = await api('POST', at(`/incidents/${i.id}/parts`, d), values);
      if (confirms) await api('POST', `/parts/${id}/confirm`, values);
    } else if (confirms && (!finished || f.dirty)) await api('POST', at(`/parts/${part.id}/confirm`, d), { ...values, ...order });
    else if (f.dirty) await api('PATCH', at(`/parts/${part.id}`, d), { ...values, ...order });
    f.clear();
    setAdding(false);
    release();
  };
  const idle = Boolean(finished && !f.dirty);
  // A coordinator may correct the part, but the confirmation belongs to a reviewer.
  const main = !confirms && part && !finished && !f.dirty ? null : {
    label: idle ? 'Next' : confirms ? 'Confirm part and continue' : part ? 'Save the correction' : 'Add the part',
    perm: (confirms && !idle ? 'confirmPart' : 'addPart') as 'confirmPart' | 'addPart', check, impact: idle ? undefined : effect?.lines, cancels: Boolean(effect?.orders.length),
    done: idle ? undefined : confirms ? 'Part confirmed' : 'Part saved', work: save, stay: !confirms && !idle,
  };
  return (
    <Stage step="part" d={d} dirty={f.dirty} main={main}
      more={!sealed && can(state.user.role, 'addPart') && d.parts.length > 0 ? (adding ? <button type="button" className="plain" onClick={() => setAdding(false)}>Do not add</button> : <button type="button" className="plain" onClick={() => setAdding(true)}>Add another part</button>) : null}>
      {tabs}
      <fieldset className="grid bare" disabled={sealed || !can(state.user.role, 'addPart')}>
        <Field label="Part number" hint={moved('part_number') ? `Someone else changed this to: ${moved('part_number')}` : 'Check it against the part plate or the illustrated parts catalogue'}><input className="mono" autoComplete="off" placeholder="SYN-…" {...set('part_number')} /></Field>
        <Field label="Description"><input {...set('description')} /></Field>
        <Field label="Quantity"><input type="number" min="1" max="999" {...set('quantity')} /></Field>
        <Field label="Lowest condition accepted" hint="Suppliers may offer this or better"><select {...set('condition')}>{CONDITIONS.map((c) => <option key={c}>{c}</option>)}</select></Field>
        <fieldset className="checks wide"><legend>Documents that must come with it</legend>
          {REQUIRED_DOCS.map((k) => <label key={k}><input type="checkbox" name="docs" checked={docs.includes(k)} onChange={() => toggle(k)} /><span>{DOCS[k as DocKey]}</span></label>)}
        </fieldset>
      </fieldset>
      {part?.confirmed_at && !f.dirty && <p className="quiet">Confirmed by {part.confirmed_by} at {when(part.confirmed_at, d.now)}.</p>}
      {part && !isOrdered(part) && !sealed && d.parts.length > 1 && can(state.user.role, 'addPart') && <button type="button" className="plain" onClick={() => setDrop(true)}>Remove this part</button>}
      {drop && part && <Confirm title={`Remove ${part.part_number}`} text={part.status === 'quoted' ? 'Its quotes are deleted with it. The messages stay in the incident file.' : 'The part is taken off this incident.'} label="Remove part" done="Part removed" onClose={() => setDrop(false)} work={async () => { await api('DELETE', `/parts/${part.id}`); f.clear(); release(); }} />}
    </Stage>
  );
}
