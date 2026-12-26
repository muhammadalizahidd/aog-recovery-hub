import { useState } from 'react';
import { api, useHub } from '../api';
import { can } from '../../../shared/permissions.js';
import { fromLocal, ms, toLocal } from '../format';
import { useForm } from '../form';
import { Field } from '../ui';
import { ReasonDialog } from './ReportStep';
import { Stage, at } from './Stage';

/** Step 8: a record of the release that qualified staff signed elsewhere. */
export function ReleaseStep({ d }: { d: any }) {
  const { state } = useHub();
  const i = d.incident;
  const [opened] = useState(() => toLocal(new Date().toISOString()));
  const [undo, setUndo] = useState(false);
  const f = useForm(`${i.id}:release`, { reference: i.release_ref ?? '', released_at: i.released_at ? toLocal(i.released_at) : opened });
  const may = can(state.user.role, 'recordRelease') && !['closed', 'cancelled'].includes(i.status);
  const idle = Boolean(i.released_at) && !f.dirty;
  // A time that the user left alone means now, to the second.
  const touched = f.v.released_at !== (i.released_at ? toLocal(i.released_at) : opened);
  return (
    <Stage step="release" d={d} dirty={f.dirty}
      main={{
        label: idle ? 'Next' : i.released_at ? 'Save and continue' : 'Record release and continue', perm: 'recordRelease', done: idle ? undefined : 'Release recorded',
        impact: i.released_at && touched ? ['The final customer update is written again with the new time.'] : undefined,
        check: () => [
          !f.v.reference.trim() && { field: 'reference', text: 'Enter the release reference from your maintenance records.' },
          !f.v.released_at && { field: 'released_at', text: 'Enter the release time.' },
          touched && f.v.released_at && ms(fromLocal(f.v.released_at)) > Date.now() && { field: 'released_at', text: 'The release time is in the future.' },
        ],
        work: async () => { if (!idle) await api('POST', at(`/incidents/${i.id}/release`, d), { reference: f.v.reference, ...(touched && { released_at: fromLocal(f.v.released_at) }) }); f.clear(); },
      }}
      more={i.released_at && may ? <button type="button" className="plain" onClick={() => setUndo(true)}>Take back the release</button> : null}>
      <fieldset className="grid bare" disabled={!may}>
        <Field label="Release reference" hint="From your maintenance records, for example SYN-REL-2041"><input className="mono" autoComplete="off" placeholder="SYN-REL-…" {...f.set('reference')} /></Field>
        <Field label="Released at, Central"><input type="datetime-local" {...f.set('released_at')} /></Field>
      </fieldset>
      <p className="settled">This app does not certify anything. Qualified staff inspect and release the aircraft under your own procedures.</p>
      {undo && <ReasonDialog title="Take back the release" text="Use this when the release was recorded by mistake. The final customer update is dropped, and the incident returns to this step." label="Take back the release" danger path={`/incidents/${i.id}/undo-release`} done="Release taken back" onClose={() => setUndo(false)} />}
    </Stage>
  );
}
