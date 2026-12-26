import { useState } from 'react';
import { useNavigate } from 'react-router';
import { api, useHub } from '../api';
import { can } from '../../../shared/permissions.js';
import { hours, ms, when } from '../format';
import { Tasks } from '../File';
import { Confirm } from '../FormDialog';
import { ReasonDialog } from './ReportStep';
import { Stage, at } from './Stage';
import { Editor, SentList, useDraft } from './UpdateStep';

/** Step 9: tell the customer, check that nothing is open, close. */
export function CloseStep({ d }: { d: any }) {
  const { state } = useHub();
  const navigate = useNavigate();
  const i = d.incident;
  const [open, setOpen] = useState(false);
  const [drop, setDrop] = useState(false);
  const u = useDraft(d, true);
  const role = state.user.role;
  const over = ['closed', 'cancelled'].includes(i.status);
  const sent = d.updates.filter((x: any) => x.kind === 'final' && x.status === 'sent');
  const again = d.steps.filter((s: any) => s.state === 'attention' && s.key !== 'close');
  const told = d.checks.at(-1).ok && !u.draft;
  const main = u.draft
    ? can(role, 'approveUpdate') ? { label: 'Send final update', perm: 'approveUpdate' as const, check: u.check, work: u.send, stay: true, done: 'Final update sent' }
      : u.form.dirty ? { label: 'Save the draft', perm: 'draftUpdate' as const, check: u.check, work: async () => { await u.save(); u.form.clear(); }, stay: true, done: 'Draft saved' } : null
    : !told ? { label: 'Write the final update', perm: 'draftUpdate' as const, work: async () => { await api('POST', `/incidents/${i.id}/updates`); }, stay: true, done: 'Draft ready' }
      : {
        label: 'Close incident', perm: 'closeIncident' as const, stay: true, done: 'Incident closed',
        check: () => [...d.checks.filter((c: any) => !c.ok).map((c: any) => ({ text: `${c.label}.` })), ...again.map((s: any) => ({ text: `${s.reason}` }))],
        work: async () => { await api('POST', at(`/incidents/${i.id}/close`, d)); },
      };
  if (over) {
    const end = i.released_at ?? i.closed_at;
    return (
      <Stage step="close" d={d} title={i.status === 'closed' ? 'This incident is closed' : 'This incident was cancelled'}
        lead={i.status === 'closed' ? `${i.registration} was on the ground for ${hours((ms(end) - ms(i.grounded_at)) / 60000)}. Closed at ${when(i.closed_at, d.now)}.` : i.cancel_reason}
        more={<>{i.status === 'cancelled' && can(role, 'deleteIncident') && <button type="button" className="plain" onClick={() => setDrop(true)}>Delete</button>}{can(role, 'reopenIncident') && <button type="button" onClick={() => setOpen(true)}>Reopen</button>}
          <a className="button" href={`/api/incidents/${i.id}/report.pdf`} target="_blank" rel="noreferrer">PDF report</a>
          <button type="button" className="solid" onClick={() => navigate('/')}>All aircraft</button></>}>
        <dl className="facts"><dt>Release reference</dt><dd>{i.release_ref ?? 'Not recorded'}</dd><dt>Supplier</dt><dd>{d.requests.filter((r: any) => r.quote?.status === 'approved').map((r: any) => r.supplier).join(', ') || 'None'}</dd></dl>
        {sent.length > 0 && <div className="sent"><h3>Final customer update</h3><SentList d={d} list={sent} /></div>}
        {drop && <Confirm title={`Delete ${i.ref}`} text="The incident, its messages and its documents are deleted for good. A line about it stays under Setup. To keep it on record, leave it cancelled." label="Delete incident" done="Incident deleted" onClose={() => setDrop(false)} work={async () => { await api('DELETE', `/incidents/${i.id}`); navigate('/dashboard'); }} />}
        {open && <ReasonDialog title="Reopen this incident" text="The incident returns to the open list, and its steps can be corrected again." label="Reopen incident" path={`/incidents/${i.id}/reopen`} done="Incident reopened" onClose={() => setOpen(false)} />}
      </Stage>
    );
  }
  return (
    <Stage step="close" d={d} main={main} dirty={u.form.dirty}>
      {u.draft && <Editor d={d} draft={u.draft} form={u.form} />}
      {!u.draft && sent.length > 0 && <div className="sent"><h3>Final customer update</h3><SentList d={d} list={sent} /></div>}
      <div className="sent"><h3>Before closing</h3>
        <ul className="ticks">{d.checks.map((c: any) => <li key={c.label} className={c.ok ? 'ok' : ''}><span className="sr">{c.ok ? 'Done: ' : 'Not done: '}</span>{c.label}</li>)}</ul></div>
      {d.actions.some((a: any) => !a.done_at) && <Tasks d={d} plain />}
    </Stage>
  );
}
