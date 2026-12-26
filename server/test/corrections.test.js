import test from 'node:test';
import assert from 'node:assert/strict';
import { best, bring, call, current, draftOf, flagged, get, live, ok, quoted, refused, steps } from './desk.js';
import { partImpact, quoteImpact, reportImpact } from '../../shared/impact.js';

const HOUR = 3_600_000;
const soon = (h) => new Date(Date.now() + h * HOUR).toISOString();
const partBody = (p, changes) => ({ part_number: p.part_number, description: p.description, quantity: p.quantity, condition: p.condition, required_docs: p.required_docs, ...changes });
const quoteBody = (q, changes) => ({ part_number: q.part_number, price: q.price_cents / 100, lead_hours: q.lead_minutes / 60, condition: q.condition, location: q.location, shipping_risk: q.shipping_risk, shipping_note: q.shipping_note, ...changes });
const approvedOf = (d) => live(d).find((r) => r.quote?.status === 'approved');
const logged = (d, match) => d.events.some((e) => match.test(`${e.title} ${e.detail ?? ''}`));

test('aircraft: shows everywhere, and an unsent update is written again', async () => {
  let d = await bring('update');
  const { id } = d.incident;
  assert.ok(reportImpact(d, { registration: 'N0777A' }).redraft);
  await ok('coordinator', 'PATCH', `/incidents/${id}`, { registration: 'N0777A' });
  d = await get(id);
  assert.match(draftOf(d).subject, /N0777A/);
  assert.equal(d.updates.filter((u) => u.status === 'draft').length, 1);
  assert.ok((await ok('viewer', 'GET', '/parts')).some((p) => p.registration === 'N0777A'));
  assert.ok(logged(d, /registration: N09\d+T to N0777A/));
});

test('fault: a corrected update is drafted when the customer has already been told', async () => {
  let d = await bring('delivery');
  const { id } = d.incident;
  assert.ok(reportImpact(d, { fault: 'Other fault' }).sent);
  await ok('coordinator', 'PATCH', `/incidents/${id}`, { fault: 'Other fault' });
  d = await get(id);
  assert.equal(draftOf(d).kind, 'correction');
  assert.ok(draftOf(d).lines.some((l) => /Other fault/.test(l.text)));
  assert.equal(current(d), 'update');
  await ok('manager', 'POST', `/updates/${draftOf(d).id}/approve`);
  assert.equal(current(await get(id)), 'delivery');
});

test('an update that a person has edited is not replaced, only flagged', async () => {
  let d = await bring('update');
  await ok('manager', 'PATCH', `/updates/${draftOf(d).id}`, { subject: 'My own text', lines: ['Written by hand.'] });
  await ok('coordinator', 'PATCH', `/incidents/${d.incident.id}`, { fault: 'Other fault' });
  d = await get(d.incident.id);
  assert.equal(draftOf(d).subject, 'My own text');
  assert.deepEqual(flagged(d), ['update']);
});

test('station: the suppliers are asked again', async () => {
  let d = await bring('documents');
  const { id } = d.incident;
  const old = live(d).map((r) => r.id);
  assert.equal(reportImpact(d, { station: 'Boise' }).requote.length, 1);
  await ok('coordinator', 'PATCH', `/incidents/${id}`, { station: 'Boise' });
  d = await get(id);
  assert.ok(old.every((x) => d.requests.find((r) => r.id === x).outdated_at));
  assert.ok(d.messages.at(-1).body.includes('aircraft in Boise') || d.messages.at(-1).body.includes('cannot help'));
  assert.equal(current(d), 'quotes');
  assert.match(d.steps.find((s) => s.key === 'quotes').reason, /station/i);
});

test('flight and passengers: the urgency is suggested again', async () => {
  let d = await bring('part');
  const { id } = d.incident;
  assert.equal(d.incident.urgency, 'high');
  await ok('coordinator', 'PATCH', `/incidents/${id}`, { passengers: 140 });
  d = await get(id);
  assert.equal(d.suggested.level, 'critical');
  assert.deepEqual(flagged(d), ['report']);
  assert.equal(current(d), 'report');
  await ok('coordinator', 'PATCH', `/incidents/${id}`, { urgency: 'critical' });
  d = await get(id);
  assert.deepEqual(flagged(d), []);
  assert.equal(current(d), 'part');
  await ok('coordinator', 'PATCH', `/incidents/${id}`, { passengers: 145 });
  assert.deepEqual(flagged(await get(id)), [], 'no question when the suggestion stays the same');
});

test('part: old quotes are out of date, new ones are requested, and four steps are checked again', async () => {
  let d = await bring('decision');
  const { id } = d.incident;
  const [part] = d.parts;
  assert.ok(partImpact(d, part, { part_number: 'SYN-2000-02' }).requote);
  await ok('coordinator', 'PATCH', `/parts/${part.id}`, partBody(part, { part_number: 'SYN-2000-02' }));
  d = await get(id);
  assert.deepEqual(flagged(d), ['documents', 'part', 'quotes']);
  assert.equal(current(d), 'part');
  assert.ok(quoted(d).length && quoted(d).every((r) => r.quote.part_number.startsWith('SYN-2000-02') && r.quote.status === 'received'));
  await ok('reviewer', 'POST', `/parts/${part.id}/confirm`, partBody(d.parts[0]));
  d = await get(id);
  assert.equal(current(d), 'quotes');
  await ok('coordinator', 'POST', `/parts/${part.id}/accept-quotes`);
  d = await get(id);
  assert.equal(current(d), 'documents');
  await ok('reviewer', 'POST', `/parts/${part.id}/review`, { quote_ids: quoted(d).filter((r) => r.quote.docs.length).map((r) => r.quote.id) });
  d = await get(id);
  assert.equal(current(d), 'decision');
  assert.deepEqual(flagged(d), []);
  assert.ok(logged(d, /part number: SYN-1000-01 to SYN-2000-02/));
});

test('part: a placed order is cancelled only when the duty manager confirms it', async () => {
  let d = await bring('delivery');
  const { id } = d.incident;
  const [part] = d.parts;
  const url = `/parts/${part.id}`;
  await refused(409, /duty manager/, 'coordinator', 'PATCH', url, partBody(part, { quantity: 2 }));
  assert.equal((await refused(409, /Confirm that first/, 'lead', 'PATCH', url, partBody(part, { quantity: 2 }))).code, 'order');
  assert.equal((await get(id)).parts[0].quantity, 1, 'nothing changed');
  await ok('lead', 'PATCH', url, partBody(part, { quantity: 2, cancel_order: true }));
  d = await get(id);
  assert.equal(d.parts[0].quantity, 2);
  assert.equal(d.incident.part_eta, null);
  assert.equal(approvedOf(d), undefined);
  assert.deepEqual(flagged(d), ['decision', 'documents', 'part', 'quotes', 'update']);
  await ok('lead', 'POST', `${url}/confirm`, partBody(d.parts[0]));
  await ok('lead', 'POST', `${url}/accept-quotes`);
  d = await get(id);
  await ok('lead', 'POST', `${url}/review`, { quote_ids: quoted(d).filter((r) => r.quote.docs.length).map((r) => r.quote.id) });
  d = await get(id);
  await ok('lead', 'POST', `/quotes/${best(d).quote.id}/approve`, { reason: 'Again' });
  d = await get(id);
  assert.equal(current(d), 'update');
  await ok('lead', 'POST', `/updates/${draftOf(d).id}/approve`);
  d = await get(id);
  assert.equal(current(d), 'delivery');
  assert.deepEqual(flagged(d), []);
});

test('quote: an open one is ranked again, an approved one must be confirmed again', async () => {
  let d = await bring('decision');
  const { id } = d.incident;
  let r = best(d);
  await ok('coordinator', 'POST', `/requests/${r.id}/quote`, quoteBody(r.quote, { price: 99 }));
  d = await get(id);
  assert.equal(live(d).find((x) => x.id === r.id).quote.price_cents, 9900);
  assert.deepEqual(flagged(d), []);
  await ok('manager', 'POST', `/quotes/${r.quote.id}/approve`, { reason: 'ok' });
  d = await get(id);
  await ok('manager', 'POST', `/updates/${draftOf(d).id}/approve`);
  d = await get(id);
  r = approvedOf(d);
  assert.ok(quoteImpact(d, r, { lead_minutes: r.quote.lead_minutes + 300 }).moved);
  const eta = Date.parse(d.incident.part_eta);
  await ok('coordinator', 'POST', `/requests/${r.id}/quote`, quoteBody(r.quote, { lead_hours: r.quote.lead_minutes / 60 + 5 }));
  d = await get(id);
  assert.equal(Date.parse(d.incident.part_eta) - eta, 5 * HOUR);
  assert.equal(Date.parse(d.incident.rts_eta) - Date.parse(d.incident.part_eta), 4 * HOUR);
  assert.deepEqual(flagged(d), ['decision']);
  assert.equal(draftOf(d).kind, 'delay');
  assert.equal(d.approvals[0].snapshot.price_cents, 9900, 'the earlier approval keeps the figures it was based on');
  await ok('manager', 'POST', `/quotes/${r.quote.id}/approve`, { reason: 'Still the best' });
  d = await get(id);
  assert.deepEqual(flagged(d), []);
  assert.equal(d.parts[0].status, 'ordered');
});

test('document: a rejected one blocks the option, and reopens an approval', async () => {
  let d = await bring('update');
  const { id } = d.incident;
  const r = approvedOf(d);
  await ok('reviewer', 'POST', `/documents/${r.documents[0].id}/reject`, { reason: 'Unreadable' });
  d = await get(id);
  assert.deepEqual(flagged(d), ['decision', 'documents']);
  assert.ok(approvedOf(d).quote.blocks.some((b) => /missing/.test(b)));
  const part = d.parts[0].id;
  await ok('reviewer', 'POST', `/parts/${part}/review`, { quote_ids: [r.quote.id] });
  assert.ok(flagged(await get(id)).includes('documents'), 'a review does not settle a missing document');
  await ok('reviewer', 'POST', `/requests/${r.id}/ask-documents`);
  await refused(409, /not been reviewed/, 'manager', 'POST', `/quotes/${r.quote.id}/approve`, { reason: 'x' });
  await ok('reviewer', 'POST', `/parts/${part}/review`, { quote_ids: [r.quote.id] });
  await ok('manager', 'POST', `/quotes/${r.quote.id}/approve`, { reason: 'Settled' });
  assert.deepEqual(flagged(await get(id)), []);
});

test('weights: open rankings change, past approvals keep their score', async () => {
  const done = await bring('update');
  const before = done.approvals[0].snapshot;
  await ok('manager', 'PUT', '/settings/weights', { time: 10, documents: 10, shipping: 10, price: 70 });
  const d = await get(done.incident.id);
  assert.equal(d.weights.price, 70);
  assert.deepEqual(d.approvals[0].snapshot, before);
  assert.deepEqual(flagged(d), []);
  await ok('manager', 'PUT', '/settings/weights', { time: 40, documents: 30, shipping: 15, price: 15 });
});

test('arrival time: the return to service moves and a customer update is drafted', async () => {
  let d = await bring('delivery');
  const { id } = d.incident;
  const part = d.parts[0].id;
  await ok('coordinator', 'POST', `/parts/${part}/dispatch`, { carrier: 'Road', tracking: 'T-2' });
  const eta = soon(50);
  await refused(400, /future/, 'coordinator', 'POST', `/parts/${part}/eta`, { eta: soon(-1), reason: 'x' });
  await ok('coordinator', 'POST', `/parts/${part}/eta`, { eta, reason: 'Missed the connection' });
  d = await get(id);
  assert.equal(Date.parse(d.incident.part_eta), Date.parse(eta));
  assert.equal(Date.parse(d.incident.rts_eta), Date.parse(eta) + 4 * HOUR);
  assert.equal(draftOf(d).kind, 'delay');
  assert.equal(current(d), 'update');
  assert.equal(d.steps.find((s) => s.key === 'delivery').first, undefined, 'the arrival can still be recorded');
  await ok('coordinator', 'POST', `/parts/${part}/arrive`);
  await ok('coordinator', 'POST', `/parts/${part}/undo-delivery`);
  assert.equal((await get(id)).parts[0].status, 'dispatched');
});

test('release reference: the old value stays in the history', async () => {
  let d = await bring('final');
  const { id } = d.incident;
  await ok('reviewer', 'POST', `/incidents/${id}/release`, { reference: 'SYN-REL-2' });
  d = await get(id);
  assert.equal(d.incident.release_ref, 'SYN-REL-2');
  assert.ok(logged(d, /SYN-REL-1 to SYN-REL-2/));
  assert.deepEqual(flagged(d), []);
  await ok('reviewer', 'POST', `/incidents/${id}/undo-release`, { reason: 'Wrong aircraft' });
  d = await get(id);
  assert.equal(current(d), 'release');
  assert.equal(draftOf(d), undefined);
});

test('a closed incident is read-only until the duty manager reopens it', async () => {
  let d = await bring('closed');
  const { id } = d.incident;
  await refused(409, /can reopen/, 'coordinator', 'PATCH', `/incidents/${id}`, { fault: 'x' });
  assert.equal((await call('coordinator', 'POST', `/incidents/${id}/reopen`, { reason: 'x' })).status, 403);
  await ok('manager', 'POST', `/incidents/${id}/reopen`, { reason: 'Wrong reference' });
  d = await get(id);
  assert.equal(current(d), 'close');
  assert.match(d.steps.at(-1).reason, /Wrong reference/);
  await ok('reviewer', 'POST', `/incidents/${id}/release`, { reference: 'SYN-REL-3' });
  await ok('coordinator', 'POST', `/incidents/${id}/close`);
  assert.equal((await get(id)).incident.status, 'closed');
});

test('two people editing: the second is told, and nothing is overwritten', async () => {
  const d = await bring('part');
  const { id, version } = d.incident;
  const first = await ok('coordinator', 'PATCH', `/incidents/${id}?v=${version}`, { contact: 'First' });
  assert.equal(first.version, version + 1);
  assert.equal((await refused(409, /Someone else changed/, 'lead', 'PATCH', `/incidents/${id}?v=${version}`, { contact: 'Second' })).code, 'conflict');
  assert.equal((await get(id)).incident.contact, 'First');
  await ok('lead', 'PATCH', `/incidents/${id}?v=${version + 1}`, { contact: 'Second' });
});

test('problems: a damaged part goes back to the decision, missing papers go back to the documents', async () => {
  let d = await bring('check');
  let { id } = d.incident;
  let part = d.parts[0].id;
  await ok('reviewer', 'POST', `/parts/${part}/problem`, { kind: 'damaged', detail: 'Bent flange' });
  d = await get(id);
  assert.equal(current(d), 'decision');
  assert.match(d.steps.find((s) => s.key === 'decision').reason, /Bent flange/);
  assert.match(d.parts[0].problem, /damaged/);
  assert.ok(best(d), 'the other suppliers are still open');
  await ok('manager', 'POST', `/quotes/${best(d).quote.id}/approve`, { reason: 'Second choice' });
  assert.equal((await get(id)).parts[0].problem, null);

  d = await bring('check');
  ({ id } = d.incident);
  part = d.parts[0].id;
  await ok('coordinator', 'POST', `/parts/${part}/problem`, { kind: 'documents', detail: 'No trace statement in the box', docs: ['trace'] });
  d = await get(id);
  assert.equal(current(d), 'documents');
  assert.ok(d.actions.some((a) => !a.done_at && /documents/.test(a.title)));
  await refused(409, /Settle the documents/, 'reviewer', 'POST', `/parts/${part}/receive`);
  const r = approvedOf(d);
  await ok('coordinator', 'POST', `/requests/${r.id}/ask-documents`);
  await ok('reviewer', 'POST', `/parts/${part}/review`, { quote_ids: [r.quote.id] });
  await ok('reviewer', 'POST', `/parts/${part}/receive`);
  d = await get(id);
  assert.equal(current(d), 'release');
  assert.equal(d.parts[0].problem, null);
});

test('an order can be cancelled, another supplier chosen, and an incident cancelled', async () => {
  let d = await bring('delivery');
  const { id } = d.incident;
  await ok('manager', 'POST', `/parts/${d.parts[0].id}/withdraw`, { reason: 'Supplier sold it' });
  d = await get(id);
  assert.equal(current(d), 'decision');
  assert.equal(d.incident.part_eta, null);
  await ok('manager', 'POST', `/incidents/${id}/cancel`, { reason: 'Swapped the aircraft' });
  d = await get(id);
  assert.equal(d.incident.status, 'cancelled');
  assert.ok(d.actions.every((a) => a.done_at));
  assert.equal(draftOf(d), undefined);
  assert.ok(!Object.values(steps(d)).includes('current'));
});
