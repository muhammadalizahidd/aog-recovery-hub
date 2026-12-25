import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { api, useBusy, useHub } from '../api';
import { suggestUrgency } from '../../../shared/rules.js';
import { fromLocal, toLocal } from '../format';
import { REPORTS, departure, fillEmpty, nextLocal } from '../samples';
import { Autofill, Do, Field, Locked, Mode, RoleBadge, Urgency } from '../ui';

const EMPTY = { registration: '', aircraft_type: '', station: '', fault: '', grounded: '', next_flight: '', next_at: '', passengers: '', contact: '', part_number: '', part_description: '', quantity: '1' };
type Form = typeof EMPTY;

export function Intake() {
  const { state, run, say } = useHub();
  const navigate = useNavigate();
  const [note, setNote] = useState('');
  const [read, setRead] = useState<any>();
  const [form, setForm] = useState<Form>({ ...EMPTY, grounded: toLocal(state.now) });
  const [busy, start] = useBusy();
  const [params] = useSearchParams();
  const sample = params.has('sample');
  useEffect(() => {
    if (sample) api('GET', '/ai/sample-note').then((r) => setNote((n) => n || r.text), () => {});
  }, [sample]);
  const set = (k: keyof Form) => ({ value: form[k], onChange: (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value }) });
  const gap = (k: keyof Form) => Boolean(read) && !form[k];
  const nextAt = form.next_at ? fromLocal(form.next_at) : null;
  const passengers = form.passengers === '' ? null : Number(form.passengers);
  const suggested = suggestUrgency({ next_flight_at: nextAt, passengers }, state.now);

  if (state.user.role !== 'coordinator') {
    return <><h1>Report a grounded aircraft</h1><Locked perm="createIncident" change /></>;
  }

  const readNote = async () => {
    try {
      const r = await api('POST', '/ai/note', { text: note });
      let next_at = '';
      if (r.next_flight_time) {
        next_at = nextLocal(r.next_flight_time, state.now);
      }
      const found = Object.fromEntries(Object.keys(EMPTY).filter((k) => r[k] != null).map((k) => [k, String(r[k])]));
      setForm((f) => ({ ...f, ...found, ...(next_at && { next_at }) }));
      setRead(r);
    } catch (e) {
      say((e as Error).message, true);
    }
  };
  const autofill = async () => {
    // The aircraft already in the form, else the first sample aircraft that is not grounded now.
    const open = (await api<any[]>('GET', '/incidents')).map((i) => i.registration);
    const pick = REPORTS.find((r) => r.registration === form.registration) ?? REPORTS.find((r) => !open.includes(r.registration)) ?? REPORTS[0];
    setForm((f) => fillEmpty(f, { ...pick, next_at: departure(pick, state.now), grounded: toLocal(state.now) }));
  };
  const submit = () => start(async () => {
    const r = await run(() => api('POST', '/incidents', {
      registration: form.registration, aircraft_type: form.aircraft_type, station: form.station, fault: form.fault,
      grounded_at: form.grounded ? fromLocal(form.grounded) : null, next_flight: form.next_flight, next_flight_at: nextAt, passengers, contact: form.contact, note: note || null,
      ...(form.part_number && { part_number: form.part_number, part_description: form.part_description, quantity: Number(form.quantity) }),
    }), 'Incident opened');
    if (r) navigate(`/incidents/${r.id}`);
  });

  return (
    <>
      <h1>Report a grounded aircraft</h1>
      <p className="lead">{sample ? 'The story starts here. A technician in Dallas has sent a note. ' : ''}Read the note, check the details, then open the incident. <RoleBadge role="coordinator" /></p>
      <div className="split intake">
        <section>
          <h2>1. Read the technician's note</h2>
          <Field label="Note or email"><textarea data-auto="note" rows={13} maxLength={8000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Paste the message here, or fill in the form yourself." /></Field>
          <div className="row">
            <Do data-auto="read-note" kind={read ? '' : 'solid'} work={readNote} disabled={!note.trim()}>{read ? 'Read it again' : 'Read the note with AI'}</Do>
            <Do data-auto="sample-note" work={async () => { await run(async () => setNote((await api('GET', '/ai/sample-note')).text)); }}>Use the sample note</Do>
          </div>
          {read && (
            <div className="reading">
              <h2>What it says <Mode mode={read.mode} /></h2>
              <ul>{read.summary.map((l: any, n: number) => (
                <li key={n}>{l.text}{l.verified ? <q>{l.quote}</q> : <em> No source</em>}</li>
              ))}</ul>
            </div>
          )}
        </section>
        <form className={`grid${read ? ' filled' : ''}`} onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <div className="wide row between"><h2>2. Check the details</h2><Autofill auto="fill-intake" fill={autofill} disabled={Object.values(form).every(Boolean)} /></div>
          <Field label="Registration" flag={gap('registration')}><input className="mono" required placeholder="N0…" {...set('registration')} /></Field>
          <Field label="Aircraft type"><input {...set('aircraft_type')} /></Field>
          <Field label="Station" flag={gap('station')}><input required {...set('station')} /></Field>
          <Field label="Grounded at, Central"><input type="datetime-local" required max={toLocal(state.now)} {...set('grounded')} /></Field>
          <div className="wide"><Field label="Fault" flag={gap('fault')}><input required {...set('fault')} /></Field></div>
          <Field label="Next affected flight" flag={gap('next_flight')}><input {...set('next_flight')} /></Field>
          <Field label="Departs, Central" flag={gap('next_at')}><input type="datetime-local" {...set('next_at')} /></Field>
          <Field label="Passengers affected" flag={gap('passengers')}><input type="number" min="0" max="1000" {...set('passengers')} /></Field>
          <Field label="Station contact" flag={gap('contact')} hint={gap('contact') ? 'Not in the note. Ask for a name and number.' : undefined}><input data-auto="contact" {...set('contact')} /></Field>
          <Field label="Part number" hint="A maintenance reviewer confirms this"><input className="mono" placeholder="SYN-…" {...set('part_number')} /></Field>
          <Field label="Part description"><input required={Boolean(form.part_number)} {...set('part_description')} /></Field>
          <div className="wide row between">
            <p className="quiet"><Urgency level={suggested.level} /> suggested. {suggested.rule}.</p>
            <button className="solid" data-auto="open-incident" disabled={busy}>Open incident</button>
          </div>
        </form>
      </div>
    </>
  );
}
