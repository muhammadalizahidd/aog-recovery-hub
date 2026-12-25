import { insert, update } from './db.js';
import { Fail, addMin, clock, duration, money } from './util.js';
import {
  DEFAULT_WEIGHTS, DOCS, REQUIRED_DOCS, ROLES, STEPS,
  approvalBlocks, closingChecks, missingInfo, rankQuotes, suggestUrgency,
} from '../../shared/rules.js';
import { PERMISSIONS, can } from '../../shared/permissions.js';
import {
  addAction, advanceTo, begin, cancelScheduled, finish, finishAction, log, schedule, setEta, syncStatus, work,
} from './sim.js';
import { DALLAS_NOTE, OPERATOR, requestEmail } from './samples.js';

const STEP_LABEL = Object.fromEntries(STEPS);
const roleName = (r) => ROLES[r].replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase());
const DONE = ['closed', 'cancelled'];

/** Refuse anyone whose role is not in the permission table. */
export function allow(user, permission) {
  if (can(user.role, permission)) return;
  const { label, roles } = PERMISSIONS[permission];
  throw new Fail(403, `${label}: only the ${roles.map(roleName).join(' or ')} can do this`);
}

/** Wrap a write: check the role, lock the clock, run, commit. */
const act = (permission, minutes, fn) => async (db, user, args = {}) => {
  if (permission) allow(user, permission);
  return db.tx(async (q) => {
    const ctx = await begin(q, user);
    // Doing the work takes simulated time.
    if (minutes) await work(ctx, minutes);
    const result = await fn(ctx, args);
    await finish(ctx);
    return { result, drafts: ctx.drafts };
  });
};

const one = async (q, sql, params, what) => {
  const [row] = await q(sql, params);
  if (!row) throw new Fail(404, `${what} not found`);
  return row;
};
async function openIncident(ctx, id) {
  const i = await one(ctx.q, 'select * from aog.incidents where id = $1', [id], 'Incident');
  if (DONE.includes(i.status)) throw new Fail(409, `This incident is ${i.status}`);
  return i;
}
async function openPart(ctx, id) {
  const part = await one(ctx.q, 'select * from aog.part_demands where id = $1', [id], 'Part');
  return { part, incident: await openIncident(ctx, part.incident_id) };
}
async function openRequest(ctx, id) {
  const request = await one(
    ctx.q,
    `select r.*, s.name as supplier, to_jsonb(s) as supplier_row,
        coalesce((select jsonb_agg(distinct d.kind) from aog.documents d where d.request_id = r.id), '[]') as docs
       from aog.quote_requests r join aog.suppliers s on s.id = r.supplier_id where r.id = $1`, [id], 'Quote request');
  return { request, ...(await openPart(ctx, request.part_id)) };
}
async function openQuote(ctx, id) {
  const quote = await one(ctx.q, 'select * from aog.quotes where id = $1', [id], 'Quote');
  const rest = await openRequest(ctx, quote.request_id);
  return { ...rest, quote: { ...quote, docs: rest.request.docs } };
}
export async function getWeights(q) {
  const [row] = await q(`select value from aog.settings where key = 'weights'`);
  return row?.value ?? DEFAULT_WEIGHTS;
}

// ---------------------------------------------------------------- Incidents

export const createIncident = act('createIncident', 0, async (ctx, a) => {
  const [{ n }] = await ctx.q('select coalesce(max(id), 0) + 1 as n from aog.incidents');
  const story = a.registration === 'N0472R' && a.station === 'Dallas';
  const [i] = await insert(ctx.q, 'incidents', {
    ref: `AOG-${1000 + Number(n)}`, scenario: story ? 'dallas' : null, operator: OPERATOR,
    registration: a.registration, aircraft_type: a.aircraft_type, station: a.station, fault: a.fault,
    next_flight: a.next_flight, next_flight_at: a.next_flight_at, passengers: a.passengers, contact: a.contact,
    grounded_at: a.grounded_at ?? ctx.now, opened_at: ctx.now, owner: ctx.user.name,
  });
  if (new Date(i.grounded_at) > ctx.now) throw new Fail(400, 'Time grounded cannot be in the future');
  await log(ctx, i.id, 'opened', 'Incident opened', `${i.registration} at ${i.station}. ${i.fault}.`);
  if (a.note) {
    await insert(ctx.q, 'messages', {
      incident_id: i.id, kind: 'note', sender: 'Technician note', subject: `${i.registration} grounded`, body: a.note, sent_at: ctx.now,
    });
  }
  await addAction(ctx, i.id, 'triage', 'Set the urgency', 'coordinator', 20);
  if (a.part_number) await createPart(ctx, i, { part_number: a.part_number, description: a.part_description, quantity: a.quantity ?? 1 });
  return { id: i.id };
});

export const editIncident = act('editIncident', 0, async (ctx, { id, changes }) => {
  const before = await openIncident(ctx, id);
  const names = Object.keys(changes).filter((k) => {
    const [x, y] = [before[k], changes[k]].map((v) => (v instanceof Date ? v.getTime() : v));
    return (k.endsWith('_at') ? new Date(x ?? 0).getTime() !== new Date(y ?? 0).getTime() : x !== y);
  });
  if (!names.length) return;
  await update(ctx.q, 'incidents', id, Object.fromEntries(names.map((k) => [k, changes[k]])));
  await log(ctx, id, 'edited', 'Incident details changed', names.map((n) => `${n.replaceAll('_', ' ')}: ${show(before[n])} to ${show(changes[n])}`).join('; '));
});
const show = (v) => (v == null || v === '' ? 'empty' : v instanceof Date ? clock(v) : v);

export const triage = act('triage', 10, async (ctx, { id, urgency, reason }) => {
  const i = await openIncident(ctx, id);
  const s = suggestUrgency(i, ctx.now);
  const why = reason || (urgency === s.level ? s.rule : `Chosen by the coordinator. The rule suggested ${s.level}`);
  await update(ctx.q, 'incidents', id, { urgency, urgency_reason: why, triaged_at: i.triaged_at ?? ctx.now });
  await finishAction(ctx, id, 'triage');
  await syncStatus(ctx, id);
  await log(ctx, id, 'triage', `Urgency set to ${urgency}`, `${why}.`);
});

export const cancelIncident = act('cancelIncident', 0, async (ctx, { id, reason }) => {
  await openIncident(ctx, id);
  await update(ctx.q, 'incidents', id, { status: 'cancelled', cancel_reason: reason, closed_at: ctx.now });
  await ctx.q('delete from aog.sim_events where incident_id = $1', [id]);
  await ctx.q('update aog.actions set done_at = $2, done_by = $3 where incident_id = $1 and done_at is null', [id, ctx.now, ctx.user.name]);
  await ctx.q(`update aog.stakeholder_updates set status = 'superseded' where incident_id = $1 and status = 'draft'`, [id]);
  await log(ctx, id, 'cancelled', 'Incident cancelled', reason);
});

// -------------------------------------------------------------------- Parts

async function createPart(ctx, incident, p) {
  const [part] = await insert(ctx.q, 'part_demands', {
    incident_id: incident.id, part_number: p.part_number, description: p.description, quantity: p.quantity,
    condition: p.condition ?? 'Overhauled', required_docs: p.required_docs ?? REQUIRED_DOCS,
  });
  await addAction(ctx, incident.id, `confirm:${part.id}`, `Confirm part number ${part.part_number}`, 'reviewer', 45);
  await log(ctx, incident.id, 'part', `Part ${part.part_number} added`, `${part.quantity} x ${part.description}, to be confirmed.`);
  return part;
}
export const addPart = act('addPart', 0, async (ctx, { id, ...p }) => {
  const i = await openIncident(ctx, id);
  if (i.released_at) throw new Fail(409, 'The aircraft has already been released');
  const part = await createPart(ctx, i, p);
  await syncStatus(ctx, id);
  return { id: part.id };
});
export const removePart = act('addPart', 0, async (ctx, { id }) => {
  const { part, incident } = await openPart(ctx, id);
  if (!['needed', 'confirmed'].includes(part.status)) throw new Fail(409, 'Quotes have already been requested for this part');
  await ctx.q('delete from aog.part_demands where id = $1', [id]);
  await finishAction(ctx, incident.id, `confirm:${id}`);
  await syncStatus(ctx, incident.id);
  await log(ctx, incident.id, 'part', `Part ${part.part_number} removed`);
});
export const confirmPart = act('confirmPart', 15, async (ctx, { id, part_number }) => {
  const { part, incident } = await openPart(ctx, id);
  if (part.status !== 'needed') throw new Fail(409, 'This part number is already confirmed');
  await update(ctx.q, 'part_demands', id, { part_number, status: 'confirmed', confirmed_by: ctx.user.name, confirmed_at: ctx.now });
  await finishAction(ctx, incident.id, `confirm:${id}`);
  await log(ctx, incident.id, 'part', `Part number ${part_number} confirmed`, part_number !== part.part_number ? `Corrected from ${part.part_number}.` : null);
});

export const sendRequests = act('sendRequests', 10, async (ctx, { id, supplier_ids, deadline_minutes }) => {
  const { part, incident } = await openPart(ctx, id);
  if (!['confirmed', 'requested', 'quoted'].includes(part.status)) {
    throw new Fail(409, part.status === 'needed' ? 'A maintenance reviewer must confirm the part number first' : 'This part is already ordered');
  }
  const suppliers = await ctx.q('select * from aog.suppliers where id = any($1::int[])', [supplier_ids]);
  if (suppliers.length !== new Set(supplier_ids).size) throw new Fail(400, 'Unknown supplier');
  const asked = await ctx.q('select supplier_id from aog.quote_requests where part_id = $1', [id]);
  if (suppliers.some((s) => asked.some((a) => a.supplier_id === s.id))) throw new Fail(409, 'One of these suppliers has already been asked');
  const deadline_at = addMin(ctx.now, deadline_minutes);
  const requests = await insert(ctx.q, 'quote_requests', suppliers.map((s) => ({ part_id: id, supplier_id: s.id, sent_at: ctx.now, deadline_at })));
  await insert(ctx.q, 'messages', suppliers.map((s, n) => ({
    incident_id: incident.id, request_id: requests[n].id, kind: 'outbound', sender: incident.operator, recipient: s.name,
    ...requestEmail(s, part, incident), sent_at: ctx.now,
  })));
  const events = requests.flatMap((r) => {
    const s = suppliers.find((x) => x.id === r.supplier_id);
    // In the Dallas story, Halden never answers.
    const silent = incident.scenario === 'dallas' && s.id === 3;
    return [
      !silent && { incident_id: incident.id, due_at: addMin(ctx.now, s.profile.reply), kind: 'reply', payload: { request_id: r.id } },
      { incident_id: incident.id, due_at: deadline_at, kind: 'rfq_deadline', payload: { request_id: r.id } },
    ].filter(Boolean);
  });
  await insert(ctx.q, 'sim_events', events);
  if (part.status === 'confirmed') await update(ctx.q, 'part_demands', id, { status: 'requested' });
  await syncStatus(ctx, incident.id);
  await log(ctx, incident.id, 'request', `Quote requests sent to ${suppliers.length} supplier${suppliers.length === 1 ? '' : 's'}`,
    `${suppliers.map((s) => s.name).join(', ')}. Replies due ${clock(deadline_at)}. Simulated, nothing left this app.`);
});

// ------------------------------------------------------------------- Quotes

export const confirmQuote = act('confirmQuote', 0, async (ctx, { request_id, ...v }) => {
  const { request, part, incident } = await openRequest(ctx, request_id);
  if (request.status !== 'replied') throw new Fail(409, 'This supplier has not replied yet');
  const values = {
    part_number: v.part_number, price_cents: Math.round(v.price * 100), lead_minutes: Math.round(v.lead_hours * 60), condition: v.condition,
    location: v.location, shipping_risk: v.shipping_risk, shipping_note: v.shipping_note,
    valid_until: addMin(request.replied_at, v.valid_hours * 60), confirmed_by: ctx.user.name,
  };
  const [existing] = await ctx.q('select * from aog.quotes where request_id = $1', [request_id]);
  if (existing && existing.status !== 'confirmed') throw new Fail(409, `This quote is already ${existing.status}`);
  const quote = existing ? await update(ctx.q, 'quotes', existing.id, values) : (await insert(ctx.q, 'quotes', { request_id, ...values }))[0];
  if (part.status === 'requested') await update(ctx.q, 'part_demands', part.id, { status: 'quoted' });
  if (!existing) await addAction(ctx, incident.id, `review:${quote.id}`, `Review documents from ${request.supplier}`, 'reviewer', 120);
  await log(ctx, incident.id, 'quote', `Quote from ${request.supplier} ${existing ? 'corrected' : 'confirmed'}`,
    `${money(values.price_cents)}, ${duration(values.lead_minutes)} to the aircraft.`);
  return { id: quote.id };
});

export const requestDocs = act('requestDocs', 0, async (ctx, { request_id }) => {
  const { request, part, incident } = await openRequest(ctx, request_id);
  const absent = part.required_docs.filter((d) => !request.docs.includes(d));
  if (!absent.length) throw new Fail(409, 'All required documents are on file');
  const [asked] = await ctx.q(`select id from aog.sim_events where kind = 'follow_up' and (payload->>'request_id')::int = $1`, [request_id]);
  if (asked) throw new Fail(409, 'You have already asked. The supplier is looking');
  const names = absent.map((d) => DOCS[d].toLowerCase()).join(', ');
  await insert(ctx.q, 'messages', {
    incident_id: incident.id, request_id, kind: 'outbound', sender: incident.operator, recipient: request.supplier,
    subject: `Missing document, ${part.part_number}`,
    body: `Hello,\n\nPlease send the ${names} for ${part.part_number}. We cannot approve the quote without it.\n\nAOG desk, ${incident.operator}`, sent_at: ctx.now,
  });
  await schedule(ctx, incident.id, 240, 'follow_up', { request_id, docs: absent });
  await log(ctx, incident.id, 'request', `Asked ${request.supplier} for the ${names}`, 'Simulated, nothing left this app.');
});

export const reviewDocs = act('reviewDocs', 0, async (ctx, { id }) => {
  const { quote, request, incident } = await openQuote(ctx, id);
  if (quote.status !== 'confirmed') throw new Fail(409, `This quote is ${quote.status}`);
  if (!quote.docs.length) throw new Fail(409, 'There are no documents to review');
  await update(ctx.q, 'quotes', id, { docs_reviewed_by: ctx.user.name, docs_reviewed_at: ctx.now });
  await finishAction(ctx, incident.id, `review:${id}`);
  await log(ctx, incident.id, 'document', `Documents from ${request.supplier} reviewed`, `${quote.docs.length} on file: ${quote.docs.map((d) => DOCS[d] ?? 'Other').join(', ')}.`);
});

async function snapshot(ctx, quote, part, supplier) {
  const rows = await ctx.q(
    `select q.*, coalesce((select jsonb_agg(distinct d.kind) from aog.documents d where d.request_id = q.request_id), '[]') as docs
       from aog.quotes q join aog.quote_requests r on r.id = q.request_id
      where r.part_id = $1 and q.status in ('confirmed','approved')`, [part.id]);
  const weights = await getWeights(ctx.q);
  const ranked = rankQuotes(rows, part.required_docs, weights);
  const mine = ranked.find((r) => r.id === quote.id);
  return {
    supplier, price_cents: quote.price_cents, lead_minutes: quote.lead_minutes, docs: quote.docs, weights,
    score: mine.total.toFixed(1), rank: ranked.indexOf(mine) + 1, of: ranked.length,
  };
}

export const approveQuote = act('decideQuote', 15, async (ctx, { id, reason }) => {
  const { quote, request, part, incident } = await openQuote(ctx, id);
  if (quote.status !== 'confirmed' || part.status !== 'quoted') throw new Fail(409, 'This option is no longer open for approval');
  const blocks = approvalBlocks(quote, part, ctx.now);
  if (blocks.length) throw new Fail(409, `Cannot approve ${request.supplier}. ${blocks.join('. ')}.`);
  const snap = await snapshot(ctx, quote, part, request.supplier);
  await insert(ctx.q, 'approvals', { incident_id: incident.id, quote_id: id, decision: 'approved', reason, decided_by: ctx.user.name, decided_at: ctx.now, snapshot: snap });
  await update(ctx.q, 'quotes', id, { status: 'approved' });
  await update(ctx.q, 'part_demands', part.id, { status: 'ordered' });
  // The other suppliers for this part no longer need chasing.
  const others = await ctx.q('select r.id, q.id as quote_id from aog.quote_requests r left join aog.quotes q on q.request_id = r.id where r.part_id = $1 and r.id <> $2', [part.id, request.id]);
  for (const o of others) {
    await finishAction(ctx, incident.id, `chase:${o.id}`);
    if (o.quote_id) await finishAction(ctx, incident.id, `review:${o.quote_id}`);
    await cancelScheduled(ctx, incident.id, 'rfq_deadline', 'request_id', o.id);
  }
  await log(ctx, incident.id, 'approved', `${request.supplier} approved for ${part.part_number}`, `${money(quote.price_cents)}, score ${snap.score}. ${reason}`);
  await setEta(ctx, incident.id, part.id, addMin(ctx.now, quote.lead_minutes), `${request.supplier} option approved`);
  await syncStatus(ctx, incident.id);
  if (!incident.approved_at) await update(ctx.q, 'incidents', incident.id, { approved_at: ctx.now });
  await schedule(ctx, incident.id, Math.min(30, quote.lead_minutes / 2), 'dispatch', { part_id: part.id });
  if (incident.scenario === 'dallas') await schedule(ctx, incident.id, 370, 'courier_delay', { part_id: part.id, minutes: 180 });
  await schedule(ctx, incident.id, quote.lead_minutes, 'arrival', { part_id: part.id });
  ctx.drafts.push({ incidentId: incident.id, kind: 'status' });
});

export const rejectQuote = act('decideQuote', 0, async (ctx, { id, reason }) => {
  const { quote, request, part, incident } = await openQuote(ctx, id);
  if (quote.status !== 'confirmed') throw new Fail(409, 'This option is no longer open');
  const snap = await snapshot(ctx, quote, part, request.supplier);
  await insert(ctx.q, 'approvals', { incident_id: incident.id, quote_id: id, decision: 'rejected', reason, decided_by: ctx.user.name, decided_at: ctx.now, snapshot: snap });
  await update(ctx.q, 'quotes', id, { status: 'rejected' });
  await finishAction(ctx, incident.id, `review:${id}`);
  await log(ctx, incident.id, 'rejected', `${request.supplier} rejected for ${part.part_number}`, reason);
});

/** The approved option fell through: return the part to sourcing. */
export const withdrawOrder = act('withdrawOrder', 0, async (ctx, { id, reason }) => {
  const { part, incident } = await openPart(ctx, id);
  if (!['ordered', 'dispatched'].includes(part.status)) throw new Fail(409, 'There is no open order to withdraw');
  const [q] = await ctx.q(
    `update aog.quotes set status = 'withdrawn' where status = 'approved'
       and request_id in (select id from aog.quote_requests where part_id = $1) returning request_id`, [id]);
  await ctx.q(`delete from aog.sim_events where incident_id = $1 and (payload->>'part_id')::int = $2`, [incident.id, id]);
  await update(ctx.q, 'part_demands', id, { status: 'quoted', eta: null });
  await update(ctx.q, 'incidents', incident.id, { part_eta: null, rts_eta: null });
  await ctx.q(`update aog.stakeholder_updates set status = 'superseded' where incident_id = $1 and status = 'draft'`, [incident.id]);
  await syncStatus(ctx, incident.id);
  const [s] = await ctx.q('select s.name from aog.suppliers s join aog.quote_requests r on r.supplier_id = s.id where r.id = $1', [q.request_id]);
  await log(ctx, incident.id, 'withdrawn', `Order with ${s.name} withdrawn`, reason);
});

// ------------------------------------------------- Receipt, release, closing

export const receivePart = act('receivePart', 0, async (ctx, { id }) => {
  const { part, incident } = await openPart(ctx, id);
  if (part.status !== 'arrived') throw new Fail(409, 'This part has not arrived');
  await update(ctx.q, 'part_demands', id, { status: 'received' });
  await finishAction(ctx, incident.id, `receive:${id}`);
  await log(ctx, incident.id, 'received', `${part.part_number} received`, 'Part number, quantity and documents checked against the order.');
  if ((await syncStatus(ctx, incident.id)) === 'received') await update(ctx.q, 'incidents', incident.id, { received_at: ctx.now });
});

export const recordRelease = act('recordRelease', 220, async (ctx, { id, reference }) => {
  const i = await openIncident(ctx, id);
  if (i.status !== 'received') throw new Fail(409, 'All parts must be received first');
  if (i.released_at) throw new Fail(409, 'The release is already recorded');
  await update(ctx.q, 'incidents', id, { released_at: ctx.now, release_ref: reference });
  await log(ctx, id, 'released', 'Aircraft released to service outside the hub', `Reference ${reference}. The hub records this. It does not certify it.`);
  ctx.drafts.push({ incidentId: id, kind: 'final' });
});

export const closeIncident = act('closeIncident', 0, async (ctx, { id }) => {
  const incident = await openIncident(ctx, id);
  const load = (t) => ctx.q(`select * from aog.${t} where incident_id = $1`, [id]);
  const checks = closingChecks({ incident, parts: await load('part_demands'), actions: await load('actions'), updates: await load('stakeholder_updates') });
  const failed = checks.filter((c) => !c.ok);
  if (failed.length) throw new Fail(409, `Cannot close yet. Outstanding: ${failed.map((c) => c.label).join('; ')}`);
  await update(ctx.q, 'incidents', id, { status: 'closed', closed_at: ctx.now });
  await ctx.q('delete from aog.sim_events where incident_id = $1', [id]);
  await log(ctx, id, 'closed', 'Incident closed');
});

// ----------------------------------------------------- Actions and updates

export const createAction = act('manageActions', 0, async (ctx, { id, title, owner_role, due_minutes }) => {
  await openIncident(ctx, id);
  await addAction(ctx, id, null, title, owner_role, due_minutes);
  await log(ctx, id, 'action', `Action added: ${title}`, `${ROLES[owner_role]}, due ${clock(addMin(ctx.now, due_minutes))}.`);
});
export const completeAction = act('manageActions', 0, async (ctx, { id }) => {
  const a = await one(ctx.q, 'select * from aog.actions where id = $1', [id], 'Action');
  await openIncident(ctx, a.incident_id);
  if (a.done_at) return;
  if (a.owner_role !== ctx.user.role && ctx.user.role !== 'manager') throw new Fail(403, `This action belongs to the ${roleName(a.owner_role)}`);
  if (/^(triage|confirm:|review:|receive:)/.test(a.key ?? '')) throw new Fail(409, 'This closes by itself when the step is done');
  await update(ctx.q, 'actions', id, { done_at: ctx.now, done_by: ctx.user.name });
  await cancelScheduled(ctx, a.incident_id, 'action_due', 'action_id', id);
  await log(ctx, a.incident_id, 'action', `Action done: ${a.title}`);
});

export const editUpdate = act('draftUpdate', 0, async (ctx, { id, subject, lines }) => {
  const u = await one(ctx.q, 'select * from aog.stakeholder_updates where id = $1', [id], 'Update');
  if (u.status !== 'draft') throw new Fail(409, 'Only drafts can be edited');
  // Text a person changed no longer rests on the sources the draft cited.
  const merged = lines.map((text) => u.lines.find((l) => l.text === text) ?? { text, refs: [], edited_by: ctx.user.name });
  await update(ctx.q, 'stakeholder_updates', id, { subject, lines: merged });
  await log(ctx, u.incident_id, 'edited', 'Customer update draft edited');
});
export const approveUpdate = act('approveUpdate', 0, async (ctx, { id }) => {
  const u = await one(ctx.q, 'select * from aog.stakeholder_updates where id = $1', [id], 'Update');
  const i = await openIncident(ctx, u.incident_id);
  if (u.status !== 'draft') throw new Fail(409, 'This update is no longer a draft');
  await update(ctx.q, 'stakeholder_updates', id, { status: 'sent', approved_by: ctx.user.name, approved_at: ctx.now });
  await insert(ctx.q, 'messages', {
    incident_id: i.id, kind: 'outbound', sender: i.operator, recipient: 'Customer', subject: u.subject, body: u.lines.map((l) => l.text).join('\n\n'), sent_at: ctx.now,
  });
  await log(ctx, i.id, 'update', `Customer update approved and sent: ${u.subject}`, 'Simulated, nothing left this app.');
});

export const addDocument = act('addDocument', 0, async (ctx, { request_id, kind, filename, mime, content }) => {
  const { request, incident } = await openRequest(ctx, request_id);
  if (request.status !== 'replied') throw new Fail(409, 'This supplier has not replied yet');
  await insert(ctx.q, 'documents', { incident_id: incident.id, request_id, kind, filename, mime, content, added_by: ctx.user.name, added_at: ctx.now });
  await ctx.q('update aog.quotes set docs_reviewed_at = null, docs_reviewed_by = null where request_id = $1', [request_id]);
  await log(ctx, incident.id, 'document', `${DOCS[kind] ?? 'Document'} added for ${request.supplier}`, `${filename}. The documents need a new review.`);
});

export const saveWeights = act('saveWeights', 0, async (ctx, { weights }) => {
  await ctx.q(`insert into aog.settings (key, value) values ('weights', $1) on conflict (key) do update set value = excluded.value`, [JSON.stringify(weights)]);
  await log(ctx, null, 'settings', 'Ranking weights changed', Object.entries(weights).map(([k, v]) => `${k} ${v}%`).join(', '));
});

// -------------------------------------------------------------- Simulation

const NEXT_SQL = `select e.due_at, e.kind, e.incident_id from aog.sim_events e
  where e.kind <> 'action_due' and ($1::int is null or e.incident_id = $1) order by e.due_at, e.id limit 1`;

export const advance = act(null, 0, async (ctx, { minutes, incident_id = null, stop = false }) => {
  let target = minutes ? addMin(ctx.now, minutes) : null;
  let stopped = false;
  if (!minutes || stop) {
    const [e] = await ctx.q(NEXT_SQL, [incident_id]);
    if (!e && !minutes) throw new Fail(409, 'Nothing is scheduled. A person has the next step');
    if (e && (!target || new Date(e.due_at) <= target)) {
      target = new Date(Math.max(new Date(e.due_at), ctx.now));
      stopped = true;
    }
  }
  await advanceTo(ctx, target);
  const [last] = stopped ? await ctx.q('select title from aog.audit_events where at = $1 and ($2::int is null or incident_id = $2) order by id desc limit 1', [ctx.now, incident_id]) : [];
  return { stopped, event: last?.title };
});

// ------------------------------------------------------------------- Reads

const agg = (select, order = 't.id') => `(select coalesce(jsonb_agg(to_jsonb(t) order by ${order}), '[]') from (${select}) t)`;

export async function getIncident(q, id) {
  const [row] = await q(
    `select jsonb_build_object(
      'now', (select now from aog.sim_state where id = 1),
      'weights', (select value from aog.settings where key = 'weights'),
      'incident', to_jsonb(i),
      'parts', ${agg('select * from aog.part_demands where incident_id = i.id')},
      'requests', ${agg(`select r.*, s.name as supplier, s.city,
          (select to_jsonb(q) from aog.quotes q where q.request_id = r.id) as quote,
          coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'kind', d.kind, 'filename', d.filename) order by d.id) from aog.documents d where d.request_id = r.id), '[]') as documents,
          exists (select 1 from aog.sim_events e where e.kind = 'follow_up' and (e.payload->>'request_id')::int = r.id) as asked
        from aog.quote_requests r join aog.suppliers s on s.id = r.supplier_id join aog.part_demands p on p.id = r.part_id where p.incident_id = i.id`)},
      'messages', ${agg('select * from aog.messages where incident_id = i.id')},
      'approvals', ${agg('select * from aog.approvals where incident_id = i.id')},
      'actions', ${agg('select * from aog.actions where incident_id = i.id', '(t.done_at is not null), t.due_at, t.id')},
      'etas', ${agg('select * from aog.eta_changes where incident_id = i.id')},
      'updates', ${agg('select * from aog.stakeholder_updates where incident_id = i.id')},
      'ai', ${agg('select * from aog.ai_outputs where incident_id = i.id')},
      'events', ${agg('select * from aog.audit_events where incident_id = i.id')}
    ) as d from aog.incidents i where i.id = $1`, [id]);
  if (!row) throw new Fail(404, 'Incident not found');
  const d = row.d;
  d.weights ??= DEFAULT_WEIGHTS;
  for (const r of d.requests) {
    const part = d.parts.find((p) => p.id === r.part_id);
    if (!r.quote) continue;
    r.quote.docs = [...new Set(r.documents.map((x) => x.kind))];
    r.quote.blocks = approvalBlocks(r.quote, part, d.now);
  }
  d.suggested = suggestUrgency(d.incident, d.now);
  d.missing = DONE.includes(d.incident.status) ? [] : missingInfo(d.incident, d.parts);
  d.checks = closingChecks(d);
  d.next = nextMove(d);
  return d;
}

/** The single most useful thing to do next, and whose job it is. */
export function nextMove(d) {
  const { incident: i, parts, requests, updates, checks } = d;
  const move = (key, role, text, extra) => ({ key, role, text, ...extra });
  if (DONE.includes(i.status)) return move('done', null, i.status === 'closed' ? 'This incident is closed.' : 'This incident was cancelled.');
  if (!i.urgency) return move('triage', 'coordinator', 'Set the urgency.');
  if (!parts.length) return move('add_part', 'coordinator', 'Add the part that is needed.');

  const part = parts.find((p) => p.status === 'needed');
  if (part) return move('confirm_part', 'reviewer', `Confirm part number ${part.part_number}.`, { part_id: part.id });
  const ready = parts.find((p) => p.status === 'confirmed');
  if (ready) return move('send_requests', 'coordinator', `Ask suppliers for ${ready.part_number}.`, { part_id: ready.id });

  for (const p of parts.filter((x) => ['requested', 'quoted'].includes(x.status))) {
    const mine = requests.filter((r) => r.part_id === p.id);
    const unread = mine.find((r) => r.status === 'replied' && !r.quote);
    if (unread) return move('read_quote', 'coordinator', `Read the reply from ${unread.supplier}.`, { part_id: p.id, request_id: unread.id });
    const open = mine.filter((r) => r.quote?.status === 'confirmed');
    const approvable = open.find((r) => !r.quote.blocks.length);
    if (approvable) return move('approve', 'manager', `Choose a supplier for ${p.part_number}.`, { part_id: p.id });
    const review = open.find((r) => r.quote.blocks.length === 1 && !r.quote.docs_reviewed_at);
    if (review) return move('review_docs', 'reviewer', `Review the documents from ${review.supplier}.`, { part_id: p.id, quote_id: review.quote.id });
    const waiting = mine.filter((r) => r.status === 'sent' || r.asked).length;
    if (waiting) return move('wait', null, `Waiting for ${waiting} supplier repl${waiting === 1 ? 'y' : 'ies'}.`);
    return move('blocked', 'coordinator', `No option for ${p.part_number} can be approved yet.`, { part_id: p.id });
  }
  const draft = updates.find((u) => u.status === 'draft');
  if (draft) return move('approve_update', 'manager', 'Check and approve the customer update.', { update_id: draft.id });
  const arrived = parts.find((p) => p.status === 'arrived');
  if (arrived) return move('receive', 'reviewer', `Check ${arrived.part_number} against the order.`, { part_id: arrived.id });
  if (i.status !== 'received') return move('wait', null, `Part on its way. Due ${clock(i.part_eta)}.`);
  if (!i.released_at) return move('release', 'reviewer', 'Record the release once the aircraft is signed off.');
  if (checks.every((c) => c.ok)) return move('close', 'coordinator', 'Everything is done. Close the incident.');
  if (!checks[3].ok) return move('draft_final', 'coordinator', 'Draft the final customer update.');
  return move('actions', 'coordinator', 'Finish the open actions.');
}

const openRows = (q) => q(
  `select i.*, (select count(*)::int from aog.actions a where a.incident_id = i.id and a.done_at is null and a.escalated_at is not null) as overdue,
      (select string_agg(p.part_number || ' ' || p.description, ', ' order by p.id) from aog.part_demands p where p.incident_id = i.id) as part
     from aog.incidents i where i.status not in ('closed','cancelled')
    order by case i.urgency when 'critical' then 0 when 'high' then 1 when 'standard' then 2 else 0 end, i.grounded_at`);

/** Open incidents, each with its next step and the role it is waiting for. */
export async function listIncidents(q) {
  const rows = await openRows(q);
  const next = await Promise.all(rows.map(async (i) => (await getIncident(q, i.id)).next));
  return rows.map((i, n) => ({ ...i, next: next[n] }));
}

export const listParts = (q) => q(
  `select p.*, i.registration, i.station, i.urgency, i.ref, i.scenario, i.operator,
      ${agg('select r.id, r.status, r.supplier_id, r.deadline_at, s.name as supplier from aog.quote_requests r join aog.suppliers s on s.id = r.supplier_id where r.part_id = p.id')} as requests
     from aog.part_demands p join aog.incidents i on i.id = p.incident_id
    where i.status not in ('closed','cancelled') order by i.grounded_at, p.id`);

export async function getSummary(q) {
  const [row] = await q(`select
    (select now from aog.sim_state where id = 1) as now,
    ${agg(`select id, ref, registration, station, fault, status, grounded_at, triaged_at, approved_at, received_at, released_at, closed_at, urgency, cancel_reason
           from aog.incidents where status in ('closed','cancelled')`, 't.closed_at desc')} as history,
    ${agg(`select id, status, grounded_at from aog.incidents where status not in ('closed','cancelled')`)} as open,
    ${agg(`select a.id, a.title, a.owner_role, a.due_at, i.id as incident_id, i.registration from aog.actions a join aog.incidents i on i.id = a.incident_id
           where a.done_at is null and a.escalated_at is not null`, 't.due_at')} as overdue`);
  const mins = (a, b) => (new Date(b) - new Date(a)) / 60000;
  const closed = row.history.filter((h) => h.released_at);
  const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0);
  return {
    ...row,
    average_minutes: Math.round(mean(closed.map((h) => mins(h.grounded_at, h.released_at)))),
    stages: [
      ['Triage', 'grounded_at', 'triaged_at'], ['Sourcing', 'triaged_at', 'approved_at'],
      ['Delivery', 'approved_at', 'received_at'], ['Fitting and checks', 'received_at', 'released_at'],
    ].map(([label, a, b]) => ({ label, minutes: Math.round(mean(closed.map((h) => mins(h[a], h[b])))) })),
    steps: STEPS.slice(0, -1).map(([key]) => ({ key, label: STEP_LABEL[key], count: row.open.filter((o) => o.status === key).length })),
  };
}

export { DALLAS_NOTE };
