import { useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { api, useHub } from '../api';
import { DOCS, FACTORS, rankQuotes } from '../../../shared/rules.js';
import { can } from '../../../shared/permissions.js';
import { hours, money, when } from '../format';
import { Dialog, Autofill, Do, Field, Guard, Locked, Mode } from '../ui';
import { REASONS } from '../samples';

type Factor = keyof typeof FACTORS;
type Weights = Record<Factor, number>;
const FACTOR_KEYS = Object.keys(FACTORS) as Factor[];

export function Suppliers({ d }: { d: any }) {
  const [preview, setPreview] = useState<Weights>();
  const weights = preview ?? d.weights;
  const parts = d.parts.filter((p: any) => d.requests.some((r: any) => r.part_id === p.id));
  if (!parts.length) return <p className="lead">No quotes yet. {d.parts.length ? <Link to={`/parts?part=${d.parts[0].id}`}>Request quotes</Link> : 'Add a part first.'}</p>;
  return (
    <>
      {parts.map((p: any) => <PartOptions key={p.id} d={d} part={p} weights={weights} />)}
      {d.requests.some((r: any) => r.quote) && <WeightPanel saved={d.weights} value={weights} onChange={setPreview} />}
    </>
  );
}

function PartOptions({ d, part, weights }: { d: any; part: any; weights: Weights }) {
  const { state, run } = useHub();
  const role = state.user.role;
  const requests = d.requests.filter((r: any) => r.part_id === part.id);
  const unread = requests.filter((r: any) => r.status === 'replied' && !r.quote && part.status !== 'received');
  const live = requests.filter((r: any) => ['confirmed', 'approved'].includes(r.quote?.status));
  const out = requests.filter((r: any) => ['rejected', 'withdrawn'].includes(r.quote?.status));
  const waiting = requests.filter((r: any) => r.status !== 'replied');
  const ranked = rankQuotes(live.map((r: any) => ({ ...r.quote, request: r })), part.required_docs, weights) as any[];
  const why = d.ai.find((a: any) => a.kind === 'explain' && a.output.part_id === part.id);
  const lanes = useSlide(ranked.map((r) => r.id).join());

  return (
    <section className="compare">
      <h2>{part.quantity} × {part.description} <span className="mono">{part.part_number}</span></h2>
      {waiting.length > 0 && (
        <p className="quiet">{waiting.map((r: any, n: number) => (
          <span key={r.id} className={r.status === 'overdue' ? 'late' : ''}>{n > 0 && ' '}{r.supplier}: {r.status === 'overdue' ? 'no reply, overdue.' : `reply due ${when(r.deadline_at, d.now)}.`}</span>
        ))}</p>
      )}
      {unread.map((r: any) => <Reader key={r.id} d={d} request={r} />)}
      {ranked.length > 0 && <p className="lead">A higher score is better. It adds up delivery time, documents, shipping risk and price. The score advises. The duty manager decides.</p>}
      {ranked.length > 0 && (
        <div className="options" ref={lanes}>
          {ranked.map((q, n) => <Option key={q.id} q={q} rank={n + 1} d={d} part={part} weights={weights} />)}
        </div>
      )}
      {ranked.length > 1 && (
        <div className="reading">
          <h3>Why this order {why && <Mode mode={why.mode} />}</h3>
          {why && <p>{why.output.text}</p>}
          {role !== 'viewer' && <Do work={() => run(() => api('POST', `/parts/${part.id}/explain`))}>{why ? 'Explain again' : 'Explain the ranking'}</Do>}
          <p className="fine">Fixed rules calculate the score. AI only explains it.</p>
        </div>
      )}
      {out.length > 0 && <p className="quiet">{out.map((r: any) => `${r.supplier}: ${r.quote.status}.`).join(' ')}</p>}
    </section>
  );
}

/** Slide columns to their new place when the ranking changes. */
function useSlide(order: string) {
  const ref = useRef<HTMLDivElement>(null);
  const was = useRef(new Map<string, DOMRect>());
  useLayoutEffect(() => {
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const seen = new Map<string, DOMRect>();
    for (const el of ref.current?.children ?? []) {
      const key = (el as HTMLElement).dataset.id!;
      const box = el.getBoundingClientRect();
      const old = was.current.get(key);
      seen.set(key, box);
      if (old && !still && Math.abs(old.left - box.left) > 4) {
        el.animate([{ transform: `translateX(${old.left - box.left}px)` }, { transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.2,.8,.2,1)' });
      }
    }
    was.current = seen;
  }, [order]);
  return ref;
}

function Option({ q, rank, d, part, weights }: { q: any; rank: number; d: any; part: any; weights: Weights }) {
  const { state, run } = useHub();
  const [asking, setAsking] = useState<'approve' | 'reject' | 'withdraw' | 'edit' | 'mail' | null>(null);
  const [reason, setReason] = useState('');
  const role = state.user.role;
  const r = q.request;
  const mails = d.messages.filter((m: any) => m.request_id === r.id && m.kind === 'supplier');
  const missing = part.required_docs.filter((k: string) => !q.docs.includes(k));
  const chosen = q.status === 'approved';
  const deciding = part.status === 'quoted' && !chosen;
  const raw: Record<Factor, string> = {
    time: hours(q.lead_minutes), documents: `${part.required_docs.length - missing.length} of ${part.required_docs.length}`,
    shipping: q.shipping_risk[0].toUpperCase() + q.shipping_risk.slice(1), price: money(q.price_cents),
  };
  const top = Math.max(...FACTOR_KEYS.map((f) => weights[f]), 1);
  const approval = chosen && d.approvals.findLast((a: any) => a.quote_id === q.id && a.decision === 'approved');
  const decide = async () => {
    const path = asking === 'withdraw' ? `/parts/${part.id}/withdraw` : `/quotes/${q.id}/${asking}`;
    if (await run(() => api('POST', path, { reason }), asking === 'approve' ? `${r.supplier} approved` : 'Recorded')) setAsking(null);
  };

  return (
    <article className="option" data-id={q.id} aria-label={r.supplier}>
      <header>
        <p className="score"><b>{q.total.toFixed(1)}</b><span>out of 100<br />{chosen ? 'Approved' : rank === 1 ? 'Best score' : `Rank ${rank}`}</span></p>
        <h3>{r.supplier}</h3>
        <p className="quiet">{q.location}, {q.condition.toLowerCase()}. Valid until {when(q.valid_until, d.now)}</p>
      </header>
      <dl className="factors">
        {FACTOR_KEYS.map((f) => (
          <div key={f}>
            <dt>{FACTORS[f]}</dt><dd>{raw[f]}</dd>
            <i><b style={{ width: `${(q.points[f] / top) * 100}%` }} /></i>
            <small>{q.points[f].toFixed(1)} of {weights[f]}</small>
          </div>
        ))}
      </dl>
      <div className="docs">
        {part.required_docs.map((k: keyof typeof DOCS) => {
          const file = r.documents.findLast((x: any) => x.kind === k);
          return file ? <a key={k} href={`/api/documents/${file.id}`} target="_blank" rel="noreferrer">{DOCS[k]}</a> : <span key={k} className="late">{DOCS[k]}: missing</span>;
        })}
        {r.documents.filter((x: any) => x.kind === 'other').map((x: any) => <a key={x.id} href={`/api/documents/${x.id}`} target="_blank" rel="noreferrer">{x.filename}</a>)}
        <button type="button" className="link" onClick={() => setAsking('mail')}>Original message</button>
        <p className="quiet">{q.shipping_note}</p>
      </div>
      <div className="gate">
        {deciding && q.blocks.length > 0 && <div className="hold"><i aria-hidden="true" /><p><b>Cannot be approved yet.</b> {q.blocks.join('. ')}.</p></div>}
        {approval && <p><b>{approval.decided_by}</b> approved this at {when(approval.decided_at, d.now)}, score {approval.snapshot.score}. {approval.reason}</p>}
        {deciding && (
          <>
            {can(role, 'decideQuote') ? (
              <div className="row">
                <button type="button" className="solid" data-auto="approve" disabled={q.blocks.length > 0} onClick={() => setAsking('approve')}>Approve</button>
                <button type="button" onClick={() => setAsking('reject')}>Reject</button>
              </div>
            ) : <Locked perm="decideQuote" />}
            {q.docs_reviewed_at ? <p className="quiet">Documents reviewed by {q.docs_reviewed_by}.</p>
              : <Guard perm="reviewDocs"><Do data-auto={`review-${q.id}`} kind={missing.length ? '' : 'solid'} work={() => run(() => api('POST', `/quotes/${q.id}/review`), 'Review recorded')}>I have reviewed the documents</Do></Guard>}
            <div className="row">
              {can(role, 'requestDocs') && missing.length > 0 && <Do data-auto="ask-documents" disabled={r.asked} work={() => run(() => api('POST', `/requests/${r.id}/ask-documents`), 'Request sent (simulated)')}>{r.asked ? 'Asked, waiting' : 'Ask for the missing document'}</Do>}
              {can(role, 'confirmQuote') && <button type="button" onClick={() => setAsking('edit')}>Correct values</button>}
              {can(role, 'addDocument') && <Upload request={r} />}
            </div>
          </>
        )}
        {chosen && can(role, 'withdrawOrder') && ['ordered', 'dispatched'].includes(part.status) && <div className="row"><button type="button" onClick={() => setAsking('withdraw')}>Order fell through</button></div>}
      </div>
      {asking === 'mail' && <Dialog title={`Messages from ${r.supplier}`} onClose={() => setAsking(null)}>{mails.map((m: any) => <div key={m.id} className="mail"><b>{m.subject}</b><p>{m.body}</p></div>)}</Dialog>}
      {asking === 'edit' && (
        <Dialog title={`Correct ${r.supplier}`} onClose={() => setAsking(null)}>
          <QuoteForm request={r} label="Save values" onDone={() => setAsking(null)} start={{
            part_number: q.part_number, price: q.price_cents / 100, lead_hours: q.lead_minutes / 60, condition: q.condition, location: q.location,
            shipping_risk: q.shipping_risk, shipping_note: q.shipping_note, valid_hours: (Date.parse(q.valid_until) - Date.parse(r.replied_at)) / 3_600_000,
          }} />
        </Dialog>
      )}
      {asking && ['approve', 'reject', 'withdraw'].includes(asking) && (
        <Dialog title={{ approve: `Approve ${r.supplier}`, reject: `Reject ${r.supplier}`, withdraw: 'The order fell through' }[asking as 'approve']} onClose={() => setAsking(null)}>
          {asking === 'approve' && <p>{money(q.price_cents)} for {part.quantity} × {part.part_number}. It should reach the aircraft {hours(q.lead_minutes)} after approval.</p>}
          {asking === 'withdraw' && <p>The part goes back to sourcing, and the delivery time is cleared.</p>}
          <Field label="Reason, kept in the record"><textarea data-auto="reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          <div className="row">
          <Do data-auto="decide" kind={asking === 'approve' ? 'solid' : 'danger'} disabled={!reason.trim()} work={decide}>{{ approve: 'Approve this supplier', reject: 'Reject this supplier', withdraw: 'Return to sourcing' }[asking as 'approve']}</Do>
          <Autofill auto="fill-reason" disabled={Boolean(reason)} fill={() => setReason(REASONS[asking as 'approve'])} />
          </div>
        </Dialog>
      )}
    </article>
  );
}

function Upload({ request }: { request: any }) {
  const { run, say } = useHub();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState('trace');
  const [file, setFile] = useState<File>();
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>Add a document</button>
      {open && (
        <Dialog title={`Add a document from ${request.supplier}`} onClose={() => setOpen(false)}>
          <Field label="Type"><select value={kind} onChange={(e) => setKind(e.target.value)}>{Object.entries(DOCS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}<option value="other">Other</option></select></Field>
          <Field label="File" hint="PDF, PNG or JPEG, up to 5 MB. Use sample files only, not real records."><input type="file" accept="application/pdf,image/png,image/jpeg" onChange={(e) => setFile(e.target.files?.[0])} /></Field>
          <Do kind="solid" disabled={!file} work={async () => {
            if (file!.size > 5 * 1024 * 1024) return say('The file is larger than 5 MB', true);
            if (await run(() => api('POST', `/requests/${request.id}/documents?${new URLSearchParams({ kind, filename: file!.name.slice(-120) })}`, file), 'Document added')) setOpen(false);
          }}>Add document</Do>
        </Dialog>
      )}
    </>
  );
}

/** The supplier's email beside the values read from it. */
function Reader({ d, request }: { d: any; request: any }) {
  const { state, run } = useHub();
  const mail = d.messages.find((m: any) => m.request_id === request.id && m.kind === 'supplier');
  const read = d.ai.find((a: any) => a.kind === 'extract' && a.message_id === mail.id);
  return (
    <div className="reader">
      <div className="mail"><b>{request.supplier}</b><p>{mail.body}</p></div>
      <div>
        <h3>Quote details {read && <Mode mode={read.mode} />}</h3>
        {!can(state.user.role, 'confirmQuote') ? <Locked perm="confirmQuote" change />
          : read ? <QuoteForm key={read.id} request={request} start={read.output} label="Confirm quote" />
            : <><p className="quiet">Read the values out of the message, then check them against it.</p><Do data-auto={`read-${request.id}`} kind="solid" work={() => run(() => api('POST', `/requests/${request.id}/extract`))}>Read this reply</Do></>}
      </div>
    </div>
  );
}

function QuoteForm({ request, start, label, onDone }: { request: any; start: any; label: string; onDone?: () => void }) {
  const { run } = useHub();
  const [v, setV] = useState<Record<string, string>>(() => Object.fromEntries(['part_number', 'price', 'lead_hours', 'condition', 'location', 'shipping_risk', 'shipping_note', 'valid_hours'].map((k) => [k, start[k] == null ? '' : String(start[k])])));
  const set = (k: string) => ({ value: v[k], onChange: (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value }) });
  const ready = Object.entries(v).every(([k, x]) => k === 'shipping_note' || x.trim());
  return (
    <div className={`grid${onDone ? '' : ' filled'}`}>
      <Field label="Part number" flag={!v.part_number}><input className="mono" {...set('part_number')} /></Field>
      <Field label="Price, USD" flag={!v.price}><input type="number" min="1" step="any" {...set('price')} /></Field>
      <Field label="Hours to aircraft" flag={!v.lead_hours}><input type="number" min="0.1" step="any" {...set('lead_hours')} /></Field>
      <Field label="Valid for, hours" flag={!v.valid_hours}><input type="number" min="0.1" step="any" {...set('valid_hours')} /></Field>
      <Field label="Location" flag={!v.location}><input {...set('location')} /></Field>
      <Field label="Condition" flag={!v.condition}><input {...set('condition')} /></Field>
      <Field label="Shipping risk" flag={!v.shipping_risk}><select {...set('shipping_risk')}><option value="" disabled>Choose</option><option value="low">Low, direct</option><option value="medium">Medium</option><option value="high">High, tight connection</option></select></Field>
      <Field label="Route"><input {...set('shipping_note')} /></Field>
      <div className="wide"><Do data-auto={`confirm-${request.id}`} kind="solid" disabled={!ready} work={async () => {
        const body = { ...v, price: Number(v.price), lead_hours: Number(v.lead_hours), valid_hours: Number(v.valid_hours) };
        if (await run(() => api('POST', `/requests/${request.id}/quote`, body), `${request.supplier} confirmed`)) onDone?.();
      }}>{label}</Do></div>
    </div>
  );
}

function WeightPanel({ saved, value, onChange }: { saved: Weights; value: Weights; onChange: (w?: Weights) => void }) {
  const { run } = useHub();
  const changed = FACTOR_KEYS.some((f) => saved[f] !== value[f]);
  // Moving one weight shares the difference among the others, so the total stays at 100.
  const move = (f: Factor, to: number) => {
    const others = FACTOR_KEYS.filter((k) => k !== f);
    const rest = 100 - to;
    const sum = others.reduce((a, k) => a + value[k], 0);
    const next = { ...value, [f]: to };
    let left = rest;
    others.forEach((k, n) => {
      next[k] = n === others.length - 1 ? left : Math.min(left, Math.round(sum ? (value[k] / sum) * rest : rest / others.length));
      left -= next[k];
    });
    onChange(next);
  };
  return (
    <section className="weights">
      <h2>What counts most in the score</h2>
      <p className="quiet">Anyone can move a weight to see how the scores change. Saving applies it to every incident.</p>
      <div>
        {FACTOR_KEYS.map((f) => (
          <label key={f}><span>{FACTORS[f]}</span><span>{value[f]}%</span>
            <input type="range" aria-label={FACTORS[f]} min="0" max="100" step="5" value={value[f]} style={{ '--v': `${value[f]}%` } as React.CSSProperties} onChange={(e) => move(f, Number(e.target.value))} /></label>
        ))}
      </div>
      {changed && (
        <div className="row">
          <Guard perm="saveWeights"><Do kind="solid" work={async () => { if (await run(() => api('PUT', '/settings/weights', value), 'Weights saved')) onChange(undefined); }}>Save weights</Do></Guard>
          <button type="button" onClick={() => onChange(undefined)}>Undo changes</button>
        </div>
      )}
    </section>
  );
}
