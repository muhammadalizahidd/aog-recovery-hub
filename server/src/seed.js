import { insert } from './db.js';
import { config } from './config.js';
import { DEFAULT_WEIGHTS, rankQuotes } from '../../shared/rules.js';
import { SUPPLIERS, dice, incomingReports } from './samples.js';
import { addMin } from './util.js';
import { hashPassword } from './password.js';
import * as s from './services.js';
import * as ai from './ai.js';

export const USERS = [
  { email: 'lead@redbud.example', name: 'Morgan Reyes', role: 'lead' },
  { email: 'coordinator@redbud.example', name: 'Jordan Vale', role: 'coordinator' },
  { email: 'reviewer@redbud.example', name: 'Sam Okonkwo', role: 'reviewer' },
  { email: 'manager@redbud.example', name: 'Robin Lindqvist', role: 'manager' },
  { email: 'viewer@redbud.example', name: 'Alex Moreau', role: 'viewer' },
];
const [, COORD, REVIEWER, MANAGER] = USERS;

/** First start: create the accounts and the sample data. Later starts leave everything as the users left it. */
export async function ensureSeeded(db) {
  const [ready] = await db.query(`select 1 from aog.settings where key = 'seeded'`);
  if (ready) return;
  const known = new Set((await db.query('select email from aog.users')).map((u) => u.email));
  const missing = USERS.filter((u) => !known.has(u.email));
  if (missing.length) {
    const users = await Promise.all(missing.map(async (u) => ({ ...u, password_hash: await hashPassword(config.firstPassword) })));
    await db.tx((q) => insert(q, 'users', users));
  }
  // Data from before this marker existed is complete when it holds all the suppliers.
  const [{ n }] = await db.query('select count(*)::int as n from aog.suppliers');
  if (n < SUPPLIERS.length) await restoreSample(db);
  else await insert(db.query, 'settings', { key: 'seeded', value: true });
}

const DATA_TABLES = ['reports', 'ai_outputs', 'stakeholder_updates', 'eta_changes', 'actions', 'approvals', 'documents',
  'quotes', 'messages', 'quote_requests', 'part_demands', 'incidents', 'suppliers', 'audit_events', 'settings'];

/** Clear all incidents and put the sample data back, with dates that end now. Accounts stay. */
export const restoreSample = (db) => db.tx(async (q) => {
  await q('insert into aog.desk_state (id) values (1) on conflict (id) do update set rev = aog.desk_state.rev + 1');
  await q(`truncate ${DATA_TABLES.map((t) => `aog.${t}`).join(', ')} restart identity cascade`);
  await insert(q, 'suppliers', SUPPLIERS);
  // The samples bring their own ids, so new suppliers must start after them.
  await q(`select setval(pg_get_serial_sequence('aog.suppliers', 'id'), (select max(id) from aog.suppliers))`);
  await insert(q, 'settings', [{ key: 'weights', value: DEFAULT_WEIGHTS }, { key: 'second_person', value: false }, { key: 'seeded', value: true }]);

  // The samples go through the same services as real work, so they are complete and consistent.
  const now = new Date();
  const store = { query: q, tx: (fn) => fn(q) };
  for (const p of PAST) await play(store, now, p);
  for (const p of OPEN) await play(store, now, p);
  await insert(q, 'reports', incomingReports(now));
});

// Each entry: minutes ago, then the minutes at which each stage ended, counted from the grounding.
const past = (daysAgo, registration, station, fault, part_number, part_description, passengers, ...stages) => {
  const ends = stages.reduce((a, x) => [...a, (a.at(-1) ?? 0) + x], []);
  return { ago: daysAgo * 1440 + ends.at(-1) + 95 * (daysAgo % 4), registration, station, fault, part_number, part_description, passengers, ends, until: 'closed' };
};
const PAST = [
  past(39, 'N0319E', 'Denver', 'Anti-ice valve stuck', 'SYN-3011-08', 'Anti-ice valve', 58, 16, 265, 700, 225),
  past(33, 'N0390H', 'Chicago', 'Brake wear beyond limits', 'SYN-3242-06', 'Brake assembly', 41, 12, 140, 505, 195),
  past(27, 'N0255T', 'Atlanta', 'Starter generator offline', 'SYN-8011-03', 'Starter generator', 84, 8, 205, 1010, 275),
  past(22, 'N0831W', 'Portland', 'Main door seal damaged', 'SYN-5200-09', 'Door seal kit', 67, 18, 95, 760, 180),
  past(17, 'N0618K', 'Dallas', 'Fuel quantity indication lost', 'SYN-2841-02', 'Fuel quantity probe', 90, 11, 125, 430, 240),
  past(13, 'N0744M', 'Memphis', 'Pack temperature control fault', 'SYN-2110-04', 'Temperature control valve', 53, 22, 310, 640, 205),
  past(8, 'N0472R', 'Tulsa', 'Nose wheel steering fault', 'SYN-3205-11', 'Steering actuator', 76, 9, 240, 890, 310),
  past(3, 'N0588C', 'Phoenix', 'Weather radar display blank', 'SYN-7730-01', 'Radar display unit', 49, 14, 170, 520, 150),
];
const OPEN = [
  { ago: 95, until: 'part', registration: 'N0831W', station: 'Seattle', fault: 'Cabin pressure controller fault', part_number: 'SYN-2131-05', part_description: 'Cabin pressure controller', passengers: 58, contact: null, next_flight: 'RB 902', flight: 1700,
    note: 'N0831W at Seattle. Cabin pressure controller shows a fault on both channels. Looks like SYN-2131-05, needs confirming.' },
  { ago: 250, until: 'quotes', registration: 'N0618K', station: 'Denver', fault: 'Hydraulic pump pressure low', part_number: 'SYN-2904-07', part_description: 'Hydraulic pump', passengers: 74, next_flight: 'RB 544', flight: 900, asked: 7,
    note: 'N0618K at Denver. Number 2 hydraulic pump pressure is low on the ground run and will not recover. Pump SYN-2904-07 needed, one each. Next out is RB 544 with 74 booked.' },
  { ago: 410, until: 'decision', registration: 'N0390H', station: 'Charlotte', fault: 'Bleed leak detected on the left wing', part_number: 'SYN-3611-02', part_description: 'Bleed duct', passengers: 112, next_flight: 'RB 275', flight: 340, asked: 6,
    note: 'N0390H at Charlotte. Bleed leak warning on the left wing, duct is cracked at the clamp. Need duct SYN-3611-02, one each. Next out is RB 275 with 112 booked.' },
  { ago: 1010, until: 'delivery', registration: 'N0255T', station: 'Atlanta', fault: 'Main wheel damaged on landing', part_number: 'SYN-3240-15', part_description: 'Main wheel assembly', passengers: 81, next_flight: 'RB 121', flight: 620, asked: 5, ends: [20, 480, 1190],
    note: 'N0255T at Atlanta. Number 3 main wheel damaged on landing. Wheel assembly SYN-3240-15 needed, one each.' },
];

/** Take one sample incident through the recovery, up to the step where it now stands. */
async function play(db, now, p) {
  const start = addMin(now, -p.ago);
  const [triaged, sourced, received, released] = p.ends ?? [20];
  const at = (m) => addMin(start, m);
  const run = async (service, user, m, args) => {
    const { result, drafts } = await service(db, user, args, { now: at(m) });
    for (const d of drafts) await ai.draftUpdate(db, d, { offline: true });
    return result;
  };
  const load = (m) => s.getIncident(db.query, id, at(m));
  const { id } = await run(s.createIncident, COORD, triaged, {
    registration: p.registration, aircraft_type: 'SJ-200', station: p.station, fault: p.fault, passengers: p.passengers,
    contact: p.contact === undefined ? `${p.station} line desk, 555-01${20 + (p.passengers % 70)}` : p.contact,
    next_flight: p.next_flight ?? `RB ${300 + p.passengers}`, next_flight_at: p.flight ? addMin(now, p.flight) : at(600), grounded_at: start,
    part_number: p.part_number, part_description: p.part_description, quantity: 1, note: p.note ?? `${p.registration} at ${p.station}. ${p.fault}. ${p.part_description} ${p.part_number} needed, one each.`,
  });
  if (p.until === 'part') return;
  const part = (await load(triaged)).parts[0];
  await run(s.confirmPart, REVIEWER, triaged + 15, { id: part.id, part_number: part.part_number });

  const suppliers = SUPPLIERS.map((x) => x.id).sort(() => dice.roll() - 0.5).slice(0, p.asked ?? 4);
  await run(s.sendRequests, COORD, triaged + 30, { id: part.id, supplier_ids: suppliers, deadline_minutes: 120 });
  if (p.until === 'quotes') return;
  await run(s.acceptQuotes, COORD, triaged + 45, { id: part.id });
  const quotes = async (m) => (await load(m)).requests.filter((r) => r.quote).map((r) => ({ ...r.quote, supplier: r.supplier }));
  await run(s.reviewDocs, REVIEWER, triaged + 60, { id: part.id, quote_ids: (await quotes(triaged + 60)).filter((q) => q.docs.length).map((q) => q.id) });
  if (p.until === 'decision') return;

  const best = rankQuotes(await quotes(sourced), part.required_docs, DEFAULT_WEIGHTS).find((q) => !q.blocks.length);
  await run(s.approveQuote, MANAGER, sourced, { id: best.id, reason: 'Best score with complete documents.' });
  await run(s.dispatchPart, COORD, sourced + 25, { id: part.id, carrier: 'Blue Mesa Freight', tracking: `SYN-TRK-${4000 + id * 37}`, eta: at(received) });
  const send = async (m) => run(s.approveUpdate, MANAGER, m, { id: (await load(m)).updates.find((u) => u.status === 'draft').id });
  await send(sourced + 35);
  if (p.until === 'delivery') return;
  await run(s.arrivePart, COORD, received - 10, { id: part.id });
  await run(s.receivePart, REVIEWER, received, { id: part.id });
  await run(s.recordRelease, REVIEWER, released, { id, reference: `SYN-REL-${2000 + id}` });
  await send(released + 8);
  await run(s.closeIncident, COORD, released + 15, { id });
}
