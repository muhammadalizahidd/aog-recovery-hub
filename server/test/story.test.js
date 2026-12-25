import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
process.env.AI_MODE = 'off';
const { openDb } = await import('../src/db.js');
const { ensureSeeded } = await import('../src/seed.js');
const { createApp } = await import('../src/app.js');
const { EPOCH } = await import('../src/samples.js');
const { PERMISSIONS } = await import('../../shared/permissions.js');
const { FLOW, stepIndex } = await import('../../shared/flow.js');
const { rankQuotes, suggestUrgency } = await import('../../shared/rules.js');

// TEST_DATABASE_URL runs the same tests on a real server. It must be a throwaway database.
let db, server, base;
const cookies = {};
before(async () => {
  db = await openDb({ url: process.env.TEST_DATABASE_URL ?? '' });
  await ensureSeeded(db);
  server = createApp(db).listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}/api`;
  for (const role of ['coordinator', 'reviewer', 'manager', 'viewer']) {
    const r = await fetch(`${base}/auth/demo`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ role }) });
    cookies[role] = r.headers.get('set-cookie').split(';')[0];
  }
});
after(async () => {
  server.close();
  server.closeAllConnections();
  await db.close();
});

async function call(role, method, url, body) {
  const r = await fetch(base + url, { method, headers: { cookie: cookies[role] ?? '', 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
}
async function ok(...a) {
  const r = await call(...a);
  assert.equal(r.status, 200, `${a.slice(0, 3).join(' ')}: ${JSON.stringify(r.body)}`);
  return r.body;
}
const get = (id) => ok('viewer', 'GET', `/incidents/${id}`);
const chapter = (c) => ok('manager', 'POST', '/sim/chapter', { chapter: c });
const mark = async () => (new Date((await ok('viewer', 'GET', '/state')).now) - EPOCH) / 60000;
const next = (incident_id) => ok('coordinator', 'POST', '/sim/advance', { incident_id });

test('the Dallas story runs on the times in the PRD', async () => {
  await chapter('start');
  const { text } = await ok('coordinator', 'GET', '/ai/sample-note');
  const n = await ok('coordinator', 'POST', '/ai/note', { text });
  assert.equal(n.mode, 'sample');
  assert.ok(n.summary.every((l) => l.verified));
  const { id } = await ok('coordinator', 'POST', '/incidents', {
    registration: n.registration, station: n.station, fault: n.fault, passengers: n.passengers, next_flight: n.next_flight, next_flight_at: '2027-01-12T15:40:00Z', note: text,
    part_number: n.part_number, part_description: n.part_description, quantity: 1,
  });
  let d = await get(id);
  assert.equal(d.suggested.level, 'critical');
  assert.deepEqual(d.missing.map((m) => m.label), ['Station contact']);
  await ok('coordinator', 'POST', `/incidents/${id}/triage`, { urgency: 'critical' });
  assert.equal(await mark(), 10);

  const part = d.parts[0].id;
  assert.equal((await call('coordinator', 'POST', `/parts/${part}/requests`, { supplier_ids: [1], deadline_minutes: 120 })).status, 409, 'part is not confirmed');
  assert.equal((await call('coordinator', 'POST', `/parts/${part}/confirm`, { part_number: 'SYN-4471-02' })).status, 403);
  await ok('reviewer', 'POST', `/parts/${part}/confirm`, { part_number: 'SYN-4471-02' });
  assert.equal(await mark(), 25);
  await ok('coordinator', 'POST', `/parts/${part}/requests`, { supplier_ids: [1, 2, 3], deadline_minutes: 120 });
  assert.equal(await mark(), 35);
  await next(id);
  assert.equal(await mark(), 80);
  await next(id);
  assert.equal(await mark(), 110);

  d = await get(id);
  for (const r of d.requests.filter((x) => x.status === 'replied')) {
    const { output } = await ok('coordinator', 'POST', `/requests/${r.id}/extract`);
    await ok('coordinator', 'POST', `/requests/${r.id}/quote`, output);
  }
  d = await get(id);
  const [a, b, c] = d.requests;
  const ranked = rankQuotes([a.quote, b.quote], d.parts[0].required_docs, d.weights);
  assert.deepEqual(ranked.map((r) => [r.id, r.total.toFixed(1)]), [[b.quote.id, '80.1'], [a.quote.id, '78.0']]);

  await ok('reviewer', 'POST', `/quotes/${a.quote.id}/review`);
  await ok('reviewer', 'POST', `/quotes/${b.quote.id}/review`);
  await next(id);
  assert.equal(await mark(), 155);
  d = await get(id);
  assert.equal(d.requests.find((r) => r.id === c.id).status, 'overdue');
  assert.ok(d.actions.some((x) => x.key === `chase:${c.id}` && x.escalated_at));

  const refused = await call('manager', 'POST', `/quotes/${a.quote.id}/approve`, { reason: 'Fastest' });
  assert.equal(refused.status, 409);
  assert.match(refused.body.error, /Trace statement is missing/);
  assert.equal(await mark(), 155, 'a refused approval does not move the clock');
  for (const role of ['coordinator', 'reviewer', 'viewer']) {
    assert.equal((await call(role, 'POST', `/quotes/${b.quote.id}/approve`, { reason: 'x' })).status, 403);
  }
  const why = await ok('manager', 'POST', `/parts/${part}/explain`);
  assert.match(why.output.text, /Copperline Aviation Parts ranks first with 80\.1 against 78\.0/);
  await ok('manager', 'POST', `/quotes/${b.quote.id}/approve`, { reason: 'Complete documents' });
  assert.equal(await mark(), 170);

  d = await get(id);
  const eta = (x) => (new Date(x.incident.part_eta) - EPOCH) / 60000;
  assert.equal(eta(d), 18 * 60 + 50);
  const first = d.updates.find((u) => u.status === 'draft');
  assert.ok(first.lines.every((l) => l.refs.length));
  assert.equal(d.messages.filter((m) => m.recipient === 'Customer').length, 0, 'nothing is sent before approval');
  assert.equal((await call('coordinator', 'POST', `/updates/${first.id}/approve`)).status, 403);
  await ok('manager', 'PATCH', `/updates/${first.id}`, { subject: first.subject, lines: [first.lines[0].text, 'We will write again.'] });
  d = await get(id);
  assert.deepEqual(d.updates[0].lines[1], { text: 'We will write again.', refs: [], edited_by: 'Robin Lindqvist' });
  await ok('manager', 'POST', `/updates/${first.id}/approve`);

  await next(id); // dispatch
  assert.equal((await get(id)).incident.status, 'in_transit');
  await next(id); // courier delay
  assert.equal(await mark(), 540);
  d = await get(id);
  assert.equal(eta(d), 21 * 60 + 50);
  assert.equal(d.etas.length, 2);
  assert.equal(new Date(d.etas[0].part_eta) - EPOCH, (18 * 60 + 50) * 60000, 'the old ETA is kept');
  const delay = d.updates.find((u) => u.status === 'draft');
  assert.equal(delay.kind, 'delay');
  await ok('manager', 'POST', `/updates/${delay.id}/approve`);

  await next(id);
  assert.equal(await mark(), 21 * 60 + 50);
  await ok('reviewer', 'POST', `/parts/${part}/receive`);
  await ok('coordinator', 'POST', `/incidents/${id}/actions`, { title: 'Return the old valve', owner_role: 'coordinator', due_minutes: 600 });
  await ok('reviewer', 'POST', `/incidents/${id}/release`, { reference: 'SYN-REL-1' });
  assert.equal(await mark(), 25 * 60 + 30);
  const early = await call('coordinator', 'POST', `/incidents/${id}/close`);
  assert.equal(early.status, 409);
  assert.match(early.body.error, /open actions \(1 left\).*Final customer update/i);
  d = await get(id);
  await ok('coordinator', 'POST', `/actions/${d.actions.find((x) => !x.done_at).id}/done`);
  await ok('manager', 'POST', `/updates/${d.updates.find((u) => u.status === 'draft').id}/approve`);
  assert.equal((await get(id)).next.key, 'close');
  await ok('coordinator', 'POST', `/incidents/${id}/close`);
  assert.equal((await ok('viewer', 'GET', '/summary')).history.length, 9);

  const pdf = await fetch(`${base}/incidents/${id}/report.pdf`, { headers: { cookie: cookies.viewer } });
  assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0, 4).toString(), '%PDF');
});

test('each chapter loads, and AI sources exist in the incident', async () => {
  for (const [c, status, minute] of [['quotes', 'sourcing', 110], ['decision', 'sourcing', 155], ['delay', 'in_transit', 540], ['delivered', 'in_transit', 1310], ['closed', 'closed', 1530]]) {
    const { id } = await chapter(c);
    const d = await get(id);
    assert.equal(d.incident.status, status, c);
    assert.equal(await mark(), minute, c);
    const s = await ok('manager', 'POST', `/incidents/${id}/summary`);
    const known = new Set([...d.messages.map((m) => `m${m.id}`), ...d.events.map((e) => `e${e.id}`)]);
    assert.ok(s.output.lines.every((l) => l.refs.length && l.refs.every((r) => known.has(r))), c);
  }
});

test('a missing document can be requested, and then the supplier can win', async () => {
  const { id } = await chapter('decision');
  const [a] = (await get(id)).requests;
  await ok('coordinator', 'POST', `/requests/${a.id}/ask-documents`);
  assert.equal((await call('coordinator', 'POST', `/requests/${a.id}/ask-documents`)).status, 409);
  await next(id);
  const d = await get(id);
  assert.deepEqual(d.requests[0].quote.blocks, ['Documents have not been reviewed']);
  await ok('reviewer', 'POST', `/quotes/${a.quote.id}/review`);
  await ok('manager', 'POST', `/quotes/${a.quote.id}/approve`, { reason: 'Now complete' });
});

test('uploads are checked, stored and reset the document review', async () => {
  const { id } = await chapter('decision');
  const b = (await get(id)).requests[1];
  assert.equal(b.quote.blocks.length, 0);
  const send = (body, type = 'application/pdf') => fetch(`${base}/requests/${b.id}/documents?kind=other&filename=x.pdf`, { method: 'POST', headers: { cookie: cookies.reviewer, 'content-type': type }, body });
  assert.equal((await send('<script>')).status, 400);
  assert.equal((await send('%PDF-1.4 test')).status, 200);
  const r = (await get(id)).requests[1];
  assert.deepEqual(r.quote.blocks, ['Documents have not been reviewed']);
  const files = await Promise.all(r.documents.map(async (x) => Buffer.from(await (await fetch(`${base}/documents/${x.id}`, { headers: { cookie: cookies.viewer } })).arrayBuffer()).toString('latin1')));
  assert.ok(files.every((f) => f.startsWith('%PDF')));
  assert.equal(files.at(-1), '%PDF-1.4 test');
});

test('an order can fall through, and an incident can be cancelled', async () => {
  const { id } = await chapter('delay');
  const part = (await get(id)).parts[0].id;
  await ok('manager', 'POST', `/parts/${part}/withdraw`, { reason: 'Damaged in transit' });
  let d = await get(id);
  assert.equal(d.incident.status, 'sourcing');
  assert.equal(d.incident.part_eta, null);
  assert.equal(d.next.key, 'blocked');
  assert.equal((await call('coordinator', 'POST', `/incidents/${id}/cancel`, { reason: 'x' })).status, 403);
  assert.equal((await call('manager', 'POST', `/incidents/${id}/cancel`, {})).status, 400);
  await ok('manager', 'POST', `/incidents/${id}/cancel`, { reason: 'Aircraft retired' });
  assert.equal((await call('coordinator', 'POST', `/incidents/${id}/triage`, { urgency: 'high' })).status, 409);
});

test('weights must total 100 and only a manager can change them', async () => {
  const w = { time: 70, documents: 10, shipping: 10, price: 10 };
  assert.equal((await call('coordinator', 'PUT', '/settings/weights', w)).status, 403);
  assert.equal((await call('manager', 'PUT', '/settings/weights', { ...w, time: 50 })).status, 400);
  await ok('manager', 'PUT', '/settings/weights', w);
  assert.deepEqual((await get(9)).weights, w);
});

test('sign-in, validation and the audit log are guarded', async () => {
  assert.equal((await call('nobody', 'GET', '/incidents')).status, 401);
  const login = (password) => call('nobody', 'POST', '/auth/login', { email: 'manager@redbud.example', password });
  assert.equal((await login('wrong')).status, 401);
  assert.equal((await login('aog-demo-2027')).status, 200);
  const bad = await call('coordinator', 'POST', '/incidents', { registration: 'N472R', station: 'Dallas', fault: 'x' });
  assert.equal(bad.status, 400);
  assert.match(bad.body.error, /start with N0/);
  assert.equal((await call('viewer', 'POST', '/incidents', {})).status, 400);
  assert.equal((await call('viewer', 'POST', '/incidents', { registration: 'N0472R', station: 'Dallas', fault: 'x' })).status, 403);
  await assert.rejects(db.query(`update aog.audit_events set title = 'x'`), /cannot be changed/);
  await assert.rejects(db.query('delete from aog.audit_events'), /cannot be changed/);
  const [{ n }] = await db.query(`select count(*)::int as n from pg_tables where schemaname = 'aog' and not rowsecurity and tablename <> 'schema_migrations'`);
  assert.equal(n, 0);
});

test('urgency rules', () => {
  const now = '2027-01-12T12:00:00Z';
  const u = (h, passengers) => suggestUrgency({ next_flight_at: h == null ? null : new Date(new Date(now).getTime() + h * 3.6e6), passengers }, now).level;
  assert.deepEqual([u(6, 10), u(7, 10), u(7, 100), u(24, 10), u(25, 10), u(null, 0)], ['critical', 'high', 'critical', 'high', 'standard', 'standard']);
});

test('every permission in the table is enforced for every role', async () => {
  const { id } = await chapter('decision');
  const d = await get(id);
  const [part, request, quote] = [d.parts[0].id, d.requests[0].id, d.requests[0].quote.id];
  const incident = { registration: 'N0999Z', station: 'Austin', fault: 'Test' };
  // One request per permission. The body is valid or the target is wrong, so an allowed role never gets 403.
  const calls = {
    createIncident: ['POST', '/incidents', incident], editIncident: ['PATCH', `/incidents/${id}`, {}], triage: ['POST', `/incidents/${id}/triage`, { urgency: 'critical' }],
    cancelIncident: ['POST', '/incidents/99999/cancel', { reason: 'x' }], closeIncident: ['POST', `/incidents/${id}/close`, {}],
    addPart: ['DELETE', '/parts/99999'], confirmPart: ['POST', `/parts/${part}/confirm`, { part_number: 'SYN-4471-02' }], sendRequests: ['POST', `/parts/${part}/requests`, { supplier_ids: [1], deadline_minutes: 60 }],
    confirmQuote: ['POST', '/requests/99999/extract'], requestDocs: ['POST', '/requests/99999/ask-documents'], reviewDocs: ['POST', '/quotes/99999/review'], decideQuote: ['POST', `/quotes/${quote}/approve`, { reason: 'x' }],
    withdrawOrder: ['POST', `/parts/${part}/withdraw`, { reason: 'x' }], saveWeights: ['PUT', '/settings/weights', { time: 40, documents: 30, shipping: 15, price: 15 }],
    draftUpdate: ['POST', '/incidents/99999/updates'], approveUpdate: ['POST', '/updates/99999/approve'], receivePart: ['POST', `/parts/${part}/receive`], recordRelease: ['POST', `/incidents/${id}/release`, { reference: 'x' }],
    manageActions: ['POST', '/actions/99999/done'], summarize: ['POST', '/incidents/99999/summary'], view: ['GET', '/summary'],
  };
  assert.deepEqual(Object.keys(PERMISSIONS).filter((k) => !calls[k]), ['addDocument']); // covered by the upload test
  for (const [key, [method, url, body]] of Object.entries(calls)) {
    for (const role of ['coordinator', 'reviewer', 'manager', 'viewer']) {
      const r = await call(role, method, url, body);
      assert.equal(r.status === 403, !PERMISSIONS[key].roles.includes(role), `${key} as ${role}: ${r.status} ${r.body.error}`);
    }
  }
});

test('each step names the role that the permission table allows', async () => {
  const needs = { triage: 'triage', confirm_part: 'confirmPart', send_requests: 'sendRequests', read_quote: 'confirmQuote', review_docs: 'reviewDocs', approve: 'decideQuote', approve_update: 'approveUpdate', receive: 'receivePart', release: 'recordRelease', close: 'closeIncident' };
  const seen = [];
  for (const c of ['start', 'quotes', 'decision', 'delay', 'delivered', 'closed']) {
    const { id } = await chapter(c);
    for (const i of [...(await ok('viewer', 'GET', '/incidents')), ...(id ? [{ ...(await get(id)).incident, next: (await get(id)).next }] : [])]) {
      const step = FLOW[stepIndex(i.next, i)];
      if (i.status === 'closed') assert.equal(step, undefined);
      else assert.equal(step.role ?? i.next.role, i.next.role, `${c} ${i.next.key}`);
      if (needs[i.next.key]) assert.ok(PERMISSIONS[needs[i.next.key]].roles.includes(i.next.role), i.next.key);
      seen.push(i.next.key);
    }
  }
  assert.ok(new Set(seen).size >= 7, String([...new Set(seen)]));
});
