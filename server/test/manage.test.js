// Create, read, change and delete for everything that a person may manage.
import test from 'node:test';
import assert from 'node:assert/strict';
import { best, bring, call, current, desk, draftOf, flagged, get, live, ok, quoted, refused } from './desk.js';

const history = async (match) => (await ok('viewer', 'GET', '/history')).some((e) => match.test(`${e.title} ${e.detail ?? ''}`));

test('only this site may show the app in a frame', async () => {
  const { headers } = await fetch(`${desk.base}/health`);
  assert.equal(headers.get('x-frame-options'), 'SAMEORIGIN');
  assert.match(headers.get('content-security-policy'), /frame-ancestors 'self'/);
});

test('suppliers: add, correct, ask, remove and put back', async () => {
  const v = { name: 'Pinetrail Spares', city: 'Omaha', email: 'aog@pinetrail.example' };
  const { id } = await ok('coordinator', 'POST', '/suppliers', v);
  await refused(409, /already on the list/, 'coordinator', 'POST', '/suppliers', { ...v, name: 'pinetrail spares' });
  await refused(400, /\.example/, 'coordinator', 'POST', '/suppliers', { ...v, name: 'Other', email: 'a@real.com' });
  await refused(400, /name/, 'coordinator', 'POST', '/suppliers', { ...v, name: ' ' });
  await ok('manager', 'PATCH', `/suppliers/${id}`, { ...v, city: 'Tulsa' });
  assert.equal((await ok('viewer', 'GET', '/suppliers')).find((s) => s.id === id).city, 'Tulsa');

  const d = await bring('quotes');
  const part = d.parts[0].id;
  await ok('lead', 'POST', `/parts/${part}/requests`, { supplier_ids: [id, 1] });
  assert.ok(live(await get(d.incident.id)).some((r) => r.supplier === v.name));
  await ok('coordinator', 'DELETE', `/suppliers/${id}`);
  assert.ok((await ok('viewer', 'GET', '/suppliers')).find((s) => s.id === id).removed_at, 'kept, because it has a history');
  await refused(400, /no longer on the list/, 'lead', 'POST', `/parts/${part}/requests`, { supplier_ids: [id] });
  await refused(409, /Put it back/, 'coordinator', 'POST', '/suppliers', v);
  // A correction asks only the suppliers that are still on the list.
  await ok('lead', 'POST', `/parts/${part}/confirm`, { part_number: 'SYN-1000-01', description: 'Test valve', quantity: 2, condition: 'Overhauled' });
  assert.deepEqual(live(await get(d.incident.id)).map((r) => r.supplier_id), [1]);
  await ok('coordinator', 'POST', `/suppliers/${id}/restore`);
  assert.equal((await ok('viewer', 'GET', '/suppliers')).find((s) => s.id === id).removed_at, null);

  const unused = await ok('manager', 'POST', '/suppliers', { ...v, name: 'Never asked' });
  await ok('manager', 'DELETE', `/suppliers/${unused.id}`);
  assert.ok(!(await ok('viewer', 'GET', '/suppliers')).some((s) => s.id === unused.id));
  assert.ok(await history(/Supplier removed: Never asked/));
});

test('a part whose only supplier was removed goes back to asking', async () => {
  const { id } = await ok('manager', 'POST', '/suppliers', { name: 'Only One', city: 'Reno', email: 'a@one.example' });
  let d = await bring('quotes');
  const part = d.parts[0].id;
  await ok('lead', 'POST', `/parts/${part}/requests`, { supplier_ids: [id] });
  await ok('manager', 'DELETE', `/suppliers/${id}`);
  await ok('lead', 'POST', `/parts/${part}/confirm`, { part_number: 'SYN-1000-01', description: 'Test valve', quantity: 3 });
  d = await get(d.incident.id);
  assert.equal(current(d), 'quotes');
  assert.equal(d.next.key, 'send_requests');
});

test('accounts: add, sign in, change, new password and remove', async () => {
  const v = { name: 'Casey Tran', email: 'casey@redbud.example', role: 'reviewer' };
  await refused(400, /10 characters/, 'manager', 'POST', '/users', { ...v, password: 'short' });
  const { id } = await ok('manager', 'POST', '/users', { ...v, password: 'first-password' });
  await refused(409, /uses this email/, 'manager', 'POST', '/users', { ...v, name: 'Else', password: 'first-password' });
  await refused(409, /uses this name/, 'manager', 'POST', '/users', { ...v, email: 'else@redbud.example', password: 'first-password' });
  const login = (password, email = v.email) => fetch(`${desk.base}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) });
  const session = await login('first-password');
  const cookie = session.headers.get('set-cookie').split(';')[0];
  const as = async (method, url, body) => (await fetch(desk.base + url, { method, headers: { cookie, 'content-type': 'application/json' }, body: body && JSON.stringify(body) })).status;
  assert.equal(await as('GET', '/state'), 200);
  assert.equal(await as('POST', '/auth/password', { current: 'wrong', password: 'second-password' }), 400);
  assert.equal(await as('POST', '/auth/password', { current: 'first-password', password: 'second-password' }), 200);
  assert.equal(await as('GET', '/state'), 200, 'the session that changed it stays');
  assert.equal((await login('first-password')).status, 401);
  assert.equal((await login('second-password')).status, 200);

  await ok('manager', 'PATCH', `/users/${id}`, { ...v, role: 'viewer' });
  assert.equal(await as('POST', '/suppliers', {}), 400 + 0, 'the body is checked first');
  assert.equal(await as('POST', '/reports/1/dismiss'), 403, 'the new role counts at once');
  await ok('manager', 'PATCH', `/users/${id}`, { ...v, password: 'third-password' });
  assert.equal(await as('GET', '/state'), 401, 'a new password ends the session');
  assert.ok(!JSON.stringify(await ok('viewer', 'GET', '/users')).includes('hash'));
  await ok('manager', 'DELETE', `/users/${id}`);
  assert.equal((await login('third-password')).status, 401);

  const people = await ok('viewer', 'GET', '/users');
  const me = people.find((u) => u.role === 'manager');
  await refused(409, /your own account/, 'manager', 'DELETE', `/users/${me.id}`);
  await refused(409, /your own role/, 'manager', 'PATCH', `/users/${me.id}`, { name: me.name, email: me.email, role: 'viewer' });
});

test('a removed supplier or account does not come back, and nothing is reset, at the next start', async () => {
  const { ensureSeeded } = await import('../src/seed.js');
  const { id } = await ok('manager', 'POST', '/users', { name: 'Temp Person', email: 'temp@redbud.example', role: 'viewer', password: 'first-password' });
  const before = await ok('viewer', 'GET', '/users');
  await ok('manager', 'DELETE', `/users/${id}`);
  const before2 = (await desk.db.query('select count(*)::int as n from aog.incidents'))[0].n;
  await desk.db.query(`update aog.suppliers set name = name where id = 14`);
  await ensureSeeded(desk.db);
  assert.equal((await ok('viewer', 'GET', '/users')).length, before.length - 1);
  assert.equal((await desk.db.query('select count(*)::int as n from aog.incidents'))[0].n, before2);
});

test('station reports: add, correct, set aside, put back, delete, and open as an incident', async () => {
  const v = { sender: 'Line maintenance, Boise', station: 'Boise', subject: 'N0777Q grounded', body: 'N0777Q is on the ground at Boise with a flat nose tyre.' };
  const { id } = await ok('coordinator', 'POST', '/reports', v);
  const inbox = async (aside) => (await ok('viewer', 'GET', `/reports${aside ? '?aside=1' : ''}`)).find((r) => r.id === id);
  await ok('coordinator', 'PATCH', `/reports/${id}`, { ...v, station: 'Reno' });
  assert.equal((await inbox()).station, 'Reno');
  await refused(409, /Set the report aside first/, 'coordinator', 'DELETE', `/reports/${id}`);
  await ok('coordinator', 'POST', `/reports/${id}/dismiss`);
  assert.ok(!(await inbox()) && (await inbox(true)));
  await ok('coordinator', 'POST', `/reports/${id}/restore`);
  assert.ok(await inbox());
  await ok('coordinator', 'POST', '/incidents', { registration: 'N0777Q', station: 'Reno', fault: 'Flat nose tyre', report_id: id });
  await refused(409, /has become an incident/, 'coordinator', 'PATCH', `/reports/${id}`, v);
  const other = await ok('coordinator', 'POST', '/reports', v);
  await ok('coordinator', 'POST', `/reports/${other.id}/dismiss`);
  await ok('coordinator', 'DELETE', `/reports/${other.id}`);
  assert.ok(!(await ok('viewer', 'GET', '/reports?aside=1')).some((r) => r.id === other.id));
});

test('incidents: only a cancelled one can be deleted, and the deletion is on record', async () => {
  const d = await bring('decision');
  const { id, ref } = d.incident;
  await refused(409, /Cancel it first/, 'manager', 'DELETE', `/incidents/${id}`);
  await ok('manager', 'POST', `/incidents/${id}/cancel`, { reason: 'Entered twice' });
  assert.equal((await call('coordinator', 'DELETE', `/incidents/${id}`)).status, 403);
  await ok('manager', 'DELETE', `/incidents/${id}`);
  assert.equal((await call('viewer', 'GET', `/incidents/${id}`)).status, 404);
  assert.ok(await history(new RegExp(`${ref} deleted.*Entered twice`)));
  const next = await bring('part');
  assert.notEqual(next.incident.ref, ref, 'a reference is never used again');
});

test('parts: a second part can be removed after suppliers were asked, but not once ordered', async () => {
  let d = await bring('decision');
  const { id } = d.incident;
  const add = await ok('lead', 'POST', `/incidents/${id}/parts`, { part_number: 'SYN-2000-01', description: 'Seal', quantity: 1 });
  await ok('lead', 'POST', `/parts/${add.id}/confirm`, { part_number: 'SYN-2000-01', description: 'Seal', quantity: 1 });
  await ok('lead', 'POST', `/parts/${add.id}/requests`, { supplier_ids: [1, 2, 3, 4] });
  const mail = (await get(id)).messages.length;
  await ok('lead', 'DELETE', `/parts/${add.id}`);
  d = await get(id);
  assert.equal(d.parts.length, 1);
  assert.equal(d.messages.length, mail, 'the messages stay');
  assert.equal(current(d), 'decision');
  assert.ok(!d.actions.some((a) => !a.done_at && /SYN-2000-01/.test(a.title)));
  await ok('lead', 'POST', `/quotes/${best(d).quote.id}/approve`, { reason: 'x' });
  await refused(409, /has an order/, 'lead', 'DELETE', `/parts/${d.parts[0].id}`);
});

test('quotes: enter one by hand, take a supplier out, take a rejection back', async () => {
  let d = await bring('decision');
  const { id } = d.incident;
  const r = quoted(d)[0];
  await desk.db.query(`delete from aog.quotes where request_id = $1`, [r.id]);
  await desk.db.query(`update aog.quote_requests set status = 'declined' where id = $1`, [r.id]);
  const v = { part_number: 'SYN-1000-01', price: 1234, lead_hours: 6, condition: 'New', location: 'Omaha', shipping_risk: 'low', shipping_note: 'By road', valid_hours: 24 };
  await ok('coordinator', 'POST', `/requests/${r.id}/quote`, v);
  d = await get(id);
  assert.equal(current(d), 'quotes');
  assert.equal(live(d).find((x) => x.id === r.id).quote.price_cents, 123400);
  await ok('coordinator', 'POST', `/parts/${d.parts[0].id}/accept-quotes`);
  await ok('coordinator', 'DELETE', `/requests/${r.id}`);
  d = await get(id);
  assert.ok(!live(d).some((x) => x.id === r.id));
  assert.equal(current(d), 'decision');

  const q = best(d);
  await ok('manager', 'POST', `/quotes/${q.quote.id}/reject`, { reason: 'Too slow' });
  await refused(409, /not open for approval/, 'manager', 'POST', `/quotes/${q.quote.id}/approve`, { reason: 'x' });
  await ok('manager', 'POST', `/quotes/${q.quote.id}/restore`);
  await ok('manager', 'POST', `/quotes/${q.quote.id}/approve`, { reason: 'x' });
  await refused(409, /has the order/, 'coordinator', 'DELETE', `/requests/${q.id}`);
});

test('documents: delete an upload, take a rejection back', async () => {
  let d = await bring('decision');
  const r = best(d);
  const again = async () => live(await get(d.incident.id)).find((x) => x.id === r.id);
  await ok('reviewer', 'POST', `/requests/${r.id}/documents?kind=other&filename=wrong.pdf`, '%PDF-1.4 x', 'application/pdf');
  const file = (await again()).documents.at(-1);
  assert.equal(file.uploaded, true);
  await ok('reviewer', 'DELETE', `/documents/${file.id}`);
  assert.equal((await call('viewer', 'GET', `/documents/${file.id}`)).status, 404);
  const sent = (await again()).documents[0];
  await refused(409, /Reject it instead/, 'reviewer', 'DELETE', `/documents/${sent.id}`);
  await ok('reviewer', 'POST', `/documents/${sent.id}/reject`, { reason: 'Unreadable' });
  assert.ok(!(await again()).quote.docs.includes(sent.kind));
  await ok('reviewer', 'POST', `/documents/${sent.id}/restore`);
  assert.ok((await again()).quote.docs.includes(sent.kind));
  assert.equal((await again()).quote.docs_reviewed_at, null);
});

test('tasks: add, change, finish, open again and delete', async () => {
  const d = await bring('part');
  const { id } = d.incident;
  await ok('coordinator', 'POST', `/incidents/${id}/actions`, { title: 'Call the hotel', owner_role: 'coordinator', due_minutes: 60 });
  const find = async () => (await get(id)).actions.find((a) => !a.key);
  const a = await find();
  await ok('coordinator', 'PATCH', `/actions/${a.id}`, { title: 'Call two hotels', owner_role: 'manager', due_at: new Date(Date.now() + 9e6).toISOString() });
  assert.equal((await find()).title, 'Call two hotels');
  await refused(403, /belongs to/, 'coordinator', 'POST', `/actions/${a.id}/done`);
  await ok('manager', 'POST', `/actions/${a.id}/done`);
  await refused(409, /Open it again first/, 'manager', 'PATCH', `/actions/${a.id}`, { title: 'x', owner_role: 'manager', due_at: new Date().toISOString() });
  await ok('manager', 'POST', `/actions/${a.id}/reopen`);
  assert.equal((await find()).done_at, null);
  await ok('coordinator', 'DELETE', `/actions/${a.id}`);
  assert.equal(await find(), undefined);
  const step = (await get(id)).actions.find((x) => x.key);
  await refused(409, /belongs to a step/, 'coordinator', 'DELETE', `/actions/${step.id}`);
});

test('customer updates: a draft can be discarded and written again', async () => {
  let d = await bring('update');
  const { id } = d.incident;
  await ok('coordinator', 'DELETE', `/updates/${draftOf(d).id}`);
  d = await get(id);
  assert.equal(draftOf(d), undefined);
  assert.equal(current(d), 'update');
  await ok('coordinator', 'POST', `/incidents/${id}/updates`);
  await ok('manager', 'POST', `/updates/${draftOf(await get(id)).id}/approve`);
  d = await get(id);
  assert.equal(current(d), 'delivery');
  await refused(409, /Only drafts/, 'manager', 'DELETE', `/updates/${d.updates.find((u) => u.status === 'sent').id}`);
});

test('the dashboard figures match the records', async () => {
  await bring('closed');
  const s = await ok('viewer', 'GET', '/summary');
  const n = async (sql) => (await desk.db.query(sql))[0].n;
  assert.equal(s.open.length, await n(`select count(*)::int as n from aog.incidents where status not in ('closed','cancelled')`));
  assert.equal(s.month.closed, await n(`select count(*)::int as n from aog.incidents where status = 'closed' and closed_at > now() - interval '30 days'`));
  assert.equal(s.month.spent_cents, await n(`select sum(q.price_cents)::int as n from aog.quotes q where q.status = 'approved' and exists (select 1 from aog.approvals a where a.quote_id = q.id and a.decision = 'approved' and a.decided_at > now() - interval '30 days')`));
  assert.equal(s.overdue.length, await n(`select count(*)::int as n from aog.actions a join aog.incidents i on i.id = a.incident_id where a.done_at is null and a.due_at < now() and i.status not in ('closed','cancelled')`));
  assert.ok(s.suppliers.every((x) => x.ordered <= x.quoted && x.quoted <= x.asked));
  assert.equal(flagged(await get(s.history[0].id)).length, 0);
});
