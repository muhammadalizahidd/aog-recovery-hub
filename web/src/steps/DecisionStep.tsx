import { useState } from 'react';
import { api, useHub, type Weights } from '../api';
import { FACTORS, rankQuotes } from '../../../shared/rules.js';
import { isOrdered, liveRequests, openQuotes } from '../../../shared/flow.js';
import { can } from '../../../shared/permissions.js';
import { hours, money, when } from '../format';
import { useForm } from '../form';
import { useSlide } from '../slide';
import { Do, Field, Guard, Mode } from '../ui';
import { RISK, QuoteDialog } from './QuotesStep';
import { ReasonDialog } from './ReportStep';
import { Stage, at, usePart } from './Stage';

type Factor = keyof typeof FACTORS;
const KEYS = Object.keys(FACTORS) as Factor[];

/** Step 5: ranked options. The rules advise, the duty manager decides. */
export function DecisionStep({ d }: { d: any }) {
  const { state, run } = useHub();
  const role = state.user.role;
  const flagged = Boolean(d.incident.needs.decision);
  const { part, tabs, release } = usePart(d, (p) => !isOrdered(p) || flagged);
  const [preview, setPreview] = useState<Weights>();
  const [all, setAll] = useState(false);
  const [picked, setPicked] = useState<number>();
  const [ask, setAsk] = useState<{ kind: 'reject' | 'withdraw' | 'open'; r: any }>();
  const weights = preview ?? d.weights;
  const mine = liveRequests(d, part).find((r: any) => r.quote?.status === 'approved');
  const rows = [...openQuotes(d, part).filter((r: any) => r.quote.status === 'confirmed'), ...(mine ? [mine] : [])];
  const ranked = rankQuotes(rows.map((r: any) => ({ ...r.quote, request: r })), part.required_docs, weights).map((q: any, n: number) => ({ ...q, rank: n + 1 })) as any[];
  const good = ranked.filter((q) => !q.blocks.length || q === mine);
  const held = ranked.filter((q) => q.blocks.length);
  const ordered = isOrdered(part);
  const refused = liveRequests(d, part).filter((r: any) => r.quote?.status === 'rejected');
  const pick = ranked.find((q) => q.id === (mine?.quote.id ?? picked)) ?? good[0];
  const shown = all || good.length <= 5 ? good : good.filter((q, n) => n < 4 || q === pick);
  const list = useSlide<HTMLUListElement>(shown.map((q) => q.id).join());
  const over = ['closed', 'cancelled'].includes(d.incident.status);
  const decides = can(role, 'decideQuote') && !over;
  const again = ordered && flagged;
  const f = useForm(`${d.incident.id}:decision:${part.id}`, { reason: '' });
  const suggestion = pick ? `Ranked ${pick.rank} of ${ranked.length}: ${hours(pick.lead_minutes)} to the aircraft, ${money(pick.price_cents)}, documents complete.` : '';
  const reason = f.v.reason || suggestion;
  const approval = mine && d.approvals.findLast((a: any) => a.quote_id === mine.quote.id && a.decision === 'approved');
  const why = d.ai.find((a: any) => a.kind === 'explain' && a.output.part_id === part.id);
  const barred = !ordered && d.second_person && [part.confirmed_by, pick?.docs_reviewed_by].includes(state.user.name);

  const main = ordered && !again ? { label: 'Next', perm: 'decideQuote' as const, work: async () => {} } : {
    label: pick ? `${again ? 'Confirm' : 'Approve'} ${pick.request.supplier} and continue` : 'Approve and continue', perm: 'decideQuote' as const, done: pick && `${pick.request.supplier} ${again ? 'confirmed' : 'approved'}`,
    check: () => [
      !pick && { text: 'No option can be approved yet. The reasons are listed below.' },
      pick?.blocks.length > 0 && { text: `${pick.request.supplier} cannot be approved: ${pick.blocks.join('. ')}.` },
      barred && { text: 'You checked this part or its documents. A different person must approve the supplier.' },
    ],
    work: async () => { await api('POST', at(`/quotes/${pick.id}/approve`, d), { reason }); f.clear(); setPicked(undefined); release(); },
  };
  const row = (q: any) => {
    const on = pick?.id === q.id;
    return (
      <li key={q.id} data-id={q.id} className={on ? 'on' : ''}>
        <label>
          <input type="radio" name="option" checked={on} disabled={ordered || !decides || q.blocks.length > 0} onChange={() => setPicked(q.id)} />
          <b className="points">{q.total.toFixed(1)}</b>
          <span className="who-is"><b>{q.request.supplier}</b><small>{ordered && q.id === mine?.quote.id ? 'Approved' : q.rank === 1 ? 'Best score' : `Rank ${q.rank}`}. {q.condition}, from {q.location}</small></span>
          <span className="figures"><span><b>{hours(q.lead_minutes)}</b><small>to the aircraft</small></span><span><b>{money(q.price_cents)}</b><small>price</small></span><span><b>{RISK[q.shipping_risk]}</b><small>shipping risk</small></span></span>
          <span className="made-of" aria-hidden="true">{KEYS.map((k) => <i key={k} className={k} style={{ width: `${q.points[k]}%` }} />)}</span>
        </label>
        {q.blocks.length > 0 && <p className="late">{q.blocks.join('. ')}.</p>}
        {on && (
          <div className="option-more">
            <dl>{KEYS.map((k) => <div key={k}><dt><i className={k} />{FACTORS[k]}</dt><dd>{q.points[k].toFixed(1)} of {weights[k]}</dd></div>)}</dl>
            <p className="quiet">{q.shipping_note}. Valid until {when(q.valid_until, d.now)}.</p>
            <div className="row"><button type="button" onClick={() => setAsk({ kind: 'open', r: q.request })}>Quote and message</button>
              {decides && !ordered && <button type="button" onClick={() => setAsk({ kind: 'reject', r: q.request })}>Reject</button>}</div>
          </div>
        )}
      </li>
    );
  };
  return (
    <Stage step="decision" d={d} main={main} dirty={f.dirty}
      more={ordered && ['ordered', 'dispatched', 'arrived'].includes(part.status) && can(role, 'withdrawOrder') && !over ? <button type="button" className="plain" onClick={() => setAsk({ kind: 'withdraw', r: mine })}>Cancel the order</button> : null}>
      {tabs}
      {part.problem && !ordered && <p className="again"><b>Problem with the last delivery.</b> {part.problem}</p>}
      {approval && <p className="settled"><b>{approval.snapshot.supplier}</b> was approved by {approval.decided_by} at {when(approval.decided_at, d.now)} with a score of {approval.snapshot.score}. {approval.reason}</p>}
      {!ranked.length && <p>No quote is open. Ask more suppliers in the Quotes step.</p>}
      <ul className="choices" ref={list}>{shown.map(row)}</ul>
      {good.length > 5 && <button type="button" onClick={() => setAll(!all)}>{all ? 'Show the best options only' : `Show all ${good.length} options`}</button>}
      {decides && (!ordered || again) && pick && <Field label="Reason, kept in the history"><textarea rows={2} maxLength={500} name="reason" value={reason} onChange={(e) => f.change({ reason: e.target.value })} /></Field>}
      {held.length > 0 && !ordered && <details open={!good.length}><summary>{held.length} cannot be approved</summary><ul className="choices">{held.map(row)}</ul></details>}
      {refused.length > 0 && !ordered && (
        <details><summary>{refused.length} rejected</summary><ul className="lines">{refused.map((r: any) => <li key={r.id}><span><b>{r.supplier}</b><br /><small>{hours(r.quote.lead_minutes)}, {money(r.quote.price_cents)}</small></span>{decides && <Do aria-label={`Take back the rejection of ${r.supplier}`} work={() => run(() => api('POST', `/quotes/${r.quote.id}/restore`), 'Rejection taken back')}>Take back</Do>}</li>)}</ul></details>
      )}
      {ranked.length > 1 && (
        <details><summary>How the score works</summary>
          <WeightPanel saved={d.weights} value={weights} onChange={setPreview} />
          <div className="reading">
            {why && <p>{why.output.text} <Mode mode={why.mode} /></p>}
            {can(role, 'summarize') && !over && <Do work={() => run(() => api('POST', `/parts/${part.id}/explain`))}>{why ? 'Explain again' : 'Explain this order'}</Do>}
            <p className="fine">Fixed rules calculate the score. AI only explains it.</p>
          </div>
        </details>
      )}
      {ask?.kind === 'open' && <QuoteDialog d={d} request={ask.r} part={part} onClose={() => setAsk(undefined)} />}
      {ask?.kind === 'reject' && <ReasonDialog title={`Reject ${ask.r.supplier}`} text="The quote leaves the list. The rejection stays in the history." label="Reject this supplier" danger path={`/quotes/${ask.r.quote.id}/reject`} done="Supplier rejected" onClose={() => setAsk(undefined)} />}
      {ask?.kind === 'withdraw' && <ReasonDialog title={`Cancel the order with ${ask.r?.supplier}`} text="The delivery time is cleared and an unsent customer update is dropped. The other quotes stay open, so you can choose again." label="Cancel the order" danger path={`/parts/${part.id}/withdraw`} done="Order cancelled" onClose={() => setAsk(undefined)} />}
    </Stage>
  );
}

function WeightPanel({ saved, value, onChange }: { saved: Weights; value: Weights; onChange: (w?: Weights) => void }) {
  const { state, run } = useHub();
  const changed = KEYS.some((f) => saved[f] !== value[f]);
  // Moving one weight shares the difference among the others, so the total stays at 100.
  const move = (f: Factor, to: number) => {
    const others = KEYS.filter((k) => k !== f);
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
    <div className="weights">
      <p className="quiet">Move a weight to see how the order changes. Saving applies it to every open choice. Past approvals keep their score.</p>
      <div>
        {KEYS.map((f) => (
          <label key={f}><span>{FACTORS[f]}</span><span>{value[f]}%</span>
            <input type="range" aria-label={FACTORS[f]} min="0" max="100" step="5" value={value[f]} style={{ '--v': `${value[f]}%` } as React.CSSProperties} onChange={(e) => move(f, Number(e.target.value))} /></label>
        ))}
      </div>
      {changed && (
        <div className="row">
          <Guard perm="manageDesk"><Do kind="solid" work={async () => { if (await run(() => api('PUT', '/settings/weights', value), 'Weights saved')) onChange(undefined); }}>Save weights</Do></Guard>
          <button type="button" onClick={() => onChange(undefined)}>Undo changes</button>
        </div>
      )}
      {can(state.user.role, 'manageDesk') && (
        <label className="switch"><input type="checkbox" checked={state.second_person} onChange={(e) => { const on = e.target.checked; run(() => api('PUT', '/settings/second-person', { on }), on ? 'A second person must now approve' : 'Setting changed'); }} />
          <span>Require a different person to approve<small>Whoever checked the part or its documents then cannot approve the supplier.</small></span></label>
      )}
    </div>
  );
}
