import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { best, bring, call, current, desk, draftOf, get, live, ok, quoted, refused, seedDice, steps } from './desk.js';
import { PERMISSIONS, can } from '../../shared/permissions.js';
import { FLOW } from '../../shared/flow.js';
import { approvalBlocks, rankQuotes, suggestUrgency } from '../../shared/rules.js';
import { SUPPLIERS, replyEmail, supplierReplies } from '../src/samples.js';
import { parseReply } from '../src/parse.js';

test('one person takes a report through all nine steps', async () => {
  const [report] = (await ok('lead', 'GET', '/reports')).filter((r) => r.station === 'Dallas');
  const read = await ok('lead', 'POST', '/ai/note', { text: report.body, report_id: report.id });
  assert.equal(read.registration, 'N0472R');
  assert.ok(read.summary.every((l) => l.verified), 'every statement quotes the note');
  const { id } = await ok('lead', 'POST', '/incidents', {
    registration: read.registration, station: read.station, fault: read.fault, passengers: read.passengers, next_flight: read.next_flight,
    next_flight_at: new Date(Date.now() + 3 * 3_600_000).toISOString(), note: report.body, report_id: report.id,
    part_number: read.part_number, part_description: read.part_description, quantity: 1,
  });
  assert.ok(!(await ok('lead', 'GET', '/reports')).some((r) => r.id === report.id), 'the report has left the inbox');

  const seen = [];
  const see = async (expected) => {
    const d = await get(id);
    assert.equal(current(d), expected);
    assert.equal(d.next.step, expected);
    assert.ok(can('lead', { report: 'editIncident', part: 'confirmPart', quotes: 'sendRequests', documents: 'reviewDocs', decision: 'decideQuote', update: 'approveUpdate', delivery: 'trackDelivery', release: 'recordRelease', close: 'closeIncident' }[expected]));
    seen.push(expected);
    return d;
  };
  let d = await see('part');
  assert.equal(d.incident.urgency, 'critical');
  assert.deepEqual(d.missing.map((m) => m.label), ['Station contact']);
  const part = d.parts[0].id;
  await ok('lead', 'POST', `/parts/${part}/confirm`, { part_number: 'SYN-4471-02', description: 'Bleed air valve', quantity: 1, condition: 'Overhauled' });
  d = await see('quotes');
  await ok('lead', 'POST', `/parts/${part}/requests`, { supplier_ids: SUPPLIERS.map((s) => s.id) });
  d = await see('quotes');
  assert.equal(live(d).length, 14);
  assert.ok(live(d).every((r) => ['replied', 'declined'].includes(r.status)), 'every supplier has answered at once');
  assert.ok(new Set(quoted(d).map((r) => r.quote.price_cents)).size > 5, 'the quotes differ');
  await ok('lead', 'POST', `/parts/${part}/accept-quotes`);
  d = await see('documents');
  await ok('lead', 'POST', `/parts/${part}/review`, { quote_ids: quoted(d).filter((r) => r.quote.docs.length).map((r) => r.quote.id) });
  d = await see('decision');
  await ok('lead', 'POST', `/quotes/${best(d).quote.id}/approve`, { reason: 'Best option' });
  d = await see('update');
  assert.ok(d.incident.part_eta);
  await ok('lead', 'POST', `/updates/${draftOf(d).id}/approve`);
  await see('delivery');
  await ok('lead', 'POST', `/parts/${part}/dispatch`, { carrier: 'Blue Mesa Freight', tracking: 'T-1' });
  const planned = (await get(id)).incident.rts_eta;
  await ok('lead', 'POST', `/parts/${part}/arrive`);
  assert.ok((await get(id)).incident.rts_eta < planned, 'an early arrival brings the return to service forward');
  await ok('lead', 'POST', `/parts/${part}/undo-delivery`);
  assert.equal((await get(id)).incident.rts_eta, planned, 'taking the arrival back restores the plan');
  await ok('lead', 'POST', `/parts/${part}/arrive`);
  await ok('lead', 'POST', `/parts/${part}/receive`);
  await see('release');
  await ok('lead', 'POST', `/incidents/${id}/release`, { reference: 'SYN-REL-9' });
  d = await see('close');
  await refused(409, /Final customer update/, 'lead', 'POST', `/incidents/${id}/close`);
  await ok('lead', 'POST', `/updates/${draftOf(d).id}/approve`);
  await ok('lead', 'POST', `/incidents/${id}/close`);
  d = await get(id);
  assert.equal(d.incident.status, 'closed');
  assert.ok(Object.values(steps(d)).every((s) => s === 'done'));
  assert.deepEqual([...new Set(['report', ...seen])], FLOW.map((s) => s.key));
  // The lead holds three roles, and the history says in which one they acted.
  const roles = Object.fromEntries(d.events.filter((e) => e.actor_kind === 'person').map((e) => [e.type, e.actor_role]));
  assert.equal(roles.opened, 'coordinator');
  assert.equal(roles.document, 'reviewer');
  assert.equal(roles.approved, 'manager');
  const ids = new Set([...d.messages.map((m) => `m${m.id}`), ...d.events.map((e) => `e${e.id}`)]);
  assert.ok(d.updates.flatMap((u) => u.lines).every((l) => l.refs.length && l.refs.every((r) => ids.has(r))), 'updates cite real records');
});

test('supplier replies vary, are read back exactly, and always leave a usable option', () => {
  const incident = { registration: 'N0472R', station: 'Dallas' };
  let declined = 0, missing = 0;
  for (let n = 1; n <= 400; n += 1) {
    seedDice(n * 7919);
    const part = { part_number: `SYN-${1000 + n}-02`, quantity: 1, condition: ['New', 'Overhauled', 'Serviceable'][n % 3], required_docs: n % 2 ? ['release', 'trace', 'conformance'] : ['release'] };
    const replies = supplierReplies(SUPPLIERS.slice(0, 1 + (n % 14)), part);
    const usable = replies.filter((r) => {
      if (r.declined) { declined += 1; return false; }
      if (r.missing) missing += 1;
      const v = parseReply(replyEmail(r, part, incident).body);
      assert.deepEqual([v.part_number, v.price, v.lead_hours, v.condition, v.location, v.shipping_risk, v.valid_hours, v.documents_attached],
        [r.part_number, r.price, r.lead, r.condition, r.supplier.city, r.risk, r.valid, r.docs]);
      return !approvalBlocks({ ...v, docs: r.docs, docs_reviewed_at: 1, valid_until: Date.now() + 1e7 }, part, Date.now()).length;
    });
    assert.ok(usable.length, `draw ${n} has no usable option`);
  }
  assert.ok(declined > 50 && missing > 50, 'some suppliers decline and some miss a document');
  seedDice(7);
});

test('the front page example keeps its scores', () => {
  const [t, c, h] = rankQuotes(SUPPLIERS.slice(0, 3).map((s) => ({ id: s.id, lead_minutes: s.profile.lead, price_cents: s.profile.price * 100, shipping_risk: s.profile.risk, docs: s.profile.docs })), ['release', 'trace', 'conformance'], { time: 40, documents: 30, shipping: 15, price: 15 });
  assert.deepEqual([t, c, h].map((q) => [q.id, q.total.toFixed(1)]), [[3, '80.6'], [2, '80.1'], [1, '78.0']]);
});

test('every permission in the table is enforced for every account', async () => {
  const d = await bring('decision');
  const { id } = d.incident;
  const [part, request, quote] = [d.parts[0].id, live(d)[0].id, quoted(d)[0].quote.id];
  // The target is wrong or the state refuses it, so an account that may do this gets something other than 403.
  const calls = {
    createIncident: ['POST', '/reports/99999/dismiss'], editIncident: ['PATCH', `/incidents/${id}`, {}], closeIncident: ['POST', `/incidents/${id}/close`], cancelIncident: ['POST', '/incidents/99999/cancel', { reason: 'x' }], deleteIncident: ['DELETE', '/incidents/99999'], manageSuppliers: ['DELETE', '/suppliers/99999'], manageUsers: ['DELETE', '/users/99999'],
    reopenIncident: ['POST', `/incidents/${id}/reopen`, { reason: 'x' }], addPart: ['DELETE', '/parts/99999'], confirmPart: ['POST', '/parts/99999/confirm', { part_number: 'SYN-1000-01', description: 'x', quantity: 1 }],
    sendRequests: ['POST', '/parts/99999/requests', { supplier_ids: [1] }], confirmQuote: ['POST', '/parts/99999/accept-quotes'], requestDocs: ['POST', '/requests/99999/ask-documents'], reviewDocs: ['POST', '/documents/99999/reject', { reason: 'x' }],
    decideQuote: ['POST', '/quotes/99999/approve', { reason: 'x' }], withdrawOrder: ['POST', `/parts/${part}/withdraw`, { reason: 'x' }], manageDesk: ['PUT', '/settings/second-person', { on: false }],
    draftUpdate: ['POST', '/incidents/99999/updates'], approveUpdate: ['POST', '/updates/99999/approve'], trackDelivery: ['POST', `/parts/${part}/arrive`], receivePart: ['POST', `/parts/${part}/receive`],
    reportProblem: ['POST', `/parts/${part}/problem`, { kind: 'damaged', detail: 'x' }], recordRelease: ['POST', `/incidents/${id}/release`, { reference: 'x' }], manageActions: ['POST', '/actions/99999/done'], summarize: ['POST', '/incidents/99999/summary'], view: ['GET', '/reports'],
  };
  assert.ok(request && quote);
  assert.deepEqual(Object.keys(PERMISSIONS).filter((k) => !calls[k]), ['addDocument']); // covered by the upload test
  for (const [key, [method, url, body]] of Object.entries(calls)) {
    const answers = await Promise.all(['lead', 'coordinator', 'reviewer', 'manager', 'viewer'].map(async (role) => [role, await call(role, method, url, body)]));
    for (const [role, r] of answers) assert.equal(r.status === 403, !can(role, key), `${key} as ${role}: ${r.status} ${r.body.error}`);
  }
  assert.ok(can('lead', 'decideQuote') && !can('coordinator', 'decideQuote') && !can('viewer', 'createIncident'));
});

test('a second person can be required for the approval', async () => {
  const d = await bring('decision');
  const { id: quote } = best(d).quote;
  await ok('manager', 'PUT', '/settings/second-person', { on: true });
  await refused(409, /different person/, 'lead', 'POST', `/quotes/${quote}/approve`, { reason: 'x' });
  await ok('manager', 'POST', `/quotes/${quote}/approve`, { reason: 'x' });
  await ok('manager', 'PUT', '/settings/second-person', { on: false });
});

test('uploads are checked, stored and reset the document review', async () => {
  const d = await bring('decision');
  const r = best(d);
  const url = `/requests/${r.id}/documents?kind=other&filename=note.pdf`;
  assert.equal((await call('viewer', 'POST', url, '%PDF-1.4 x', 'application/pdf')).status, 403);
  await refused(400, /PDF, PNG or JPEG/, 'reviewer', 'POST', url, '<script>', 'application/pdf');
  await ok('reviewer', 'POST', url, '%PDF-1.4 x', 'application/pdf');
  const after = live(await get(d.incident.id)).find((x) => x.id === r.id);
  assert.equal(after.quote.docs_reviewed_at, null);
  const file = await call('viewer', 'GET', `/documents/${after.documents.at(-1).id}`);
  assert.equal(Buffer.from(file.body).toString(), '%PDF-1.4 x');
  assert.match(file.headers.get('content-security-policy'), /sandbox/);
  for (const path of [`/documents/${after.documents[0].id}`, `/incidents/${d.incident.id}/report.pdf`]) {
    assert.equal(Buffer.from((await call('viewer', 'GET', path)).body).subarray(0, 4).toString(), '%PDF');
  }
});

test('sign-in, validation and the history are guarded', async () => {
  assert.equal((await call('nobody', 'GET', '/incidents')).status, 401);
  assert.equal((await call('nobody', 'POST', '/auth/login', { email: 'lead@redbud.example', password: 'wrong' })).status, 401);
  assert.equal((await call('nobody', 'POST', '/auth/login', { email: 'lead@redbud.example', password: 'redbud-aog-2027' })).status, 200);
  await refused(400, /start with N0/, 'coordinator', 'POST', '/incidents', { registration: 'N123AB', station: 'x', fault: 'x' });
  await refused(409, /already has an open incident/, 'coordinator', 'POST', '/incidents', { registration: 'N0618K', station: 'x', fault: 'x' });
  await refused(400, /future/, 'coordinator', 'POST', '/incidents', { registration: 'N0111X', station: 'x', fault: 'x', grounded_at: new Date(Date.now() + 1e7).toISOString() });
  await refused(400, /add up to 100/, 'manager', 'PUT', '/settings/weights', { time: 50, documents: 30, shipping: 15, price: 15 });
  await assert.rejects(desk.db.query(`update aog.audit_events set title = 'x'`), /cannot be changed/);
});

test('urgency rules', () => {
  const now = '2027-01-12T12:00:00Z';
  assert.equal(suggestUrgency({ next_flight_at: '2027-01-12T17:00:00Z', passengers: 10 }, now).level, 'critical');
  assert.equal(suggestUrgency({ next_flight_at: '2027-01-13T10:00:00Z', passengers: 10 }, now).level, 'high');
  assert.equal(suggestUrgency({ next_flight_at: null, passengers: 100 }, now).level, 'critical');
  assert.equal(suggestUrgency({ next_flight_at: null, passengers: null }, now).level, 'standard');
});

test('the sample data stands at different steps, and every step names a role that may do it', async () => {
  const open = await ok('viewer', 'GET', '/incidents');
  const samples = Object.fromEntries(open.filter((i) => !i.registration.endsWith('T') || i.registration === 'N0255T').map((i) => [i.registration, i.next.step]));
  for (const [reg, step] of [['N0831W', 'part'], ['N0618K', 'quotes'], ['N0390H', 'decision'], ['N0255T', 'delivery']]) assert.equal(samples[reg], step);
  const closed = (await ok('viewer', 'GET', '/summary')).history.filter((h) => h.status === 'closed');
  assert.ok(closed.length >= 8);
  const d = await get(closed.at(-1).id);
  assert.ok(Object.values(steps(d)).every((s) => s === 'done'));
  assert.deepEqual(d.events.map((e) => e.at), d.events.map((e) => e.at).sort(), 'the history is in order');
});

test('saved data is still there after a restart, and two copies cannot share it', async () => {
  const { openDb } = await import('../src/db.js');
  const { insert } = await import('../src/db.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aog-'));
  let db = await openDb({ url: '', dir });
  assert.equal(db.kind, 'file');
  await insert(db.query, 'suppliers', SUPPLIERS[0]);
  await db.close();
  db = await openDb({ url: '', dir });
  assert.equal((await db.query('select name from aog.suppliers'))[0].name, SUPPLIERS[0].name);
  await db.close();
  fs.writeFileSync(path.join(dir, 'in-use'), String(process.ppid));
  await assert.rejects(openDb({ url: '', dir }), /in use by another copy/);
  fs.rmSync(dir, { recursive: true, force: true });
});
