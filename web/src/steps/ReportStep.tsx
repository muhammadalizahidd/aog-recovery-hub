import { useEffect, useRef, useState } from 'react';
import { api, useData, useHub } from '../api';
import { suggestUrgency } from '../../../shared/rules.js';
import { reportImpact } from '../../../shared/impact.js';
import { can } from '../../../shared/permissions.js';
import { fromLocal, nearest, toLocal } from '../format';
import { useForm } from '../form';
import { Dialog, Do, Field, Mode } from '../ui';
import { Stage, at } from './Stage';

const EMPTY = { registration: '', aircraft_type: '', station: '', fault: '', grounded_at: '', next_flight: '', next_flight_at: '', passengers: '', contact: '', urgency: '' };
const NEW = { ...EMPTY, note: '', part_number: '', part_description: '' };
const LEVELS = ['critical', 'high', 'standard'];

/** Step 1, for a new report and for correcting one. */
export function ReportStep({ d, reportId }: { d?: any; reportId?: number }) {
  const { state, say } = useHub();
  const i = d?.incident;
  const { data: reports } = useData<any[]>('/reports');
  const report = reports?.find((r) => r.id === reportId);
  const [opened] = useState(() => toLocal(new Date().toISOString()));
  const f = useForm<typeof NEW>(d ? `${i.id}:report` : `new:${reportId ?? ''}`, d ? {
    ...NEW, registration: i.registration, aircraft_type: i.aircraft_type ?? '', station: i.station, fault: i.fault, grounded_at: toLocal(i.grounded_at), next_flight: i.next_flight ?? '',
    next_flight_at: i.next_flight_at ? toLocal(i.next_flight_at) : '', passengers: i.passengers == null ? '' : String(i.passengers), contact: i.contact ?? '', urgency: i.urgency ?? '',
  } : { ...NEW, grounded_at: opened, note: report?.body ?? '' });
  const { v, set, moved } = f;
  const [read, setRead] = useState<any>();
  const [reopen, setReopen] = useState(false);

  const nextAt = v.next_flight_at ? fromLocal(v.next_flight_at) : null;
  const passengers = v.passengers === '' ? null : Number(v.passengers);
  const suggested = suggestUrgency({ next_flight_at: nextAt, passengers }, new Date().toISOString());
  const level = v.urgency || suggested.level;
  const mayEdit = can(state.user.role, d ? 'editIncident' : 'createIncident') && !['closed', 'cancelled'].includes(i?.status);

  const readNote = async (text: string) => {
    try {
      const r = await api('POST', '/ai/note', { text, report_id: reportId ?? null });
      const found: Record<string, string> = {};
      for (const k of ['registration', 'aircraft_type', 'station', 'fault', 'next_flight', 'passengers', 'contact', 'part_number', 'part_description']) if (r[k] != null) found[k] = String(r[k]);
      if (r.next_flight_time) found.next_flight_at = nearest(r.next_flight_time, 'next');
      if (r.grounded_time) found.grounded_at = nearest(r.grounded_time, 'last');
      f.change({ ...(reportId ? {} : { note: text }), ...found });
      setRead(r);
    } catch (e) {
      say((e as Error).message, true);
    }
  };
  // A report from the inbox is read at once. Input that the user already changed is left alone.
  const started = useRef(false);
  useEffect(() => {
    if (!report || started.current || !mayEdit) return;
    started.current = true;
    if (!f.dirty) readNote(report.body);
  });
  const gap = (k: keyof typeof v) => Boolean(read) && !v[k];

  const facts = {
    registration: v.registration.trim().toUpperCase(), aircraft_type: v.aircraft_type || null, station: v.station.trim(), fault: v.fault.trim(), grounded_at: v.grounded_at ? fromLocal(v.grounded_at) : null,
    next_flight: v.next_flight || null, next_flight_at: nextAt, passengers, contact: v.contact || null,
  };
  // The form shows whole minutes. An untouched time keeps its exact value.
  if (d) for (const k of ['grounded_at', 'next_flight_at'] as const) if (i[k] && v[k] === toLocal(i[k])) facts[k] = i[k];
  const effect = d ? reportImpact(d, facts) : null;
  const flagged = Boolean(i?.needs.report);
  const changed = f.dirty || flagged;
  const check = () => [
    !v.registration.trim() && { field: 'registration', text: 'Enter the aircraft registration.' },
    v.registration.trim() && !/^N0[0-9A-Z]{2,5}$/i.test(v.registration.trim()) && { field: 'registration', text: 'Registrations here start with N0, for example N0472R.' },
    !v.station.trim() && { field: 'station', text: 'Enter the station where the aircraft stands.' },
    !v.fault.trim() && { field: 'fault', text: 'Describe the fault.' },
    !v.grounded_at && { field: 'grounded_at', text: 'Enter when the aircraft was grounded.' },
    v.grounded_at && Date.parse(fromLocal(v.grounded_at)) > Date.now() + 60_000 && { field: 'grounded_at', text: 'The time grounded is in the future.' },
    v.part_number.trim() && !/^SYN-[0-9A-Z-]{2,30}$/i.test(v.part_number.trim()) && { field: 'part_number', text: 'Part numbers here start with SYN-.' },
    v.part_number.trim() && !v.part_description.trim() && { field: 'part_description', text: 'Describe the part.' },
  ];
  const note = d ? d.messages.find((m: any) => m.kind === 'note') : null;
  const theirs = (k: keyof typeof v) => (moved(k) ? `Someone else changed this to: ${moved(k)}` : undefined);

  return (
    <Stage step="report" d={d} dirty={f.dirty}
      main={{
        label: !d ? 'Open incident and continue' : changed ? 'Save and continue' : 'Next', perm: d ? 'editIncident' : 'createIncident', check,
        impact: effect?.lines, cancels: Boolean(effect?.orders.length), done: d ? (changed ? 'Report saved' : undefined) : 'Incident opened',
        work: async () => {
          if (!d) {
            const r = await api('POST', '/incidents', { ...facts, urgency: level, note: v.note || null, report_id: reportId ?? null, ...(v.part_number.trim() && { part_number: v.part_number, part_description: v.part_description, quantity: 1 }) });
            f.clear();
            return r;
          }
          if (changed) await api('PATCH', at(`/incidents/${i.id}`, d), { ...facts, ...((flagged || v.urgency !== i.urgency) && { urgency: level }), ...(effect?.orders.length && { cancel_order: true }) });
          f.clear();
        },
      }}
      more={d && can(state.user.role, 'cancelIncident') && !['closed', 'cancelled'].includes(i.status) ? <button type="button" className="plain" onClick={() => setReopen(true)}>Cancel incident</button> : null}>
      <div className={d && !note ? '' : 'report-pair'}>
        {!d && (
          <div className="note-side">
            <Field label="Technician's note" hint={reportId ? `From ${report?.sender ?? 'the station'}` : 'Optional. Paste a message and the form fills itself in.'}>
              <textarea rows={12} maxLength={8000} {...set('note')} placeholder="Paste the note or email here" />
            </Field>
            <Do work={() => readNote(v.note)} disabled={!v.note.trim() || !mayEdit}>{read ? 'Read it again' : 'Fill the form from the note'}</Do>
            {read && (
              <div className="reading"><h3>What it says <Mode mode={read.mode} /></h3>
                <ul>{read.summary.map((l: any, n: number) => <li key={n}>{l.text}{l.verified ? <q>{l.quote}</q> : <em> No source</em>}</li>)}</ul></div>
            )}
          </div>
        )}
        {note && <div className="note-side"><b className="tag">Technician's note</b><div className="mail"><p>{note.body}</p></div></div>}
        <fieldset className="grid bare" disabled={!mayEdit}>
          <Field label="Registration" flag={gap('registration')} hint={theirs('registration')}><input className="mono" placeholder="N0…" autoComplete="off" {...set('registration')} /></Field>
          <Field label="Aircraft type"><input {...set('aircraft_type')} /></Field>
          <Field label="Station" flag={gap('station')} hint={theirs('station')}><input {...set('station')} /></Field>
          <Field label="Grounded at, Central" hint={theirs('grounded_at')}><input type="datetime-local" {...set('grounded_at')} /></Field>
          <Field className="wide" label="Fault" flag={gap('fault')} hint={theirs('fault')}><input {...set('fault')} /></Field>
          <Field label="Next affected flight" flag={gap('next_flight')} hint={theirs('next_flight')}><input {...set('next_flight')} /></Field>
          <Field label="Departs, Central" flag={gap('next_flight_at')} hint={theirs('next_flight_at')}><input type="datetime-local" {...set('next_flight_at')} /></Field>
          <Field label="Passengers affected" flag={gap('passengers')} hint={theirs('passengers')}><input type="number" min="0" max="1000" {...set('passengers')} /></Field>
          <Field label="Station contact" flag={gap('contact')} hint={theirs('contact') ?? (gap('contact') ? 'Not in the note. Ask for a name and number.' : undefined)}><input {...set('contact')} /></Field>
          {!d && <>
            <Field label="Part number, if known" hint="Confirmed in the next step"><input className="mono" placeholder="SYN-…" {...set('part_number')} /></Field>
            <Field label="Part description"><input {...set('part_description')} /></Field>
          </>}
          <fieldset className="segments wide"><legend>Urgency</legend>
            {LEVELS.map((l) => <label key={l}><input type="radio" name="urgency" checked={level === l} onChange={() => f.change({ urgency: l })} /><span>{l[0].toUpperCase() + l.slice(1)}</span></label>)}
            <p className="quiet">Suggested: {suggested.level}. {suggested.rule}.</p>
          </fieldset>
        </fieldset>
      </div>
      {reopen && <ReasonDialog title="Cancel this incident" text="Work on this aircraft stops, and the incident moves to the history. The duty manager can reopen it." label="Cancel incident" path={`/incidents/${i.id}/cancel`} done="Incident cancelled" danger onClose={() => setReopen(false)} />}
    </Stage>
  );
}

/** Asks for a reason that stays in the history, then does the work. */
export function ReasonDialog({ title, text, label, path, done, danger, start = '', onClose }: { title: string; text: string; label: string; path: string; done: string; danger?: boolean; start?: string; onClose: () => void }) {
  const { run } = useHub();
  const [reason, setReason] = useState(start);
  const [bad, setBad] = useState(false);
  return (
    <Dialog title={title} onClose={onClose}>
      <p>{text}</p>
      <Field label="Reason, kept in the history" flag={bad && !reason.trim()} hint={bad && !reason.trim() ? 'Write a short reason first.' : undefined}><textarea rows={3} autoFocus maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      <Do kind={danger ? 'danger' : 'solid'} work={async () => {
        if (!reason.trim()) return setBad(true);
        if (await run(() => api('POST', path, { reason }), done)) onClose();
      }}>{label}</Do>
    </Dialog>
  );
}
