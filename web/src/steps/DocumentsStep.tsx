import { Check, FileWarning } from 'lucide-react';
import { useState } from 'react';
import { api, useHub } from '../api';
import { DOCS, NOT_REVIEWED } from '../../../shared/rules.js';
import { isOrdered, liveRequests, openQuotes } from '../../../shared/flow.js';
import { can } from '../../../shared/permissions.js';
import { Confirm } from '../FormDialog';
import { Dialog, Do, Field } from '../ui';
import { ReasonDialog } from './ReportStep';
import { Stage, at, usePart } from './Stage';

type DocKey = keyof typeof DOCS;
const ready = (r: any) => r.quote.blocks.every((b: string) => b === NOT_REVIEWED);

/** Step 4: a reviewer checks the papers before anybody may approve the supplier. */
export function DocumentsStep({ d }: { d: any }) {
  const { state, run } = useHub();
  const role = state.user.role;
  const flagged = Boolean(d.incident.needs.documents);
  const { part, tabs, release } = usePart(d, (p) => (isOrdered(p) ? flagged : !openQuotes(d, p).some((r: any) => !r.quote.blocks.length)));
  // Once a supplier has the order, only its papers matter.
  const rows = (isOrdered(part) ? liveRequests(d, part).filter((r: any) => r.quote?.status === 'approved') : openQuotes(d, part).filter((r: any) => r.quote.status === 'confirmed'))
    .sort((a: any, b: any) => Number(ready(b)) - Number(ready(a)) || a.quote.lead_minutes - b.quote.lead_minutes);
  const [picked, setPicked] = useState<number[]>();
  const [upload, setUpload] = useState<any>();
  const [reject, setReject] = useState<any>();
  const [drop, setDrop] = useState<any>();
  const todo = rows.filter((r: any) => !r.quote.docs_reviewed_at);
  const chosen = (picked ?? todo.filter(ready).map((r: any) => r.id)).filter((id: number) => todo.some((r: any) => r.id === id));
  const over = ['closed', 'cancelled'].includes(d.incident.status) || part.status === 'received';
  const may = can(role, 'reviewDocs') && !over;
  const lacking = rows.filter((r: any) => part.required_docs.some((k: string) => !r.quote.docs.includes(k)));
  const passed = rows.some((r: any) => !r.quote.blocks.length);
  const askFor = (list: any[]) => run(async () => { for (const r of list) await api('POST', `/requests/${r.id}/ask-documents`); return {}; }, 'The documents have arrived');
  const idle = passed && !chosen.length && !(flagged && isOrdered(part) && todo.length);
  const bin = (x: any, r: any) => can(role, 'addDocument') && !over && <button type="button" className="link small" aria-label={`Delete ${x.filename} from ${r.supplier}`} onClick={() => setDrop(x)}>Delete</button>;
  const none = !passed && !todo.some(ready);

  return (
    <Stage step="documents" d={d}
      main={{
        label: idle ? 'Next' : 'Mark as reviewed and continue', perm: 'reviewDocs', done: idle ? undefined : 'Review recorded',
        check: () => [
          !idle && !chosen.length && { field: 'include', text: lacking.length ? 'Tick at least one supplier that you have reviewed. If its documents are missing, ask for them first.' : 'Tick at least one supplier that you have reviewed.' },
          !idle && isOrdered(part) && lacking.length > 0 && { text: 'The approved supplier still misses a document. Ask for it first.' },
        ],
        work: async () => { if (!idle) await api('POST', at(`/parts/${part.id}/review`, d), { quote_ids: rows.filter((r: any) => chosen.includes(r.id)).map((r: any) => r.quote.id) }); setPicked(undefined); release(); },
      }}
      more={can(role, 'requestDocs') && !over && lacking.length > 1 ? <Do kind="plain" work={() => askFor(lacking)}>Ask for all missing documents</Do> : null}>
      {tabs}
      <p><b>{part.quantity} × {part.description}</b> <span className="mono">{part.part_number}</span>. Open each document, then tick the suppliers whose papers you have checked.</p>
      {none && rows.length > 0 && <p className="again"><b>No quote can be approved yet.</b> Ask for the missing documents, or ask more suppliers in the Quotes step.</p>}
      <ul className="papers">
        {rows.map((r: any) => {
          const other = r.quote.blocks.filter((b: string) => b !== NOT_REVIEWED && !b.endsWith('is missing'));
          return (
            <li key={r.id}>
              {r.quote.docs_reviewed_at ? <span className="yes" title={`Reviewed by ${r.quote.docs_reviewed_by}`}><Check className="tick" aria-hidden="true" /><span className="sr">Reviewed</span></span>
                : <input type="checkbox" name="include" aria-label={`Reviewed: ${r.supplier}`} disabled={!may || !r.quote.docs.length} checked={chosen.includes(r.id)} onChange={(e) => setPicked(e.target.checked ? [...chosen, r.id] : chosen.filter((x: number) => x !== r.id))} />}
              <div><b>{r.supplier}</b><small>{r.quote.docs_reviewed_at ? `Reviewed by ${r.quote.docs_reviewed_by}` : r.quote.status === 'approved' ? 'Approved supplier' : `${r.quote.condition}, from ${r.quote.location}`}</small>{other.map((b: string) => <em key={b}>{b}</em>)}</div>
              <div className="papers-files">
                {part.required_docs.map((k: DocKey) => {
                  const file = r.documents.findLast((x: any) => x.kind === k && !x.rejected_reason);
                  const bad = r.documents.findLast((x: any) => x.kind === k && x.rejected_reason);
                  if (!file) return <span key={k} className="late" title={bad?.rejected_reason}><FileWarning aria-hidden="true" />{DOCS[k]} {bad ? 'rejected' : 'missing'}{bad && may && <Do kind="link small" aria-label={`Take back the rejection of the ${DOCS[k].toLowerCase()} from ${r.supplier}`} work={() => run(() => api('POST', `/documents/${bad.id}/restore`), 'Rejection taken back')}>Take back</Do>}{bad?.uploaded && bin(bad, r)}</span>;
                  return <span key={k}><a href={`/api/documents/${file.id}`} target="_blank" rel="noreferrer">{DOCS[k]}</a>{may && <button type="button" className="link small" aria-label={`Reject the ${DOCS[k].toLowerCase()} from ${r.supplier}`} onClick={() => setReject({ ...file, supplier: r.supplier })}>Reject</button>}{file.uploaded && bin(file, r)}</span>;
                })}
                {r.documents.filter((x: any) => x.kind === 'other').map((x: any) => <span key={x.id}><a href={`/api/documents/${x.id}`} target="_blank" rel="noreferrer">{x.filename}</a>{x.uploaded && bin(x, r)}</span>)}
              </div>
              <div className="papers-acts">
                {lacking.includes(r) && can(role, 'requestDocs') && !over && <Do work={() => askFor([r])}>Ask for it</Do>}
                {can(role, 'addDocument') && !over && <button type="button" className="plain" onClick={() => setUpload(r)}>Upload</button>}
              </div>
            </li>
          );
        })}
      </ul>
      {upload && <Upload request={upload} onClose={() => setUpload(undefined)} />}
      {drop && <Confirm title="Delete this file" text={`${drop.filename} is deleted for good. If it was needed, the supplier has to be reviewed again.`} label="Delete file" done="File deleted" onClose={() => setDrop(undefined)} work={() => api('DELETE', `/documents/${drop.id}`)} />}
      {reject && <ReasonDialog title={`Reject the ${DOCS[reject.kind as DocKey].toLowerCase()}`} text={`${reject.supplier} will count as missing this document until a new one arrives.`} label="Reject the document" danger path={`/documents/${reject.id}/reject`} done="Document rejected" onClose={() => setReject(undefined)} />}
    </Stage>
  );
}

function Upload({ request, onClose }: { request: any; onClose: () => void }) {
  const { run, say } = useHub();
  const [kind, setKind] = useState('trace');
  const [file, setFile] = useState<File>();
  return (
    <Dialog title={`Add a document from ${request.supplier}`} onClose={onClose}>
      <Field label="Type"><select value={kind} onChange={(e) => setKind(e.target.value)}>{Object.entries(DOCS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}<option value="other">Other</option></select></Field>
      <Field label="File" hint="PDF, PNG or JPEG, up to 5 MB. Use sample files only, not real records."><input type="file" accept="application/pdf,image/png,image/jpeg" onChange={(e) => setFile(e.target.files?.[0])} /></Field>
      <Do kind="solid" work={async () => {
        if (!file) return say('Choose a file first', true);
        if (file.size > 5 * 1024 * 1024) return say('The file is larger than 5 MB', true);
        if (await run(() => api('POST', `/requests/${request.id}/documents?${new URLSearchParams({ kind, filename: file.name.slice(-120) })}`, file), 'Document added')) onClose();
      }}>Add document</Do>
    </Dialog>
  );
}
