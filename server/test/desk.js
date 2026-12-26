// Shared by the tests: a running API on an empty database, and helpers to bring an incident to a step.
import { after, before } from 'node:test';
import assert from 'node:assert/strict';
process.env.AI_MODE = 'off';
const { openDb } = await import('../src/db.js');
const { ensureSeeded } = await import('../src/seed.js');
const { createApp } = await import('../src/app.js');
const { dice } = await import('../src/samples.js');

/** Repeatable chance, so that a failure can be repeated. */
export function seedDice(seed) {
  let s = seed;
  dice.roll = () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}
seedDice(7);

export const ROLES = ['lead', 'coordinator', 'reviewer', 'manager', 'viewer'];
export const desk = {};
const cookies = {};
before(async () => {
  // TEST_DATABASE_URL runs the same tests on a real server. It must be a throwaway database.
  desk.db = await openDb({ url: process.env.TEST_DATABASE_URL ?? '' });
  await ensureSeeded(desk.db);
  desk.server = createApp(desk.db).listen(0);
  await new Promise((r) => desk.server.once('listening', r));
  desk.base = `http://127.0.0.1:${desk.server.address().port}/api`;
  for (const role of ROLES) {
    const r = await fetch(`${desk.base}/auth/quick`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ role }) });
    cookies[role] = r.headers.get('set-cookie').split(';')[0];
  }
});
after(async () => {
  desk.server.close();
  desk.server.closeAllConnections();
  await desk.db.close();
});

export async function call(role, method, url, body, type = 'application/json') {
  const r = await fetch(desk.base + url, { method, headers: { cookie: cookies[role] ?? '', 'content-type': type }, body: body && (type === 'application/json' ? JSON.stringify(body) : body) });
  return { status: r.status, headers: r.headers, body: (r.headers.get('content-type') ?? '').includes('json') ? await r.json() : await r.arrayBuffer() };
}
export async function ok(...a) {
  const r = await call(...a);
  assert.equal(r.status, 200, `${a.slice(0, 3).join(' ')}: ${JSON.stringify(r.body)}`);
  return r.body;
}
export async function refused(status, match, ...a) {
  const r = await call(...a);
  assert.equal(r.status, status, `${a.slice(0, 3).join(' ')}: ${JSON.stringify(r.body)}`);
  assert.match(r.body.error, match);
  return r.body;
}
export const get = (id) => ok('viewer', 'GET', `/incidents/${id}`);
export const steps = (d) => Object.fromEntries(d.steps.map((s) => [s.key, s.state]));
export const current = (d) => d.steps.find((s) => s.current)?.key;
export const flagged = (d) => Object.keys(d.incident.needs).sort();
export const live = (d) => d.requests.filter((r) => !r.outdated_at);
export const quoted = (d) => live(d).filter((r) => r.quote);
export const best = (d) => quoted(d).find((r) => r.quote.status === 'confirmed' && !r.quote.blocks.length);
export const draftOf = (d) => d.updates.find((u) => u.status === 'draft');

const ORDER = ['part', 'quotes', 'accept', 'documents', 'decision', 'update', 'delivery', 'check', 'release', 'final', 'close', 'closed'];
let plane = 0;
/** Opens an incident and does the work, as the desk lead, up to the given point. */
export async function bring(to, extra = {}) {
  const as = (method, url, body) => ok('lead', method, url, body);
  const until = ORDER.indexOf(to);
  assert.ok(until >= 0, to);
  plane += 1;
  const { id } = await as('POST', '/incidents', {
    registration: `N09${String(plane).padStart(2, '0')}T`, station: 'Austin', fault: 'Test fault', passengers: 50, contact: 'Austin desk', next_flight: 'RB 100',
    next_flight_at: new Date(Date.now() + 20 * 3_600_000).toISOString(), part_number: 'SYN-1000-01', part_description: 'Test valve', quantity: 1, ...extra,
  });
  let d = await get(id);
  const part = d.parts[0];
  const stages = [
    () => as('POST', `/parts/${part.id}/confirm`, { part_number: part.part_number, description: part.description, quantity: part.quantity, condition: part.condition, required_docs: part.required_docs }),
    () => as('POST', `/parts/${part.id}/requests`, { supplier_ids: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14] }),
    () => as('POST', `/parts/${part.id}/accept-quotes`),
    () => as('POST', `/parts/${part.id}/review`, { quote_ids: quoted(d).filter((r) => r.quote.docs.length).map((r) => r.quote.id) }),
    () => as('POST', `/quotes/${best(d).quote.id}/approve`, { reason: 'Best option' }),
    () => as('POST', `/updates/${draftOf(d).id}/approve`),
    async () => { await as('POST', `/parts/${part.id}/dispatch`, { carrier: 'Road', tracking: 'T-1' }); await as('POST', `/parts/${part.id}/arrive`); },
    () => as('POST', `/parts/${part.id}/receive`),
    () => as('POST', `/incidents/${id}/release`, { reference: 'SYN-REL-1' }),
    () => as('POST', `/updates/${draftOf(d).id}/approve`),
    () => as('POST', `/incidents/${id}/close`),
  ];
  for (const stage of stages.slice(0, until)) {
    await stage();
    d = await get(id);
  }
  return d;
}
