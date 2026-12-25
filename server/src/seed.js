import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { insert } from './db.js';
import { config } from './config.js';
import { DEFAULT_WEIGHTS, REQUIRED_DOCS } from '../../shared/rules.js';
import { EPOCH, OPERATOR, SUPPLIERS, requestEmail, supplierPrice, supplierReply } from './samples.js';
import { addMin, clock } from './util.js';

const scrypt = promisify(crypto.scrypt);
export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  return `${salt.toString('hex')}:${(await scrypt(password, salt, 64)).toString('hex')}`;
}
export async function checkPassword(password, stored) {
  const [salt, hash] = stored.split(':').map((h) => Buffer.from(h, 'hex'));
  return crypto.timingSafeEqual(hash, await scrypt(password, salt, 64));
}

export const USERS = [
  { email: 'coordinator@redbud.example', name: 'Jordan Vale', role: 'coordinator' },
  { email: 'reviewer@redbud.example', name: 'Sam Okonkwo', role: 'reviewer' },
  { email: 'manager@redbud.example', name: 'Robin Lindqvist', role: 'manager' },
  { email: 'viewer@redbud.example', name: 'Alex Moreau', role: 'viewer' },
];

/** First start: create the accounts and the demo data. */
export async function ensureSeeded(db) {
  const [{ n }] = await db.query('select count(*)::int as n from aog.users');
  if (!n) {
    const users = await Promise.all(USERS.map(async (u) => ({ ...u, password_hash: await hashPassword(config.demoPassword) })));
    await db.tx((q) => insert(q, 'users', users));
  }
  if (!(await db.query('select 1 from aog.sim_state')).length) await resetDemo(db);
}

const DATA_TABLES = ['sim_events', 'ai_outputs', 'stakeholder_updates', 'eta_changes', 'actions', 'approvals', 'documents',
  'quotes', 'messages', 'quote_requests', 'part_demands', 'incidents', 'suppliers', 'audit_events', 'settings'];

/** Clear all demo data and return to 06:10 on the first morning. Accounts stay. */
export const resetDemo = (db) => db.tx(async (q) => {
  await q(`insert into aog.sim_state (id, now) values (1, $1) on conflict (id) do update set now = excluded.now, rev = aog.sim_state.rev + 1`, [EPOCH]);
  await q(`truncate ${DATA_TABLES.map((t) => `aog.${t}`).join(', ')} restart identity cascade`);
  await insert(q, 'suppliers', SUPPLIERS);
  await insert(q, 'settings', { key: 'weights', value: DEFAULT_WEIGHTS });

  const rows = { incidents: [], part_demands: [], quote_requests: [], messages: [], documents: [], quotes: [], approvals: [], actions: [], eta_changes: [], stakeholder_updates: [], sim_events: [], audit_events: [] };
  closedIncidents(rows);
  openIncidents(rows);
  for (const [table, list] of Object.entries(rows)) await insert(q, table, list);
  const withIds = Object.keys(rows).filter((t) => rows[t][0]?.id).concat('suppliers');
  await q(`select ${withIds.map((t) => `setval(pg_get_serial_sequence('aog.${t}', 'id'), (select max(id) from aog.${t}))`).join(', ')}`);
});

const at = (m) => addMin(EPOCH, m);
const [COORD, REVIEWER, MANAGER] = USERS.map((u) => u.name);
const event = (incident_id, m, actor, type, title, detail = null) => ({
  incident_id, at: at(m), actor, actor_kind: USERS.some((u) => u.name === actor) ? 'person' : actor === 'Hub' ? 'system' : 'simulator', type, title, detail,
});
const base = {
  scenario: null, aircraft_type: 'SJ-200', operator: OPERATOR, next_flight: null, next_flight_at: null, passengers: null, contact: null,
  urgency: null, urgency_reason: null, part_eta: null, rts_eta: null, triaged_at: null, approved_at: null, received_at: null,
  released_at: null, release_ref: null, closed_at: null, owner: COORD,
};
const partBase = { quantity: 1, condition: 'Overhauled', required_docs: REQUIRED_DOCS, confirmed_by: REVIEWER };

function closedIncidents(rows) {
  // [registration, station, fault, part, days ago, minutes for: triage, sourcing, delivery, fitting]
  const past = [
    ['N0319E', 'Phoenix', 'Weather radar display blank', ['SYN-7730-01', 'Radar display unit'], 3, 14, 170, 520, 150],
    ['N0472R', 'Tulsa', 'Nose wheel steering fault', ['SYN-3205-11', 'Steering actuator'], 8, 9, 240, 890, 310],
    ['N0744M', 'Memphis', 'Pack temperature control fault', ['SYN-2110-04', 'Temperature control valve'], 13, 22, 310, 640, 205],
    ['N0618K', 'Dallas', 'Fuel quantity indication lost', ['SYN-2841-02', 'Fuel quantity probe'], 17, 11, 125, 430, 240],
    ['N0831W', 'Portland', 'Main door seal damaged', ['SYN-5200-09', 'Door seal kit'], 22, 18, 95, 760, 180],
    ['N0255T', 'Atlanta', 'Starter generator offline', ['SYN-8011-03', 'Starter generator'], 27, 8, 205, 1010, 275],
    ['N0390H', 'Chicago', 'Brake wear beyond limits', ['SYN-3242-06', 'Brake assembly'], 33, 12, 140, 505, 195],
    ['N0319E', 'Denver', 'Anti-ice valve stuck', ['SYN-3011-08', 'Anti-ice valve'], 39, 16, 265, 700, 225],
  ];
  past.forEach(([registration, station, fault, [part_number, description], days, ...m], n) => {
    const id = past.length - n; // oldest incident gets the lowest number
    const start = -days * 1440 + 95 * (n % 4);
    const t = m.reduce((a, x) => [...a, a.at(-1) + x], [start]);
    const s = SUPPLIERS[n % 3];
    const ref = `SYN-REL-${2000 + id}`;
    rows.incidents.push({
      id, ref: `AOG-${1000 + id}`, ...base, registration, station, fault, status: 'closed', passengers: 40 + ((n * 37) % 60),
      contact: `${station} line desk, 555-01${20 + n}`, next_flight: `RB ${300 + n * 7}`, next_flight_at: at(start + 600),
      grounded_at: at(start), opened_at: at(start), urgency: 'high', urgency_reason: 'The next affected flight is within 24 hours',
      triaged_at: at(t[1]), approved_at: at(t[2]), received_at: at(t[3]), released_at: at(t[4]), closed_at: at(t[4] + 15), release_ref: ref,
      part_eta: at(t[3]), rts_eta: at(t[3] + 240),
    });
    rows.part_demands.push({ id, incident_id: id, ...partBase, part_number, description, status: 'received', confirmed_at: at(t[1] + 20), eta: at(t[3]) });
    rows.audit_events.push(
      event(id, t[0], COORD, 'opened', 'Incident opened', `${registration} at ${station}. ${fault}.`),
      event(id, t[1], COORD, 'triage', 'Urgency set to high', 'The next affected flight is within 24 hours.'),
      event(id, t[1] + 20, REVIEWER, 'part', `Part number ${part_number} confirmed`),
      event(id, t[2], MANAGER, 'approved', `${s.name} approved for ${part_number}`, 'Best score with complete documents.'),
      event(id, t[3], REVIEWER, 'received', `${part_number} received`, 'Part number, quantity and documents checked against the order.'),
      event(id, t[4], REVIEWER, 'released', 'Aircraft released to service outside the hub', `Reference ${ref}. The hub records this. It does not certify it.`),
      event(id, t[4] + 15, COORD, 'closed', 'Incident closed'),
    );
  });
}

function openIncidents(rows) {
  const [tamarind, copperline, halden] = SUPPLIERS;
  const doc = (incident_id, request_id, s, pn, m) => s.profile.docs.map((kind) => ({
    incident_id, request_id, kind, filename: `${kind}-${pn}.pdf`, mime: 'application/pdf', added_by: s.name, added_at: at(m),
  }));
  const quote = (id, request_id, s, pn, m, extra) => ({
    id, request_id, status: 'confirmed', part_number: pn, price_cents: supplierPrice(s, pn) * 100, lead_minutes: s.profile.lead,
    condition: s.profile.condition, location: s.city, shipping_risk: s.profile.risk, shipping_note: `Travels ${s.profile.route}`,
    valid_until: at(m + s.profile.valid * 60), confirmed_by: COORD, docs_reviewed_by: null, docs_reviewed_at: null, ...extra,
  });
  const mail = (incident, part, request_id, s, sent, replied) => [
    { incident_id: incident.id, request_id, kind: 'outbound', sender: OPERATOR, recipient: s.name, ...requestEmail(s, part, incident), sent_at: at(sent) },
    ...(replied == null ? [] : [{ incident_id: incident.id, request_id, kind: 'supplier', sender: s.name, recipient: null, ...supplierReply(s, part, incident), sent_at: at(replied) }]),
  ];
  const note = (incident, body, m) => ({ incident_id: incident.id, request_id: null, kind: 'note', sender: 'Technician note', recipient: null, subject: `${incident.registration} grounded`, body, sent_at: at(m) });

  // Denver: one quote confirmed, one reply unread, one supplier late.
  const denver = {
    id: 9, ref: 'AOG-1009', ...base, registration: 'N0618K', station: 'Denver', fault: 'Hydraulic pump pressure low', status: 'sourcing',
    next_flight: 'RB 544', next_flight_at: at(900), passengers: 74, contact: 'Denver line desk, 555-0142',
    grounded_at: at(-250), opened_at: at(-245), urgency: 'high', urgency_reason: 'The next affected flight is within 24 hours', triaged_at: at(-235),
  };
  const pump = { id: 9, incident_id: 9, ...partBase, part_number: 'SYN-2904-07', description: 'Hydraulic pump', status: 'quoted', confirmed_at: at(-215), eta: null };
  rows.incidents.push(denver);
  rows.part_demands.push(pump);
  rows.quote_requests.push(
    { id: 1, part_id: 9, supplier_id: 1, status: 'replied', sent_at: at(-130), deadline_at: at(-10), replied_at: at(-85) },
    { id: 2, part_id: 9, supplier_id: 2, status: 'replied', sent_at: at(-130), deadline_at: at(-10), replied_at: at(-55) },
    { id: 3, part_id: 9, supplier_id: 3, status: 'overdue', sent_at: at(-130), deadline_at: at(-10), replied_at: null },
  );
  rows.messages.push(
    note(denver, 'N0618K at Denver. Number 2 hydraulic pump pressure is low on the ground run and will not recover. Pump SYN-2904-07 needed, one each. Next out is RB 544 this evening with 74 booked.', -245),
    ...mail(denver, pump, 1, tamarind, -130, -85), ...mail(denver, pump, 2, copperline, -130, -55), ...mail(denver, pump, 3, halden, -130),
  );
  rows.documents.push(...doc(9, 1, tamarind, pump.part_number, -85), ...doc(9, 2, copperline, pump.part_number, -55));
  rows.quotes.push(quote(1, 1, tamarind, pump.part_number, -85));
  rows.actions.push(
    { id: 1, incident_id: 9, key: 'review:1', title: 'Review documents from Tamarind Aero Supply', owner_role: 'reviewer', due_at: at(30), escalated_at: null },
    { id: 2, incident_id: 9, key: 'chase:3', title: 'Decide whether to wait for Halden Rotables', owner_role: 'manager', due_at: at(50), escalated_at: at(-10) },
  );
  rows.sim_events.push(
    { incident_id: 9, due_at: at(20), kind: 'reply', payload: { request_id: 3 } },
    { incident_id: 9, due_at: at(30), kind: 'action_due', payload: { action_id: 1 } },
  );
  rows.audit_events.push(
    event(9, -245, COORD, 'opened', 'Incident opened', 'N0618K at Denver. Hydraulic pump pressure low.'),
    event(9, -235, COORD, 'triage', 'Urgency set to high', 'The next affected flight is within 24 hours.'),
    event(9, -215, REVIEWER, 'part', 'Part number SYN-2904-07 confirmed'),
    event(9, -130, COORD, 'request', 'Quote requests sent to 3 suppliers', `${SUPPLIERS.map((s) => s.name).join(', ')}. Replies due ${clock(at(-10))}. Simulated, nothing left this app.`),
    event(9, -85, tamarind.name, 'reply', `${tamarind.name} replied`, 'The quote is waiting to be read and confirmed.'),
    event(9, -70, COORD, 'quote', `Quote from ${tamarind.name} confirmed`),
    event(9, -55, copperline.name, 'reply', `${copperline.name} replied`, 'The quote is waiting to be read and confirmed.'),
    event(9, -10, 'Hub', 'overdue', `${halden.name} missed the reply deadline`, 'Escalated to the duty manager.'),
  );

  // Atlanta: part approved and on its way.
  const wheelLead = copperline.profile.lead;
  const approved = 180 - wheelLead;
  const atlanta = {
    id: 10, ref: 'AOG-1010', ...base, registration: 'N0255T', station: 'Atlanta', fault: 'Main wheel damaged on landing', status: 'in_transit',
    next_flight: 'RB 121', next_flight_at: at(620), passengers: 81, contact: 'Atlanta line desk, 555-0167',
    grounded_at: at(-1010), opened_at: at(-1005), urgency: 'high', urgency_reason: 'The next affected flight is within 24 hours', triaged_at: at(-990),
    approved_at: at(approved), part_eta: at(180), rts_eta: at(420),
  };
  const wheel = { id: 10, incident_id: 10, ...partBase, part_number: 'SYN-3240-15', description: 'Main wheel assembly', status: 'dispatched', confirmed_at: at(-970), eta: at(180) };
  rows.incidents.push(atlanta);
  rows.part_demands.push(wheel);
  rows.quote_requests.push({ id: 4, part_id: 10, supplier_id: 2, status: 'replied', sent_at: at(-960), deadline_at: at(-840), replied_at: at(-885) });
  rows.messages.push(note(atlanta, 'N0255T at Atlanta. Number 3 main wheel damaged on landing. Wheel assembly SYN-3240-15 needed, one each.', -1005), ...mail(atlanta, wheel, 4, copperline, -960, -885));
  rows.documents.push(...doc(10, 4, copperline, wheel.part_number, -885));
  const wheelQuote = quote(2, 4, copperline, wheel.part_number, -885, { status: 'approved', docs_reviewed_by: REVIEWER, docs_reviewed_at: at(-840) });
  rows.quotes.push(wheelQuote);
  rows.approvals.push({
    incident_id: 10, quote_id: 2, decision: 'approved', reason: 'Only reply received, and its documents are complete.', decided_by: MANAGER, decided_at: at(approved),
    snapshot: { supplier: copperline.name, price_cents: wheelQuote.price_cents, lead_minutes: wheelLead, docs: copperline.profile.docs, weights: DEFAULT_WEIGHTS, score: '100.0', rank: 1, of: 1 },
  });
  rows.eta_changes.push({ incident_id: 10, part_eta: at(180), rts_eta: at(420), reason: `${copperline.name} option approved`, at: at(approved) });
  rows.stakeholder_updates.push({
    incident_id: 10, kind: 'status', status: 'sent', subject: 'N0255T at Atlanta: part on its way', ai_mode: 'template', created_at: at(approved), approved_by: MANAGER, approved_at: at(approved + 10),
    lines: [{ text: `The replacement part for N0255T is due at the aircraft at ${clock(at(180))}.`, refs: ['e64'] }, { text: `We expect the aircraft to return to service around ${clock(at(420))}.`, refs: ['e64'] }],
  });
  rows.sim_events.push({ incident_id: 10, due_at: at(180), kind: 'arrival', payload: { part_id: 10 } });
  rows.audit_events.push(
    event(10, -1005, COORD, 'opened', 'Incident opened', 'N0255T at Atlanta. Main wheel damaged on landing.'),
    event(10, -990, COORD, 'triage', 'Urgency set to high', 'The next affected flight is within 24 hours.'),
    event(10, -970, REVIEWER, 'part', 'Part number SYN-3240-15 confirmed'),
    event(10, -885, copperline.name, 'reply', `${copperline.name} replied`),
    event(10, approved, MANAGER, 'approved', `${copperline.name} approved for SYN-3240-15`, 'Only reply received, and its documents are complete.'),
    event(10, approved, 'Hub', 'eta', `Part ETA set to ${clock(at(180))}`, `${copperline.name} option approved. Estimated return to service ${clock(at(420))}.`),
    event(10, approved + 30, 'Courier', 'dispatch', 'SYN-3240-15 left the supplier', `Due at the aircraft ${clock(at(180))}.`),
  );
  const etaEvent = rows.audit_events.findIndex((e) => e.incident_id === 10 && e.type === 'eta') + 1;
  for (const l of rows.stakeholder_updates[0].lines) l.refs = [`e${etaEvent}`];

  // Seattle: just triaged, part number not confirmed, no contact given.
  const seattle = {
    id: 11, ref: 'AOG-1011', ...base, registration: 'N0831W', station: 'Seattle', fault: 'Cabin pressure controller fault', status: 'triaged',
    next_flight: 'RB 902', next_flight_at: at(1700), passengers: 58, grounded_at: at(-95), opened_at: at(-90), urgency: 'standard',
    urgency_reason: 'No affected flight within 24 hours and fewer than 100 passengers', triaged_at: at(-75),
  };
  rows.incidents.push(seattle);
  rows.part_demands.push({ id: 11, incident_id: 11, ...partBase, confirmed_by: null, part_number: 'SYN-2131-05', description: 'Cabin pressure controller', status: 'needed', confirmed_at: null, eta: null });
  rows.messages.push(note(seattle, 'N0831W at Seattle. Cabin pressure controller shows a fault on both channels. Looks like SYN-2131-05, needs confirming.', -90));
  rows.actions.push({ id: 3, incident_id: 11, key: 'confirm:11', title: 'Confirm part number SYN-2131-05', owner_role: 'reviewer', due_at: at(25), escalated_at: null });
  rows.sim_events.push({ incident_id: 11, due_at: at(25), kind: 'action_due', payload: { action_id: 3 } });
  rows.audit_events.push(
    event(11, -90, COORD, 'opened', 'Incident opened', 'N0831W at Seattle. Cabin pressure controller fault.'),
    event(11, -75, COORD, 'triage', 'Urgency set to standard', 'No affected flight within 24 hours and fewer than 100 passengers.'),
    event(11, -72, COORD, 'part', 'Part SYN-2131-05 added', '1 x Cabin pressure controller, to be confirmed.'),
  );
}
