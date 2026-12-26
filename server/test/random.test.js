// Random use: people press anything at any time. Nothing may crash, and every incident must stay finishable.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bring, call, current, draftOf, get, live, ok } from './desk.js';

/** Repeatable, so that a failure can be repeated with the same seed. */
const dice = (seed) => () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const soon = (h) => new Date(Date.now() + h * 3_600_000).toISOString();

const MOVES = {
  station: (d, p, r) => ['PATCH', `/incidents/${d.incident.id}`, { station: r() < 0.5 ? 'Austin' : 'El Paso', cancel_order: true }],
  flight: (d, p, r) => ['PATCH', `/incidents/${d.incident.id}`, { next_flight_at: soon(1 + r() * 40), passengers: Math.floor(r() * 200) }],
  urgency: (d) => ['PATCH', `/incidents/${d.incident.id}`, { urgency: 'high' }],
  edit: (d, p, r) => ['PATCH', `/parts/${p.id}`, { part_number: p.part_number, description: p.description, quantity: 1 + Math.floor(r() * 4), cancel_order: true }],
  confirm: (d, p, r) => ['POST', `/parts/${p.id}/confirm`, { part_number: r() < 0.7 ? p.part_number : `SYN-10${Math.floor(r() * 90 + 10)}-01`, description: p.description, quantity: p.quantity, required_docs: r() < 0.5 ? ['release'] : ['release', 'trace'], cancel_order: true }],
  add: (d) => ['POST', `/incidents/${d.incident.id}/parts`, { part_number: 'SYN-7000-01', description: 'Extra', quantity: 1 }],
  drop: (d, p) => (d.parts.length > 1 ? ['DELETE', `/parts/${p.id}`] : null),
  ask: (d, p, r) => ['POST', `/parts/${p.id}/requests`, { supplier_ids: [1, 2, 3, 4, 5, 6].filter(() => r() < 0.6).concat(7) }],
  accept: (d, p) => ['POST', `/parts/${p.id}/accept-quotes`],
  out: (d, p, r, q) => q && ['DELETE', `/requests/${q.id}`],
  correct: (d, p, r, q) => q?.quote && ['POST', `/requests/${q.id}/quote`, { part_number: p.part_number, price: 100 + Math.floor(r() * 9000), lead_hours: 1 + Math.floor(r() * 30), condition: 'New', location: 'Omaha', shipping_risk: 'low' }],
  papers: (d, p, r, q) => q && ['POST', `/requests/${q.id}/ask-documents`],
  review: (d, p) => ['POST', `/parts/${p.id}/review`, { quote_ids: live(d).filter((x) => x.part_id === p.id && ['confirmed', 'approved'].includes(x.quote?.status) && x.quote.docs.length).map((x) => x.quote.id) }],
  refuseDoc: (d, p, r, q) => q?.documents[0] && ['POST', `/documents/${q.documents[0].id}/reject`, { reason: 'x' }],
  allowDoc: (d, p, r, q) => q?.documents[0] && ['POST', `/documents/${q.documents[0].id}/restore`],
  approve: (d, p) => { const b = live(d).find((x) => x.part_id === p.id && x.quote?.status === 'confirmed' && !x.quote.blocks.length); return b && ['POST', `/quotes/${b.quote.id}/approve`, { reason: 'x' }]; },
  reject: (d, p, r, q) => q?.quote && ['POST', `/quotes/${q.quote.id}/reject`, { reason: 'x' }],
  unreject: (d, p, r, q) => q?.quote && ['POST', `/quotes/${q.quote.id}/restore`],
  withdraw: (d, p) => ['POST', `/parts/${p.id}/withdraw`, { reason: 'x' }],
  send: (d) => draftOf(d) && ['POST', `/updates/${draftOf(d).id}/approve`],
  discard: (d) => draftOf(d) && ['DELETE', `/updates/${draftOf(d).id}`],
  draft: (d) => ['POST', `/incidents/${d.incident.id}/updates`],
  dispatch: (d, p) => ['POST', `/parts/${p.id}/dispatch`, { carrier: 'Road' }],
  eta: (d, p, r) => ['POST', `/parts/${p.id}/eta`, { eta: soon(1 + r() * 20), reason: 'x' }],
  arrive: (d, p) => ['POST', `/parts/${p.id}/arrive`],
  receive: (d, p) => ['POST', `/parts/${p.id}/receive`],
  undo: (d, p) => ['POST', `/parts/${p.id}/undo-delivery`],
  problem: (d, p, r) => ['POST', `/parts/${p.id}/problem`, { kind: ['wrong', 'damaged', 'documents'][Math.floor(r() * 3)], detail: 'x', docs: ['release'] }],
  release: (d) => ['POST', `/incidents/${d.incident.id}/release`, { reference: 'SYN-REL-5' }],
  unrelease: (d) => ['POST', `/incidents/${d.incident.id}/undo-release`, { reason: 'x' }],
  close: (d) => ['POST', `/incidents/${d.incident.id}/close`],
  reopen: (d) => ['POST', `/incidents/${d.incident.id}/reopen`, { reason: 'x' }],
  task: (d) => ['POST', `/incidents/${d.incident.id}/actions`, { title: 'x', owner_role: 'coordinator', due_minutes: 30 }],
  taskDone: (d) => { const a = d.actions.find((x) => !x.key && !x.done_at); return a && ['POST', `/actions/${a.id}/done`]; },
};

/** What the main button does on the step where the incident stands. */
async function mainButton(d) {
  const as = (...a) => ok('lead', ...a);
  const id = d.incident.id;
  const step = current(d);
  const ordered = (p) => ['ordered', 'dispatched', 'arrived', 'received'].includes(p.status);
  const of = (p, ...s) => live(d).filter((r) => r.part_id === p.id && s.includes(r.quote?.status) && new Date(r.quote.valid_until) > new Date());
  if (step === 'report') return as('PATCH', `/incidents/${id}`, { urgency: d.suggested.level });
  if (step === 'part') {
    const p = d.parts.find((x) => x.status === 'needed') ?? d.parts[0];
    return as('POST', `/parts/${p.id}/confirm`, { part_number: p.part_number, description: p.description, quantity: p.quantity, condition: p.condition, required_docs: p.required_docs });
  }
  if (step === 'quotes') {
    const p = d.parts.find((x) => !ordered(x) && (of(x, 'received').length || !of(x, 'confirmed').length)) ?? d.parts[0];
    if (ordered(p) || of(p, 'received', 'confirmed').length) return as('POST', `/parts/${p.id}/accept-quotes`);
    return as('POST', `/parts/${p.id}/requests`, { supplier_ids: [1, 2, 3, 4, 5, 6, 7, 8] });
  }
  if (step === 'documents') {
    const p = d.parts.find((x) => (ordered(x) ? d.incident.needs.documents : !of(x, 'confirmed').some((r) => !r.quote.blocks.length))) ?? d.parts[0];
    const rows = ordered(p) ? of(p, 'approved').concat(live(d).filter((r) => r.part_id === p.id && r.quote?.status === 'approved')).slice(0, 1) : of(p, 'confirmed');
    for (const r of rows) if (p.required_docs.some((k) => !r.quote.docs.includes(k))) await as('POST', `/requests/${r.id}/ask-documents`);
    const good = rows.filter((r) => r.quote.blocks.every((b) => /reviewed|is missing/.test(b)));
    if (!good.length) return as('POST', `/parts/${p.id}/requests`, { supplier_ids: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] }).then(() => as('POST', `/parts/${p.id}/accept-quotes`));
    return as('POST', `/parts/${p.id}/review`, { quote_ids: good.map((r) => r.quote.id) });
  }
  if (step === 'decision') {
    const p = d.parts.find((x) => !ordered(x)) ?? d.parts[0];
    const mine = live(d).find((r) => r.part_id === p.id && r.quote?.status === 'approved');
    if (mine?.quote.blocks.length) return as('POST', `/parts/${p.id}/withdraw`, { reason: 'The order no longer fits' });
    return as('POST', `/quotes/${(mine ?? of(p, 'confirmed').find((r) => !r.quote.blocks.length)).quote.id}/approve`, { reason: 'x' });
  }
  if (step === 'update' || (step === 'close' && (draftOf(d) || !d.checks.at(-1).ok))) return draftOf(d) ? as('POST', `/updates/${draftOf(d).id}/approve`) : as('POST', `/incidents/${id}/updates`);
  if (step === 'delivery') {
    const p = d.parts.find((x) => x.status !== 'received') ?? d.parts[0];
    return as('POST', `/parts/${p.id}/${{ ordered: 'dispatch', dispatched: 'arrive', arrived: 'receive' }[p.status]}`, p.status === 'ordered' ? { carrier: 'Road' } : undefined);
  }
  if (step === 'release') return as('POST', `/incidents/${id}/release`, { reference: 'SYN-REL-7' });
  const task = d.actions.find((a) => !a.done_at && !a.key);
  return task ? as('POST', `/actions/${task.id}/done`) : as('POST', `/incidents/${id}/close`);
}

for (const seed of [11, 29, 47, 83, 131, 197]) {
  test(`random use, seed ${seed}: no crash, and the incident can still be finished`, async () => {
    const r = dice(seed);
    const pick = (list) => list[Math.floor(r() * list.length)];
    const names = Object.keys(MOVES);
    let d = await bring(pick(['part', 'quotes', 'documents', 'decision', 'delivery', 'release']));
    const { id } = d.incident;
    const trail = [];
    let worked = 0;
    for (let n = 0; n < 60; n++) {
      // Every third move is the main button, so that the walk reaches the late steps too.
      const name = n % 3 === 2 ? 'main' : pick(names);
      if (name === 'main') {
        if (d.incident.status !== 'closed') { trail.push(`main:${current(d)}`); await mainButton(d).catch((e) => { throw new Error(`${e.message}\n${trail.slice(-12).join(' > ')}`); }); }
      } else {
        const p = pick(d.parts);
        const move = p && MOVES[name](d, p, r, pick(live(d).filter((x) => x.part_id === p.id)));
        if (!move) continue;
        const res = await call('lead', ...move);
        trail.push(`${name}:${res.status}`);
        assert.ok(res.status < 500 && ![400, 403].includes(res.status), `${name} gave ${res.status} ${JSON.stringify(res.body)}\n${trail.slice(-12).join(' > ')}`);
        if (res.status === 200) worked++;
      }
      d = await get(id);
      if (!['closed', 'cancelled'].includes(d.incident.status)) assert.ok(d.next.step && d.next.role, 'somebody is always next');
      assert.ok(d.requests.filter((x) => x.quote?.status === 'approved' && !x.outdated_at).length <= d.parts.length);
    }
    assert.ok(worked >= 5, `${worked} moves worked`);
    const walk = [];
    for (let n = 0; d.incident.status !== 'closed'; n++) {
      walk.push(current(d));
      assert.ok(n < 60, `stuck: ${walk.slice(-8).join(' > ')} ${JSON.stringify(d.incident.needs)} ${d.parts.map((p) => p.status)}\n${trail.slice(-12).join(' > ')}`);
      await mainButton(d);
      d = await get(id);
    }
  });
}
