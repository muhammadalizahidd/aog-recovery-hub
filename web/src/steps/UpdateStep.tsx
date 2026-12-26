import { api, useHub } from '../api';
import { can } from '../../../shared/permissions.js';
import { when } from '../format';
import { useForm, type Form } from '../form';
import { Do, Field, Mode } from '../ui';
import { Sources } from '../File';
import { Stage, at } from './Stage';

type Draft = { subject: string; body: string };
const linesOf = (body: string) => body.split(/\n+/).map((l) => l.trim()).filter(Boolean);
const KIND: Record<string, string> = { status: 'Progress', delay: 'Delay', correction: 'Correction', final: 'Back in service' };

export function useDraft(d: any, final: boolean) {
  const draft = d.updates.find((u: any) => u.status === 'draft' && (u.kind === 'final') === final);
  const form = useForm<Draft>(`${d.incident.id}:update:${draft?.id ?? 0}`, { subject: draft?.subject ?? '', body: draft?.lines.map((l: any) => l.text).join('\n\n') ?? '' });
  const save = async () => {
    if (form.dirty) await api('PATCH', at(`/updates/${draft.id}`, d), { subject: form.v.subject, lines: linesOf(form.v.body) });
  };
  const send = async () => {
    await save();
    await api('POST', `/updates/${draft.id}/approve`);
    form.clear();
  };
  const check = () => [!form.v.subject.trim() && { field: 'subject', text: 'Enter a subject.' }, !linesOf(form.v.body).length && { field: 'body', text: 'Write the message.' }];
  return { draft, form, save, send, check };
}

/** The message, ready to edit, with the records that each unchanged sentence rests on. */
export function Editor({ d, draft, form }: { d: any; draft: any; form: Form<Draft> }) {
  const { state, run } = useHub();
  const texts = linesOf(form.v.body);
  const cited = draft.lines.filter((l: any) => texts.includes(l.text) && l.refs.length);
  return (
    <div className="editor">
      <fieldset className="bare stackup" disabled={!can(state.user.role, 'draftUpdate')}>
        <Field label="Subject"><input {...form.set('subject')} /></Field>
        <Field label="Message, one statement per line"><textarea rows={8} {...form.set('body')} /></Field>
      </fieldset>
      <p className="quiet">{KIND[draft.kind]} update <Mode mode={draft.ai_mode} /></p>
      {cited.length > 0 && <details><summary>Where these statements come from</summary><Sources d={d} lines={cited} /></details>}
      {can(state.user.role, 'draftUpdate') && <Do kind="plain" work={() => run(async () => { await api('DELETE', `/updates/${draft.id}`); form.clear(); }, 'Draft discarded')}>Discard this draft</Do>}
      <p className="fine">Recorded as sent. Email is not connected, so nothing leaves this app.</p>
    </div>
  );
}

/** Step 6: the customer hears what happens, in words that the duty manager approved. */
export function UpdateStep({ d }: { d: any }) {
  const { state, run } = useHub();
  const u = useDraft(d, false);
  const i = d.incident;
  const over = ['closed', 'cancelled'].includes(i.status);
  const sent = d.updates.filter((x: any) => x.status === 'sent').reverse();
  const sends = can(state.user.role, 'approveUpdate');
  const write = async () => { await api('POST', `/incidents/${i.id}/updates`); };
  const passed = d.steps.find((s: any) => s.key === 'update').state === 'done' && !u.draft;
  const main = u.draft
    ? sends ? { label: 'Send update and continue', perm: 'approveUpdate' as const, check: u.check, work: u.send, done: 'Update sent' }
      : u.form.dirty ? { label: 'Save the draft', perm: 'draftUpdate' as const, check: u.check, work: async () => { await u.save(); u.form.clear(); }, stay: true, done: 'Draft saved' } : null
    : passed ? { label: 'Next', perm: 'approveUpdate' as const, work: async () => {} }
      : { label: 'Write the update', perm: 'draftUpdate' as const, work: write, stay: true, done: 'Draft ready' };
  return (
    <Stage step="update" d={d} main={main} dirty={u.form.dirty}
      more={!u.draft && passed && !over && !i.released_at && can(state.user.role, 'draftUpdate') ? <Do kind="plain" work={() => run(write, 'Draft ready')}>Write another update</Do> : null}>
      {u.draft && !over && <Editor d={d} draft={u.draft} form={u.form} />}
      {!u.draft && !sent.length && <p>No message has been written yet.</p>}
      {sent.length > 0 && <div className="sent"><h3>Already sent</h3><SentList d={d} list={sent} /></div>}
    </Stage>
  );
}

export const SentList = ({ d, list }: { d: any; list: any[] }) => (
  <ul className="lines">{list.map((u) => (
    <li key={u.id}><details><summary>{u.subject}</summary>{u.lines.map((l: any, n: number) => <p key={n}>{l.text}</p>)}<small>Approved by {u.approved_by}</small></details><span className="quiet">{when(u.approved_at, d.now)}</span></li>
  ))}</ul>
);
