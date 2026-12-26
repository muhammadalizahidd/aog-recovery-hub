import { insert, update } from './db.js';
import { Fail, addMin, clock, duration, money } from './util.js';
import {
  DEFAULT_WEIGHTS, DOCS, REQUIRED_DOCS, ROLES, STEPS,
  approvalBlocks, closingChecks, missingInfo, rankQuotes, suggestUrgency,
} from '../../shared/rules.js';
import { PERMISSIONS, actsAs, can, rolesOf } from '../../shared/permissions.js';
import { STEP_KEYS, isOrdered, nextMove, progress } from '../../shared/flow.js';
import { partImpact, quoteImpact, reportImpact } from '../../shared/impact.js';
import { addAction, begin, finish, finishAction, flag, log, outside, setEta, settle, syncEta, syncStatus } from './core.js';
import { OPERATOR, replyEmail, requestEmail, supplierReplies } from './samples.js';
import { parseReply } from './parse.js';

const STEP_LABEL = Object.fromEntries(STEPS);
const roleName = (r) => ROLES[r].replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase());
const DONE = ['closed', 'cancelled'];
const docNames = (kinds) => kinds.map((k) => (DOCS[k] ?? 'other document').toLowerCase()).join(', ');

/** Refuse anyone whose role is not in the permission table. */
export function allow(user, permission) {
  if (can(user.role, permission)) return;
  const { label, roles } = PERMISSIONS[permission];
  throw new Fail(403, `${label}: only the ${roles.map(roleName).join(' or ')} can do this`);
}

/** Wrap a write: check the role, lock the desk, run, commit. `now` lets the sample data be written in the past. */
export const act = (permission, fn) => async (db, user, { version, ...args } = {}, { now } = {}) => {
  allow(user, permission);
  return db.tx(async (q) => {
    const ctx = await begin(q, user, { now, version, as: actsAs(user.role, permission) });
    const result = await fn(ctx, args);
    await finish(ctx);
    return { result: { ...result, ...(ctx.saved != null && { version: ctx.saved }) }, drafts: ctx.drafts.map((d) => ({ ...d, now })) };
  });
};

export const one = async (q, sql, params, what) => {
  const [row] = await q(sql, params);
  if (!row) throw new Fail(404, `${what} not found`);
  return row;
};
const CONFLICT = 'Someone else changed this incident while you were working. Check the latest values, then save again';

/** Load an incident for a change. Refuses finished incidents, and changes based on an old version. */
async function openIncident(ctx, id, { quiet } = {}) {
  const i = await one(ctx.q, 'select * from aog.incidents where id = $1', [id], 'Incident');
  if (DONE.includes(i.status)) throw new Fail(409, `This incident is ${i.status}. The duty manager can reopen it`);
  if (ctx.version != null && ctx.version !== i.version) throw new Fail(409, CONFLICT, 'conflict');
  // Tasks do not change the facts, so they do not disturb somebody who is editing.
  if (!quiet) {
    ctx.saved = i.version + 1;
    await update(ctx.q, 'incidents', id, { version: ctx.saved });
  }
  return i;
}
async function openPart(ctx, id) {
  const part = await one(ctx.q, 'select * from aog.part_demands where id = $1', [id], 'Part');
  return { part, incident: await openIncident(ctx, part.incident_id) };
}
async function openRequest(ctx, id) {
  const request = await one(
    ctx.q,
    `select r.*, s.name as supplier,
        coalesce((select jsonb_agg(distinct d.kind) from aog.documents d where d.request_id = r.id and d.rejected_reason is null), '[]') as docs
       from aog.quote_requests r join aog.suppliers s on s.id = r.supplier_id where r.id = $1`, [id], 'Quote request');
  if (request.outdated_at) throw new Fail(409, 'This request was replaced by a newer one');
  return { request, ...(await openPart(ctx, request.part_id)) };
}
async function openQuote(ctx, id) {
  const quote = await one(ctx.q, 'select * from aog.quotes where id = $1', [id], 'Quote');
  const rest = await openRequest(ctx, quote.request_id);
  return { ...rest, quote: { ...quote, docs: rest.request.docs } };
}
const readSettings = (v) => ({ weights: v.weights ?? DEFAULT_WEIGHTS, second_person: v.second_person ?? false });
export const getSettings = async (q) => readSettings(Object.fromEntries((await q('select key, value from aog.settings')).map((r) => [r.key, r.value])));

/** After a correction, mark the steps that were finished and rest on the old value. */
async function review(ctx, before, steps, reason) {
  const done = before.steps.filter((s) => s.state === 'done' || s.state === 'attention').map((s) => s.key);
  const needs = Object.fromEntries(steps.filter((k) => done.includes(k)).map((k) => [k, reason]));
  if (Object.keys(needs).length) await flag(ctx, before.incident.id, needs);
}
const show = (k, v) => (v == null || v === '' ? 'empty' : k.endsWith('_at') ? clock(v) : k === 'required_docs' ? docNames(v) : k === 'price_cents' ? money(v) : k === 'lead_minutes' ? duration(v) : v);
const FIELD = { price_cents: 'price', lead_minutes: 'time to aircraft', next_flight_at: 'departure', grounded_at: 'time grounded', required_docs: 'required documents' };
const listChanges = (keys, before, after) => keys.map((k) => `${FIELD[k] ?? k.replaceAll('_', ' ')}: ${show(k, before[k])} to ${show(k, after[k])}`).join('; ');

// ---------------------------------------------------------------- Incidents

async function refuseDouble(ctx, registration, except = 0) {
  const [other] = await ctx.q(`select ref from aog.incidents where registration = $1 and id <> $2 and status not in ('closed','cancelled')`, [registration, except]);
  if (other) throw new Fail(409, `${registration} already has an open incident, ${other.ref}`);
}

export const createIncident = act('createIncident', async (ctx, a) => {
  await refuseDouble(ctx, a.registration);
  const grounded_at = a.grounded_at ?? ctx.now;
  if (new Date(grounded_at) > ctx.now) throw new Fail(400, 'Time grounded cannot be in the future');
  // The reference follows the id, so the reference of a deleted incident is never used again.
  const [{ n }] = await ctx.q(`select nextval(pg_get_serial_sequence('aog.incidents', 'id')) as n`);
  const s = suggestUrgency(a, ctx.now);
  const urgency = a.urgency ?? s.level;
  const why = urgency === s.level ? s.rule : `Chosen by ${ctx.user.name}. The rule suggested ${s.level}`;
  const [i] = await insert(ctx.q, 'incidents', {
    id: Number(n), ref: `AOG-${1000 + Number(n)}`, operator: OPERATOR, registration: a.registration, aircraft_type: a.aircraft_type, station: a.station, fault: a.fault,
    next_flight: a.next_flight, next_flight_at: a.next_flight_at, passengers: a.passengers, contact: a.contact,
    grounded_at, opened_at: ctx.now, owner: ctx.user.name, status: 'triaged', urgency, urgency_reason: why, triaged_at: ctx.now,
  });
  log(ctx, i.id, 'opened', 'Incident opened', `${i.registration} at ${i.station}. ${i.fault}.`);
  log(ctx, i.id, 'triage', `Urgency set to ${urgency}`, `${why}.`);
  if (a.note) {
    await insert(ctx.q, 'messages', { incident_id: i.id, kind: 'note', sender: 'Technician note', subject: `${i.registration} grounded`, body: a.note, sent_at: ctx.now });
  }
  if (a.report_id) await ctx.q('update aog.reports set incident_id = $2 where id = $1 and incident_id is null', [a.report_id, i.id]);
  if (a.part_number) await createPart(ctx, i, { part_number: a.part_number, description: a.part_description, quantity: a.quantity ?? 1 });
  return { id: i.id };
});

/** Correct the report. Anything that rests on the old facts is updated or marked for another look. */
export const editIncident = act('editIncident', async (ctx, { id, changes, cancel_order }) => {
  await openIncident(ctx, id);
  const before = await getIncident(ctx.q, id, ctx.now);
  const { urgency, ...facts } = changes;
  const effect = reportImpact(before, facts);
  const { keys } = effect;
  if (keys.includes('registration')) await refuseDouble(ctx, facts.registration, id);
  if (keys.includes('grounded_at') && new Date(facts.grounded_at) > ctx.now) throw new Fail(400, 'Time grounded cannot be in the future');
  if (effect.orders.length) mayCancelOrder(ctx, cancel_order);
  if (keys.length) {
    await update(ctx.q, 'incidents', id, Object.fromEntries(keys.map((k) => [k, facts[k]])));
    log(ctx, id, 'edited', 'Report corrected', `${listChanges(keys, before.incident, facts)}.`);
  }
  const incident = { ...before.incident, ...facts };
  const s = suggestUrgency(incident, ctx.now);
  if (urgency && (urgency !== before.incident.urgency || !before.incident.urgency)) {
    const why = urgency === s.level ? s.rule : `Chosen by ${ctx.user.name}. The rule suggested ${s.level}`;
    await update(ctx.q, 'incidents', id, { urgency, urgency_reason: why, triaged_at: before.incident.triaged_at ?? ctx.now });
    await syncStatus(ctx, id);
    log(ctx, id, 'triage', `Urgency set to ${urgency}`, `${why}.`);
  }
  if (urgency) await settle(ctx, id, 'report');
  else if (keys.some((k) => ['next_flight_at', 'passengers'].includes(k)) && s.level !== before.incident.urgency) {
    await flag(ctx, id, { report: `The suggested urgency is now ${s.level}. Check the level.` });
  }
  for (const p of effect.requote) await askAgain(ctx, before, p, incident, 'The station was corrected, so the suppliers were asked again.');
  if (effect.redraft) await rewriteDraft(ctx, before, 'The report was corrected after this update was edited. Check the text.');
  else if (effect.sent) ctx.drafts.push({ incidentId: id, kind: before.incident.released_at ? 'final' : 'correction' });
});

/** An unsent update is written again from the new facts, unless a person has edited it. */
async function rewriteDraft(ctx, before, reason) {
  const draft = before.updates.find((u) => u.status === 'draft');
  if (!draft) return;
  if (draft.lines.some((l) => l.edited_by)) await flag(ctx, before.incident.id, { [draft.kind === 'final' ? 'close' : 'update']: reason });
  else ctx.drafts.push({ incidentId: before.incident.id, kind: draft.kind });
}

const endDrafts = (ctx, id, where = '') => ctx.q(`update aog.stakeholder_updates set status = 'superseded' where incident_id = $1 and status = 'draft' ${where}`, [id]);

export const cancelIncident = act('cancelIncident', async (ctx, { id, reason }) => {
  await openIncident(ctx, id);
  await update(ctx.q, 'incidents', id, { status: 'cancelled', cancel_reason: reason, closed_at: ctx.now, needs: {} });
  await ctx.q('update aog.actions set done_at = $2, done_by = $3 where incident_id = $1 and done_at is null', [id, ctx.now, ctx.user.name]);
  await endDrafts(ctx, id);
  log(ctx, id, 'cancelled', 'Incident cancelled', reason);
});

export const reopenIncident = act('reopenIncident', async (ctx, { id, reason }) => {
  const i = await one(ctx.q, 'select * from aog.incidents where id = $1', [id], 'Incident');
  if (!DONE.includes(i.status)) throw new Fail(409, 'This incident is already open');
  await refuseDouble(ctx, i.registration, id);
  ctx.saved = i.version + 1;
  await update(ctx.q, 'incidents', id, { status: 'opened', closed_at: null, cancel_reason: null, version: ctx.saved, needs: i.status === 'closed' ? { close: `Reopened: ${reason}` } : {} });
  await syncStatus(ctx, id);
  log(ctx, id, 'reopened', 'Incident reopened', reason);
});

/** For an incident that should never have been there. Real work is cancelled or closed, and stays on record. */
export const deleteIncident = act('deleteIncident', async (ctx, { id }) => {
  const i = await one(ctx.q, 'select * from aog.incidents where id = $1', [id], 'Incident');
  if (i.status !== 'cancelled') throw new Fail(409, 'Only a cancelled incident can be deleted. Cancel it first');
  await ctx.q('delete from aog.incidents where id = $1', [id]);
  log(ctx, null, 'deleted', `Incident ${i.ref} deleted`, `${i.registration} at ${i.station}. ${i.fault}. It was cancelled: ${i.cancel_reason}`);
});

// -------------------------------------------------------------------- Parts

async function createPart(ctx, incident, p) {
  const [part] = await insert(ctx.q, 'part_demands', {
    incident_id: incident.id, part_number: p.part_number, description: p.description, quantity: p.quantity,
    condition: p.condition ?? 'Overhauled', required_docs: p.required_docs ?? REQUIRED_DOCS,
  });
  await addAction(ctx, incident.id, `confirm:${part.id}`, `Confirm part number ${part.part_number}`, 'reviewer', 45);
  log(ctx, incident.id, 'part', `Part ${part.part_number} added`, `${part.quantity} x ${part.description}, to be confirmed.`);
  return part;
}
export const addPart = act('addPart', async (ctx, { id, ...p }) => {
  const i = await openIncident(ctx, id);
  if (i.released_at) throw new Fail(409, 'The aircraft has already been released');
  const part = await createPart(ctx, i, p);
  await settle(ctx, id, 'part');
  await syncStatus(ctx, id);
  return { id: part.id };
});
export const removePart = act('addPart', async (ctx, { id }) => {
  const { part, incident } = await openPart(ctx, id);
  if (isOrdered(part)) throw new Fail(409, 'A supplier has an order for this part. Cancel the order in the Decision step first');
  // The messages stay with the incident. The quotes go with the part.
  await ctx.q('update aog.messages set request_id = null where request_id in (select id from aog.quote_requests where part_id = $1)', [id]);
  await ctx.q('delete from aog.part_demands where id = $1', [id]);
  for (const key of ['confirm', 'quotes', 'review', 'receive']) await finishAction(ctx, incident.id, `${key}:${id}`);
  await syncEta(ctx, incident.id);
  await syncStatus(ctx, incident.id);
  log(ctx, incident.id, 'part', `Part ${part.part_number} removed`);
});

/** An order is never cancelled by accident: the user confirms it, and only the duty manager may. */
function mayCancelOrder(ctx, confirmed) {
  if (!can(ctx.user.role, 'withdrawOrder')) throw new Fail(409, 'A supplier has this order. Ask the duty manager to cancel it in the Decision step first');
  if (!confirmed) throw new Fail(409, 'This cancels the order with the supplier. Confirm that first', 'order');
}

async function changePart(ctx, id, values, cancel_order) {
  const { part, incident } = await openPart(ctx, id);
  const before = await getIncident(ctx.q, incident.id, ctx.now);
  const effect = partImpact(before, part, values);
  if (effect.keys.length && part.status === 'received') throw new Fail(409, 'This part has been received. Report a problem in the Delivery step instead');
  if (effect.orders.length) mayCancelOrder(ctx, cancel_order);
  if (effect.keys.length) {
    await update(ctx.q, 'part_demands', id, Object.fromEntries(effect.keys.map((k) => [k, values[k]])));
    log(ctx, incident.id, 'part', `Part ${values.part_number ?? part.part_number} corrected`, `${listChanges(effect.keys, part, values)}.`);
  }
  return { part: { ...part, ...values }, old: part, incident, before, effect };
}
/** Follow-up once the part row has its new status. */
async function afterPartChange(ctx, { part, incident, before, effect }) {
  if (effect.requote) await askAgain(ctx, before, part, incident, 'The part was corrected, so the suppliers were asked again.');
  else if (effect.keys.includes('required_docs')) {
    await ctx.q(`update aog.quotes set docs_reviewed_at = null, docs_reviewed_by = null where status in ('received','confirmed') and request_id in (select id from aog.quote_requests where part_id = $1)`, [part.id]);
    await review(ctx, before, ['documents'], 'The required documents changed.');
  }
  await syncStatus(ctx, incident.id);
}

/** Change a part without confirming it. A confirmed part must then be confirmed again. */
export const editPart = act('addPart', async (ctx, { id, cancel_order, ...values }) => {
  const c = await changePart(ctx, id, values, cancel_order);
  if (!c.effect.keys.length) return;
  await afterPartChange(ctx, c);
  if (c.old.confirmed_at) {
    await update(ctx.q, 'part_demands', id, { status: 'needed', confirmed_by: null, confirmed_at: null });
    await addAction(ctx, c.incident.id, `confirm:${id}`, `Confirm part number ${c.part.part_number}`, 'reviewer', 45);
    await review(ctx, c.before, ['part'], 'The part was corrected after it was confirmed.');
  }
  await syncStatus(ctx, c.incident.id);
});

export const confirmPart = act('confirmPart', async (ctx, { id, cancel_order, ...values }) => {
  const c = await changePart(ctx, id, values, cancel_order);
  const { old, part, incident, effect } = c;
  if (old.status === 'needed' || effect.keys.length) {
    const [{ asked }] = await ctx.q('select count(*)::int as asked from aog.quote_requests where part_id = $1 and outdated_at is null', [id]);
    const status = old.status === 'needed' && !asked ? 'confirmed' : effect.orders.length || old.status === 'needed' ? 'quoted' : old.status;
    await update(ctx.q, 'part_demands', id, { status, confirmed_by: ctx.user.name, confirmed_at: ctx.now });
    await finishAction(ctx, incident.id, `confirm:${id}`);
    log(ctx, incident.id, 'part', `Part number ${part.part_number} confirmed`, part.part_number !== old.part_number ? `Corrected from ${old.part_number}.` : null);
  }
  await settle(ctx, incident.id, 'part');
  await afterPartChange(ctx, c);
});

// ------------------------------------------------------------------- Quotes

/** Send requests and file the replies. Replies come from the sample suppliers in this version. */
async function ask(ctx, incident, part, suppliers, deadline_minutes) {
  const deadline_at = addMin(ctx.now, deadline_minutes);
  const requests = await insert(ctx.q, 'quote_requests', suppliers.map((s) => ({ part_id: part.id, supplier_id: s.id, sent_at: ctx.now, deadline_at })));
  await insert(ctx.q, 'messages', suppliers.map((s, n) => ({
    incident_id: incident.id, request_id: requests[n].id, kind: 'outbound', sender: incident.operator, recipient: s.name, ...requestEmail(s, part, incident), sent_at: ctx.now,
  })));
  log(ctx, incident.id, 'request', `Quote requests sent to ${suppliers.length} supplier${suppliers.length === 1 ? '' : 's'}`, `For ${part.part_number}: ${suppliers.map((s) => s.name).join(', ')}.`);

  const replies = supplierReplies(suppliers, part);
  for (const [n, r] of replies.entries()) {
    const request_id = requests[n].id;
    const mail = replyEmail(r, part, incident);
    await insert(ctx.q, 'messages', { incident_id: incident.id, request_id, kind: 'supplier', sender: r.supplier.name, ...mail, sent_at: ctx.now });
    await update(ctx.q, 'quote_requests', request_id, { status: r.declined ? 'declined' : 'replied', replied_at: ctx.now });
    if (r.declined) continue;
    const v = parseReply(mail.body);
    await insert(ctx.q, 'quotes', {
      request_id, status: 'received', part_number: v.part_number, price_cents: Math.round(v.price * 100), lead_minutes: Math.round(v.lead_hours * 60), condition: v.condition,
      location: v.location, shipping_risk: v.shipping_risk, shipping_note: v.shipping_note, valid_until: addMin(ctx.now, v.valid_hours * 60),
    });
    if (r.docs.length) await fileDocuments(ctx, incident.id, request_id, part, r.supplier.name, r.docs);
  }
  const quoted = replies.filter((r) => !r.declined).length;
  log(ctx, incident.id, 'reply', `${quoted} quote${quoted === 1 ? '' : 's'} received for ${part.part_number}`, quoted < replies.length ? `Declined: ${replies.filter((r) => r.declined).map((r) => r.supplier.name).join(', ')}.` : null, outside('Suppliers'));
  await addAction(ctx, incident.id, `quotes:${part.id}`, `Check the quotes for ${part.part_number}`, 'coordinator', 60);
}
const fileDocuments = (ctx, incident_id, request_id, part, added_by, kinds) => insert(ctx.q, 'documents', kinds.map((kind) => ({
  incident_id, request_id, kind, filename: `${kind}-${part.part_number}.pdf`, mime: 'application/pdf', added_by, added_at: ctx.now,
})));

/** End the current order for a part, if there is one. The part goes back to its quotes. */
async function endOrder(ctx, incident, part, problem = null) {
  const [q] = await ctx.q(
    `update aog.quotes set status = 'withdrawn' where status = 'approved'
       and request_id in (select id from aog.quote_requests where part_id = $1) returning request_id`, [part.id]);
  await update(ctx.q, 'part_demands', part.id, { status: 'quoted', eta: null, carrier: null, tracking: null, dispatched_at: null, arrived_at: null, problem });
  await update(ctx.q, 'incidents', incident.id, { approved_at: null, received_at: null });
  await syncEta(ctx, incident.id);
  await finishAction(ctx, incident.id, `receive:${part.id}`);
  await endDrafts(ctx, incident.id);
  await settle(ctx, incident.id, 'update', 'delivery');
  await syncStatus(ctx, incident.id);
  const [s] = q ? await ctx.q('select s.name from aog.suppliers s join aog.quote_requests r on r.supplier_id = s.id where r.id = $1', [q.request_id]) : [];
  return s?.name ?? 'the supplier';
}

/** A fact that the quotes rest on has changed: replace them. */
async function askAgain(ctx, before, part, incident, reason) {
  if (isOrdered(before.parts.find((p) => p.id === part.id))) log(ctx, incident.id, 'withdrawn', `Order with ${await endOrder(ctx, incident, part)} cancelled`, reason);
  const rows = await ctx.q(
    `update aog.quote_requests r set outdated_at = $2 from aog.suppliers s
      where r.part_id = $1 and r.outdated_at is null and s.id = r.supplier_id returning s.*`, [part.id, ctx.now]).then((all) => all.filter((s) => !s.removed_at));
  await finishAction(ctx, incident.id, `review:${part.id}`);
  if (rows.length) await ask(ctx, incident, part, rows, 120);
  await update(ctx.q, 'part_demands', part.id, { status: rows.length ? 'quoted' : 'confirmed' });
  await review(ctx, before, ['quotes', 'documents', 'decision', 'update'], reason);
}

export const sendRequests = act('sendRequests', async (ctx, { id, supplier_ids, deadline_minutes }) => {
  const { part, incident } = await openPart(ctx, id);
  if (part.status === 'needed') throw new Fail(409, 'A maintenance reviewer must confirm the part number first');
  if (isOrdered(part)) throw new Fail(409, 'This part is already ordered');
  const suppliers = await ctx.q('select * from aog.suppliers where id = any($1::int[]) and removed_at is null order by id', [supplier_ids]);
  if (suppliers.length !== new Set(supplier_ids).size) throw new Fail(400, 'One of these suppliers is no longer on the list. Choose again');
  // Asking a supplier again replaces the earlier request.
  await ctx.q('update aog.quote_requests set outdated_at = $3 where part_id = $1 and supplier_id = any($2::int[]) and outdated_at is null', [id, supplier_ids, ctx.now]);
  await ask(ctx, incident, part, suppliers, deadline_minutes);
  await update(ctx.q, 'part_demands', id, { status: 'quoted' });
  await syncStatus(ctx, incident.id);
});

export const correctQuote = act('confirmQuote', async (ctx, { request_id, ...v }) => {
  const { request, part, incident } = await openRequest(ctx, request_id);
  const before = await getIncident(ctx.q, incident.id, ctx.now);
  const row = before.requests.find((r) => r.id === request_id);
  if (!row.quote) return enterQuote(ctx, request, part, incident, v);
  if (!row.quote || !['received', 'confirmed', 'approved'].includes(row.quote.status)) throw new Fail(409, 'This quote is no longer open');
  if (part.status === 'received') throw new Fail(409, 'This part has been received, so the quote is final');
  const values = {
    part_number: v.part_number, price_cents: Math.round(v.price * 100), lead_minutes: Math.round(v.lead_hours * 60), condition: v.condition,
    location: v.location, shipping_risk: v.shipping_risk, shipping_note: v.shipping_note,
    // The form shows whole hours, so an unchanged value keeps the exact time.
    ...(v.valid_hours != null && { valid_until: addMin(request.replied_at, v.valid_hours * 60) }),
  };
  const effect = quoteImpact(before, row, values);
  if (!effect.keys.length) return;
  await update(ctx.q, 'quotes', row.quote.id, Object.fromEntries(effect.keys.map((k) => [k, values[k]])));
  const what = `${listChanges(effect.keys, row.quote, values)}.`;
  log(ctx, incident.id, 'quote', `Quote from ${request.supplier} corrected`, what);
  if (effect.approved) await flag(ctx, incident.id, { decision: `The approved quote changed. ${what}` });
  if (effect.moved) {
    await setEta(ctx, incident.id, part.id, addMin(incident.approved_at, values.lead_minutes), `Delivery time from ${request.supplier} corrected`);
    ctx.drafts.push({ incidentId: incident.id, kind: values.lead_minutes > row.quote.lead_minutes ? 'delay' : 'status' });
  }
});

/** A supplier that declined can still answer later, for example by phone. */
async function enterQuote(ctx, request, part, incident, v) {
  if (isOrdered(part)) throw new Fail(409, 'This part is already ordered');
  await insert(ctx.q, 'quotes', {
    request_id: request.id, status: 'received', part_number: v.part_number, price_cents: Math.round(v.price * 100), lead_minutes: Math.round(v.lead_hours * 60), condition: v.condition,
    location: v.location, shipping_risk: v.shipping_risk, shipping_note: v.shipping_note, valid_until: addMin(ctx.now, (v.valid_hours ?? 24) * 60),
  });
  await update(ctx.q, 'quote_requests', request.id, { status: 'replied', replied_at: ctx.now });
  await addAction(ctx, incident.id, `quotes:${part.id}`, `Check the quotes for ${part.part_number}`, 'coordinator', 60);
  log(ctx, incident.id, 'quote', `Quote from ${request.supplier} entered by hand`, `${money(Math.round(v.price * 100))}, ${duration(Math.round(v.lead_hours * 60))} to the aircraft.`);
}
/** Take a supplier out of the comparison. It can be asked again. */
export const removeRequest = act('sendRequests', async (ctx, { id }) => {
  const { request, incident } = await openRequest(ctx, id);
  const [q] = await ctx.q('select status from aog.quotes where request_id = $1', [id]);
  if (q?.status === 'approved') throw new Fail(409, 'This supplier has the order. Cancel the order first');
  await update(ctx.q, 'quote_requests', id, { outdated_at: ctx.now });
  log(ctx, incident.id, 'quote', `${request.supplier} taken out of the comparison`);
});

/** The coordinator has checked the quotes against the messages: from now on they count. */
export const acceptQuotes = act('confirmQuote', async (ctx, { id }) => {
  const { part, incident } = await openPart(ctx, id);
  const rows = await ctx.q(
    `update aog.quotes set status = 'confirmed', confirmed_by = $2 where status = 'received'
       and request_id in (select id from aog.quote_requests where part_id = $1 and outdated_at is null) returning id`, [id, ctx.user.name]);
  const [open] = await ctx.q(`select 1 from aog.quotes q join aog.quote_requests r on r.id = q.request_id where r.part_id = $1 and r.outdated_at is null and q.status in ('confirmed','approved')`, [id]);
  if (!open) throw new Fail(409, 'There are no quotes to accept');
  await finishAction(ctx, incident.id, `quotes:${id}`);
  await settle(ctx, incident.id, 'quotes');
  if (!rows.length) return;
  await addAction(ctx, incident.id, `review:${id}`, `Review the supplier documents for ${part.part_number}`, 'reviewer', 90);
  log(ctx, incident.id, 'quote', `${rows.length} quote${rows.length === 1 ? '' : 's'} accepted for ${part.part_number}`);
});

// ---------------------------------------------------------------- Documents

export const requestDocs = act('requestDocs', async (ctx, { request_id }) => {
  const { request, part, incident } = await openRequest(ctx, request_id);
  const absent = part.required_docs.filter((d) => !request.docs.includes(d));
  if (!absent.length) throw new Fail(409, 'All required documents are on file');
  const names = docNames(absent);
  await insert(ctx.q, 'messages', [
    { kind: 'outbound', sender: incident.operator, recipient: request.supplier, body: `Hello,\n\nPlease send the ${names} for ${part.part_number}. We cannot approve the quote without it.\n\nAOG desk, ${incident.operator}` },
    { kind: 'supplier', sender: request.supplier, recipient: null, body: `Hello,\n\nWe have found the ${names}. It is attached.\n\nRegards,\nAOG desk, ${request.supplier}` },
  ].map((m) => ({ incident_id: incident.id, request_id, subject: `Missing document, ${part.part_number}`, sent_at: ctx.now, ...m })));
  await fileDocuments(ctx, incident.id, request_id, part, request.supplier, absent);
  log(ctx, incident.id, 'request', `Asked ${request.supplier} for the ${names}`);
  log(ctx, incident.id, 'document', `${request.supplier} sent the ${names}`, 'The documents need a new review.', outside(request.supplier));
  await documentsChanged(ctx, incident, request, 'A new document arrived.');
});

/** New or rejected evidence means that the earlier review no longer covers the file. */
async function documentsChanged(ctx, incident, request, reason) {
  const before = await getIncident(ctx.q, incident.id, ctx.now);
  const [q] = await ctx.q('update aog.quotes set docs_reviewed_at = null, docs_reviewed_by = null where request_id = $1 returning status', [request.id]);
  if (q?.status === 'approved') await review(ctx, before, ['documents', 'decision'], `${request.supplier}: ${reason.replace(/^./, (c) => c.toLowerCase())}`);
}

export const addDocument = act('addDocument', async (ctx, { request_id, kind, filename, mime, content }) => {
  const { request, incident } = await openRequest(ctx, request_id);
  if (request.status !== 'replied') throw new Fail(409, 'This supplier has not sent a quote');
  await documentsChanged(ctx, incident, request, 'A document was added.');
  await insert(ctx.q, 'documents', { incident_id: incident.id, request_id, kind, filename, mime, content, added_by: ctx.user.name, added_at: ctx.now });
  log(ctx, incident.id, 'document', `${DOCS[kind] ?? 'Document'} added for ${request.supplier}`, `${filename}. The documents need a new review.`);
});

async function dismissDocument(ctx, doc, reason) {
  await update(ctx.q, 'documents', doc.id, { rejected_reason: reason, rejected_by: ctx.user.name });
}
export const rejectDocument = act('reviewDocs', async (ctx, { id, reason }) => {
  const doc = await one(ctx.q, 'select * from aog.documents where id = $1', [id], 'Document');
  if (!doc.request_id) throw new Fail(409, 'This document does not belong to a quote');
  const { request, incident } = await openRequest(ctx, doc.request_id);
  if (doc.rejected_reason) throw new Fail(409, 'This document is already rejected');
  await documentsChanged(ctx, incident, request, 'A document was rejected.');
  await dismissDocument(ctx, doc, reason);
  log(ctx, incident.id, 'document', `${DOCS[doc.kind] ?? 'Document'} from ${request.supplier} rejected`, reason);
});

export const restoreDocument = act('reviewDocs', async (ctx, { id }) => {
  const doc = await one(ctx.q, 'select * from aog.documents where id = $1', [id], 'Document');
  if (!doc.rejected_reason) throw new Fail(409, 'This document is not rejected');
  const { request, incident } = await openRequest(ctx, doc.request_id);
  await documentsChanged(ctx, incident, request, 'A rejection was taken back.');
  await update(ctx.q, 'documents', id, { rejected_reason: null, rejected_by: null });
  log(ctx, incident.id, 'document', `Rejection taken back: ${DOCS[doc.kind] ?? 'document'} from ${request.supplier}`, 'The documents need a new review.');
});
/** Only a file that a person added can be deleted. What a supplier sent is rejected instead. */
export const deleteDocument = act('addDocument', async (ctx, { id }) => {
  const doc = await one(ctx.q, 'select * from aog.documents where id = $1', [id], 'Document');
  if (!doc.content) throw new Fail(409, 'The supplier sent this document. Reject it instead');
  const { request, incident } = await openRequest(ctx, doc.request_id);
  await documentsChanged(ctx, incident, request, 'A document was deleted.');
  await ctx.q('delete from aog.documents where id = $1', [id]);
  log(ctx, incident.id, 'document', `Uploaded file deleted: ${doc.filename}`, `It was added for ${request.supplier}.`);
});

export const reviewDocs = act('reviewDocs', async (ctx, { id, quote_ids }) => {
  const { part, incident } = await openPart(ctx, id);
  const d = await getIncident(ctx.q, incident.id, ctx.now);
  const rows = d.requests.filter((r) => r.part_id === id && !r.outdated_at && quote_ids.includes(r.quote?.id));
  if (rows.length !== new Set(quote_ids).size) throw new Fail(404, 'Quote not found');
  for (const r of rows) {
    if (!['confirmed', 'approved'].includes(r.quote.status)) throw new Fail(409, `The quote from ${r.supplier} has not been accepted`);
    if (!r.quote.docs.length) throw new Fail(409, `${r.supplier} has no documents to review`);
    await update(ctx.q, 'quotes', r.quote.id, { docs_reviewed_by: ctx.user.name, docs_reviewed_at: ctx.now });
  }
  log(ctx, incident.id, 'document', `Documents reviewed for ${part.part_number}`, `${rows.map((r) => `${r.supplier}: ${docNames(r.quote.docs)}`).join('. ')}.`);
  const mine = rows.find((r) => r.quote.status === 'approved');
  // An order in progress needs complete papers before the step is settled.
  if (isOrdered(part) && mine?.quote.blocks.some((b) => b.endsWith('is missing'))) return;
  await finishAction(ctx, incident.id, `review:${id}`);
  await settle(ctx, incident.id, 'documents');
  if (part.problem && mine) await update(ctx.q, 'part_demands', id, { problem: null });
});

// ----------------------------------------------------------------- Decision

async function snapshot(ctx, quote, part, supplier) {
  const rows = await ctx.q(
    `select q.*, coalesce((select jsonb_agg(distinct d.kind) from aog.documents d where d.request_id = q.request_id and d.rejected_reason is null), '[]') as docs
       from aog.quotes q join aog.quote_requests r on r.id = q.request_id
      where r.part_id = $1 and r.outdated_at is null and q.status in ('confirmed','approved')`, [part.id]);
  const { weights } = await getSettings(ctx.q);
  const ranked = rankQuotes(rows, part.required_docs, weights);
  const mine = ranked.find((r) => r.id === quote.id);
  return {
    supplier, price_cents: quote.price_cents, lead_minutes: quote.lead_minutes, docs: quote.docs, weights,
    score: mine.total.toFixed(1), rank: ranked.indexOf(mine) + 1, of: ranked.length,
  };
}

export const approveQuote = act('decideQuote', async (ctx, { id, reason }) => {
  const { quote, request, part, incident } = await openQuote(ctx, id);
  const again = quote.status === 'approved' && isOrdered(part);
  if (!again && (quote.status !== 'confirmed' || isOrdered(part) || part.status === 'needed')) throw new Fail(409, 'This option is not open for approval');
  // A placed order is not lost because the offer has since run out.
  const blocks = approvalBlocks(quote, part, again ? 0 : ctx.now);
  if (blocks.length) throw new Fail(409, `Cannot approve ${request.supplier}. ${blocks.join('. ')}.`);
  if ((await getSettings(ctx.q)).second_person && [part.confirmed_by, quote.docs_reviewed_by].includes(ctx.user.name)) {
    throw new Fail(409, 'You checked this part or its documents. A different person must approve the supplier');
  }
  const snap = await snapshot(ctx, quote, part, request.supplier);
  await insert(ctx.q, 'approvals', { incident_id: incident.id, quote_id: id, decision: 'approved', reason, decided_by: ctx.user.name, decided_at: ctx.now, snapshot: snap });
  log(ctx, incident.id, 'approved', `${request.supplier} ${again ? 'confirmed again' : 'approved'} for ${part.part_number}`, `${money(quote.price_cents)}, score ${snap.score}. ${reason}`);
  await settle(ctx, incident.id, 'decision');
  if (again) return;
  await update(ctx.q, 'quotes', id, { status: 'approved' });
  await update(ctx.q, 'part_demands', part.id, { status: 'ordered', problem: null });
  await update(ctx.q, 'incidents', incident.id, { approved_at: ctx.now });
  await setEta(ctx, incident.id, part.id, addMin(ctx.now, quote.lead_minutes), `Ordered from ${request.supplier}`);
  await syncStatus(ctx, incident.id);
  const [waiting] = await ctx.q(`select 1 from aog.part_demands where incident_id = $1 and status in ('needed','confirmed','requested','quoted')`, [incident.id]);
  if (!waiting) ctx.drafts.push({ incidentId: incident.id, kind: 'status' });
});

export const rejectQuote = act('decideQuote', async (ctx, { id, reason }) => {
  const { quote, request, part, incident } = await openQuote(ctx, id);
  if (quote.status !== 'confirmed') throw new Fail(409, 'This option is not open');
  const snap = await snapshot(ctx, quote, part, request.supplier);
  await insert(ctx.q, 'approvals', { incident_id: incident.id, quote_id: id, decision: 'rejected', reason, decided_by: ctx.user.name, decided_at: ctx.now, snapshot: snap });
  await update(ctx.q, 'quotes', id, { status: 'rejected' });
  log(ctx, incident.id, 'rejected', `${request.supplier} rejected for ${part.part_number}`, reason);
});

export const restoreQuote = act('decideQuote', async (ctx, { id }) => {
  const { quote, request, part, incident } = await openQuote(ctx, id);
  if (quote.status !== 'rejected') throw new Fail(409, 'This quote is not rejected');
  await update(ctx.q, 'quotes', id, { status: 'confirmed' });
  log(ctx, incident.id, 'quote', `Rejection taken back: ${request.supplier} for ${part.part_number}`);
});

export const withdrawOrder = act('withdrawOrder', async (ctx, { id, reason }) => {
  const { part, incident } = await openPart(ctx, id);
  if (!['ordered', 'dispatched', 'arrived'].includes(part.status)) throw new Fail(409, 'There is no open order to cancel');
  const name = await endOrder(ctx, incident, part);
  await settle(ctx, incident.id, 'documents');
  await flag(ctx, incident.id, { decision: `The order with ${name} was cancelled: ${reason}` });
  log(ctx, incident.id, 'withdrawn', `Order with ${name} cancelled`, reason);
});

// ----------------------------------------------------------------- Delivery

export const dispatchPart = act('trackDelivery', async (ctx, { id, carrier, tracking, eta }) => {
  const { part, incident } = await openPart(ctx, id);
  if (!['ordered', 'dispatched'].includes(part.status)) throw new Fail(409, 'This part is not waiting for dispatch');
  await update(ctx.q, 'part_demands', id, { status: 'dispatched', carrier, tracking, dispatched_at: part.dispatched_at ?? ctx.now });
  log(ctx, incident.id, 'dispatch', part.dispatched_at ? `Delivery details for ${part.part_number} corrected` : `${part.part_number} dispatched`, [carrier, tracking && `tracking ${tracking}`].filter(Boolean).join(', ') || null);
  if (eta && new Date(eta).getTime() !== new Date(part.eta).getTime()) await moveEta(ctx, incident, part, eta, 'Arrival time given at dispatch');
  await syncStatus(ctx, incident.id);
});
async function moveEta(ctx, incident, part, eta, reason) {
  await setEta(ctx, incident.id, part.id, eta, reason);
  // A customer who has not heard an arrival time yet cannot be told that it moved.
  const [told] = await ctx.q(`select 1 from aog.stakeholder_updates where incident_id = $1 and status = 'sent' and approved_at >= $2`, [incident.id, incident.approved_at]);
  ctx.drafts.push({ incidentId: incident.id, kind: told && new Date(eta) > new Date(part.eta) ? 'delay' : 'status' });
}
export const changeEta = act('trackDelivery', async (ctx, { id, eta, reason }) => {
  const { part, incident } = await openPart(ctx, id);
  if (!['ordered', 'dispatched'].includes(part.status)) throw new Fail(409, 'This part is not on its way');
  if (new Date(eta) <= ctx.now) throw new Fail(400, 'The new arrival time must be in the future');
  if (new Date(eta).getTime() === new Date(part.eta).getTime()) throw new Fail(400, 'This is already the arrival time');
  const later = (new Date(eta) - new Date(part.eta)) / 60000;
  log(ctx, incident.id, 'delay', `Arrival of ${part.part_number} is ${duration(Math.abs(later))} ${later > 0 ? 'later' : 'earlier'}`, reason);
  await moveEta(ctx, incident, part, eta, reason);
});
export const arrivePart = act('trackDelivery', async (ctx, { id }) => {
  const { part, incident } = await openPart(ctx, id);
  if (part.status !== 'dispatched') throw new Fail(409, 'This part has not been dispatched');
  await update(ctx.q, 'part_demands', id, { status: 'arrived', arrived_at: ctx.now });
  await syncEta(ctx, incident.id);
  await addAction(ctx, incident.id, `receive:${id}`, `Check ${part.part_number} against the order`, 'reviewer', 30);
  log(ctx, incident.id, 'arrival', `${part.part_number} arrived at the aircraft`);
});
export const receivePart = act('receivePart', async (ctx, { id }) => {
  const { part, incident } = await openPart(ctx, id);
  if (part.status !== 'arrived') throw new Fail(409, 'This part has not arrived');
  if (incident.needs.documents || incident.needs.decision) throw new Fail(409, 'Settle the documents and the supplier decision for this part first');
  await update(ctx.q, 'part_demands', id, { status: 'received', problem: null });
  await finishAction(ctx, incident.id, `receive:${id}`);
  await settle(ctx, incident.id, 'delivery');
  log(ctx, incident.id, 'received', `${part.part_number} received`, 'Part number, quantity, condition and documents checked against the order.');
  if ((await syncStatus(ctx, incident.id)) === 'received') await update(ctx.q, 'incidents', incident.id, { received_at: ctx.now });
});
/** Take back the last delivery entry, when it was recorded by mistake. */
export const undoDelivery = act('trackDelivery', async (ctx, { id }) => {
  const { part, incident } = await openPart(ctx, id);
  if (incident.released_at) throw new Fail(409, 'The release is recorded. Take that back first');
  const to = { dispatched: { status: 'ordered', dispatched_at: null }, arrived: { status: 'dispatched', arrived_at: null }, received: { status: 'arrived' } }[part.status];
  if (!to) throw new Fail(409, 'There is no delivery entry to take back');
  await update(ctx.q, 'part_demands', id, to);
  await syncEta(ctx, incident.id);
  if (part.status === 'received') await update(ctx.q, 'incidents', incident.id, { received_at: null });
  await finishAction(ctx, incident.id, `receive:${id}`);
  if (part.status === 'received') await addAction(ctx, incident.id, `receive:${id}`, `Check ${part.part_number} against the order`, 'reviewer', 30);
  await syncStatus(ctx, incident.id);
  log(ctx, incident.id, 'edited', `Entry taken back: ${part.part_number} ${part.status}`);
});

const PROBLEM = { wrong: 'The wrong part was delivered', damaged: 'The part is damaged', documents: 'Documents are missing or wrong' };
/** Send the incident back to the step that can solve the problem. */
export const reportProblem = act('reportProblem', async (ctx, { id, kind, detail, docs = [] }) => {
  const { part, incident } = await openPart(ctx, id);
  if (!['dispatched', 'arrived', 'received'].includes(part.status)) throw new Fail(409, 'This part has not been delivered');
  if (incident.released_at) throw new Fail(409, 'The release is recorded. Take that back first');
  const problem = `${PROBLEM[kind]}. ${detail}`;
  log(ctx, incident.id, 'problem', `Problem with ${part.part_number}: ${PROBLEM[kind].toLowerCase()}`, detail);
  if (kind !== 'documents') {
    const name = await endOrder(ctx, incident, part, problem);
    await settle(ctx, incident.id, 'documents');
    await flag(ctx, incident.id, { decision: `${problem} The order with ${name} has ended. Choose another supplier.` });
    return;
  }
  const bad = docs.length ? docs : part.required_docs;
  const files = await ctx.q(
    `select d.* from aog.documents d join aog.quote_requests r on r.id = d.request_id join aog.quotes q on q.request_id = r.id
      where r.part_id = $1 and q.status = 'approved' and d.rejected_reason is null and d.kind = any($2::text[])`, [id, bad]);
  for (const f of files) await dismissDocument(ctx, f, detail);
  await ctx.q(`update aog.quotes set docs_reviewed_at = null, docs_reviewed_by = null where status = 'approved' and request_id in (select id from aog.quote_requests where part_id = $1)`, [id]);
  await update(ctx.q, 'part_demands', id, { problem, ...(part.status === 'received' && { status: 'arrived' }) });
  await update(ctx.q, 'incidents', incident.id, { received_at: null });
  await addAction(ctx, incident.id, `review:${id}`, `Settle the documents for ${part.part_number}`, 'reviewer', 60);
  await flag(ctx, incident.id, { documents: problem });
  await syncStatus(ctx, incident.id);
});

// --------------------------------------------------------- Release, closing

export const recordRelease = act('recordRelease', async (ctx, { id, reference, released_at }) => {
  const i = await openIncident(ctx, id);
  if (i.status !== 'received') throw new Fail(409, 'All parts must be received first');
  const at = released_at ?? i.released_at ?? ctx.now;
  if (new Date(at) > ctx.now) throw new Fail(400, 'The release time cannot be in the future');
  if (new Date(at) < new Date(i.grounded_at)) throw new Fail(400, 'The release time is before the aircraft was grounded');
  const moved = i.released_at && new Date(at).getTime() !== new Date(i.released_at).getTime();
  if (i.released_at && !moved && reference === i.release_ref) return;
  await update(ctx.q, 'incidents', id, { released_at: at, release_ref: reference });
  await settle(ctx, id, 'release');
  if (i.released_at) log(ctx, id, 'edited', 'Release record corrected', `Reference: ${i.release_ref} to ${reference}. Time: ${clock(i.released_at)} to ${clock(at)}.`);
  else log(ctx, id, 'released', 'Aircraft released to service outside the hub', `Reference ${reference}, ${clock(at)}. The hub records this. It does not certify it.`);
  if (!i.released_at || moved) ctx.drafts.push({ incidentId: id, kind: 'final' });
});
export const undoRelease = act('recordRelease', async (ctx, { id, reason }) => {
  const i = await openIncident(ctx, id);
  if (!i.released_at) throw new Fail(409, 'No release is recorded');
  await update(ctx.q, 'incidents', id, { released_at: null, release_ref: null });
  await endDrafts(ctx, id);
  // A final update that was already sent no longer holds. A new one follows the next release.
  await ctx.q(`update aog.stakeholder_updates set status = 'superseded' where incident_id = $1 and kind = 'final'`, [id]);
  await flag(ctx, id, { release: `The release was taken back: ${reason}` });
  log(ctx, id, 'edited', 'Release record taken back', `Reference ${i.release_ref}. ${reason}`);
});

export const closeIncident = act('closeIncident', async (ctx, { id }) => {
  await openIncident(ctx, id);
  const d = await getIncident(ctx.q, id, ctx.now);
  const failed = d.checks.filter((c) => !c.ok);
  if (failed.length) throw new Fail(409, `Cannot close yet. Outstanding: ${failed.map((c) => c.label).join('; ')}`);
  const again = STEP_KEYS.filter((k) => k !== 'close' && d.incident.needs[k]);
  if (again.length) throw new Fail(409, `Cannot close yet. Look again at: ${again.join(', ')}`);
  await update(ctx.q, 'incidents', id, { status: 'closed', closed_at: ctx.now, needs: {} });
  log(ctx, id, 'closed', 'Incident closed');
});

// ----------------------------------------------------- Tasks and updates

export const createAction = act('manageActions', async (ctx, { id, title, owner_role, due_minutes }) => {
  await openIncident(ctx, id, { quiet: true });
  await addAction(ctx, id, null, title, owner_role, due_minutes);
  log(ctx, id, 'action', `Task added: ${title}`, `${ROLES[owner_role]}, due ${clock(addMin(ctx.now, due_minutes))}.`);
});
export const completeAction = act('manageActions', async (ctx, { id }) => {
  const a = await one(ctx.q, 'select * from aog.actions where id = $1', [id], 'Task');
  await openIncident(ctx, a.incident_id, { quiet: true });
  if (a.done_at) return;
  if (!rolesOf(ctx.user.role).includes(a.owner_role) && !rolesOf(ctx.user.role).includes('manager')) throw new Fail(403, `This task belongs to the ${roleName(a.owner_role)}`);
  if (a.key) throw new Fail(409, 'This closes by itself when the step is done');
  await update(ctx.q, 'actions', id, { done_at: ctx.now, done_by: ctx.user.name });
  log(ctx, a.incident_id, 'action', `Task done: ${a.title}`);
});

/** A task that a person wrote. Tasks that belong to a step follow that step. */
async function ownTask(ctx, id) {
  const a = await one(ctx.q, 'select * from aog.actions where id = $1', [id], 'Task');
  await openIncident(ctx, a.incident_id, { quiet: true });
  if (a.key) throw new Fail(409, 'This task belongs to a step and follows it by itself');
  return a;
}
export const editAction = act('manageActions', async (ctx, { id, ...v }) => {
  const a = await ownTask(ctx, id);
  if (a.done_at) throw new Fail(409, 'This task is done. Open it again first');
  await update(ctx.q, 'actions', id, v);
  log(ctx, a.incident_id, 'action', `Task changed: ${v.title}`, `${ROLES[v.owner_role]}, due ${clock(v.due_at)}.`);
});
export const reopenAction = act('manageActions', async (ctx, { id }) => {
  const a = await ownTask(ctx, id);
  if (!a.done_at) return;
  await update(ctx.q, 'actions', id, { done_at: null, done_by: null });
  log(ctx, a.incident_id, 'action', `Task opened again: ${a.title}`);
});
export const deleteAction = act('manageActions', async (ctx, { id }) => {
  const a = await ownTask(ctx, id);
  await ctx.q('delete from aog.actions where id = $1', [id]);
  log(ctx, a.incident_id, 'action', `Task deleted: ${a.title}`);
});

export const discardUpdate = act('draftUpdate', async (ctx, { id }) => {
  const u = await one(ctx.q, 'select * from aog.stakeholder_updates where id = $1', [id], 'Update');
  await openIncident(ctx, u.incident_id);
  if (u.status !== 'draft') throw new Fail(409, 'Only drafts can be discarded');
  await update(ctx.q, 'stakeholder_updates', id, { status: 'superseded' });
  log(ctx, u.incident_id, 'update', `Customer update draft discarded: ${u.subject}`);
});
export const editUpdate = act('draftUpdate', async (ctx, { id, subject, lines }) => {
  const u = await one(ctx.q, 'select * from aog.stakeholder_updates where id = $1', [id], 'Update');
  await openIncident(ctx, u.incident_id);
  if (u.status !== 'draft') throw new Fail(409, 'Only drafts can be edited');
  // Text a person changed no longer rests on the sources the draft cited.
  const merged = lines.map((text) => u.lines.find((l) => l.text === text) ?? { text, refs: [], edited_by: ctx.user.name });
  await update(ctx.q, 'stakeholder_updates', id, { subject, lines: merged });
  log(ctx, u.incident_id, 'edited', 'Customer update draft edited');
});
export const approveUpdate = act('approveUpdate', async (ctx, { id }) => {
  const u = await one(ctx.q, 'select * from aog.stakeholder_updates where id = $1', [id], 'Update');
  const i = await openIncident(ctx, u.incident_id);
  if (u.status !== 'draft') throw new Fail(409, 'This update is no longer a draft');
  await update(ctx.q, 'stakeholder_updates', id, { status: 'sent', approved_by: ctx.user.name, approved_at: ctx.now });
  await insert(ctx.q, 'messages', {
    incident_id: i.id, kind: 'outbound', sender: i.operator, recipient: 'Customer', subject: u.subject, body: u.lines.map((l) => l.text).join('\n\n'), sent_at: ctx.now,
  });
  await settle(ctx, i.id, u.kind === 'final' ? 'close' : 'update');
  log(ctx, i.id, 'update', `Customer update approved: ${u.subject}`, 'Recorded as sent. Email is not connected in this version.');
});

// ----------------------------------------------------------------- Settings

const saveSetting = (ctx, key, value) => ctx.q('insert into aog.settings (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value', [key, JSON.stringify(value)]);
export const saveWeights = act('manageDesk', async (ctx, { weights }) => {
  await saveSetting(ctx, 'weights', weights);
  log(ctx, null, 'settings', 'Ranking weights changed', Object.entries(weights).map(([k, v]) => `${k} ${v}%`).join(', '));
});
export const saveSecondPerson = act('manageDesk', async (ctx, { on }) => {
  await saveSetting(ctx, 'second_person', on);
  log(ctx, null, 'settings', on ? 'A different person must now approve suppliers' : 'One person may now check and approve');
});

// ------------------------------------------------------------------- Reads

const agg = (select, order = 't.id') => `(select coalesce(jsonb_agg(to_jsonb(t) order by ${order}), '[]') from (${select}) t)`;

export async function getIncident(q, id, now = new Date()) {
  const [row] = await q(
    `select jsonb_build_object(
      'incident', to_jsonb(i),
      'settings', (select jsonb_object_agg(key, value) from aog.settings),
      'parts', ${agg('select * from aog.part_demands where incident_id = i.id')},
      'requests', ${agg(`select r.*, s.name as supplier, s.city,
          (select to_jsonb(q) from aog.quotes q where q.request_id = r.id) as quote,
          coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'kind', d.kind, 'filename', d.filename, 'rejected_reason', d.rejected_reason, 'uploaded', d.content is not null, 'added_by', d.added_by) order by d.id) from aog.documents d where d.request_id = r.id), '[]') as documents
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
  const { settings, ...rows } = row.d;
  const d = { now: now.toISOString(), ...readSettings(settings ?? {}), ...rows };
  for (const r of d.requests) {
    const part = d.parts.find((p) => p.id === r.part_id);
    if (!r.quote) continue;
    r.quote.docs = [...new Set(r.documents.filter((x) => !x.rejected_reason).map((x) => x.kind))];
    r.quote.blocks = approvalBlocks(r.quote, part, r.quote.status === 'approved' ? 0 : d.now);
  }
  for (const a of d.actions) a.overdue = !a.done_at && new Date(a.due_at) < now;
  d.suggested = suggestUrgency(d.incident, d.now);
  d.missing = DONE.includes(d.incident.status) ? [] : missingInfo(d.incident, d.parts);
  d.checks = closingChecks(d);
  d.steps = progress(d);
  d.next = nextMove(d);
  return d;
}

const OPEN = `status not in ('closed','cancelled')`;

/** Open incidents, each with its next step and the role it is waiting for. */
export async function listIncidents(q) {
  const rows = await q(
    `select i.*, (select count(*)::int from aog.actions a where a.incident_id = i.id and a.done_at is null and a.due_at < now()) as overdue
       from aog.incidents i where i.${OPEN}
      order by case i.urgency when 'critical' then 0 when 'high' then 1 when 'standard' then 2 else 0 end, i.grounded_at`);
  const full = await Promise.all(rows.map((i) => getIncident(q, i.id)));
  return rows.map((i, n) => ({ ...i, next: full[n].next, steps: full[n].steps }));
}

export const listParts = (q) => q(
  `select p.*, i.registration, i.station, i.urgency, i.ref,
      (select count(*)::int from aog.quote_requests r where r.part_id = p.id and r.outdated_at is null) as asked,
      (select count(*)::int from aog.quote_requests r join aog.quotes q on q.request_id = r.id where r.part_id = p.id and r.outdated_at is null and q.status in ('received','confirmed')) as quoted
     from aog.part_demands p join aog.incidents i on i.id = p.incident_id
    where i.${OPEN} order by i.grounded_at, p.id`);

export async function getSummary(q) {
  const [row] = await q(`select
    ${agg(`select id, ref, registration, station, fault, status, grounded_at, triaged_at, approved_at, received_at, released_at, closed_at, urgency, cancel_reason, passengers
           from aog.incidents where status in ('closed','cancelled')`, 't.closed_at desc')} as history,
    ${agg(`select id, registration, station, fault, status, urgency, passengers, grounded_at, part_eta, rts_eta from aog.incidents where ${OPEN}`)} as open,
    ${agg(`select p.id, p.part_number, p.description, p.status, p.eta, i.id as incident_id, i.registration, i.station from aog.part_demands p join aog.incidents i on i.id = p.incident_id
           where p.status in ('ordered','dispatched') and i.${OPEN}`, 't.eta')} as arrivals,
    ${agg(`select a.decided_at, q.price_cents from aog.approvals a join aog.quotes q on q.id = a.quote_id where q.status = 'approved'
             and a.id = (select max(b.id) from aog.approvals b where b.quote_id = q.id and b.decision = 'approved')`, 't.decided_at')} as orders,
    ${agg(`select s.id, s.name, s.city, count(r.id)::int as asked, count(q.id)::int as quoted, (count(q.id) filter (where q.status = 'approved'))::int as ordered,
             round(avg(q.lead_minutes))::int as lead_minutes, round(avg(q.price_cents))::int as price_cents
           from aog.suppliers s join aog.quote_requests r on r.supplier_id = s.id left join aog.quotes q on q.request_id = r.id group by s.id`, 't.ordered desc, t.quoted desc, t.name')} as suppliers,
    ${agg(`select a.id, a.title, a.owner_role, a.due_at, i.id as incident_id, i.registration from aog.actions a join aog.incidents i on i.id = a.incident_id
           where a.done_at is null and a.due_at < now() and i.${OPEN}`, 't.due_at')} as overdue`);
  const mins = (a, b) => (new Date(b) - new Date(a)) / 60000;
  const closed = row.history.filter((h) => h.released_at && h.received_at && h.approved_at);
  const month = Date.now() - 30 * 86_400_000;
  const recent = (list, key) => list.filter((x) => new Date(x[key]) >= month);
  const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0);
  return {
    ...row, now: new Date().toISOString(),
    month: {
      closed: recent(row.history.filter((h) => h.status === 'closed'), 'closed_at').length,
      orders: recent(row.orders, 'decided_at').length, spent_cents: recent(row.orders, 'decided_at').reduce((a, o) => a + o.price_cents, 0),
    },
    average_minutes: Math.round(mean(closed.map((h) => mins(h.grounded_at, h.released_at)))),
    stages: [
      ['Triage', 'grounded_at', 'triaged_at'], ['Sourcing', 'triaged_at', 'approved_at'],
      ['Delivery', 'approved_at', 'received_at'], ['Fitting and checks', 'received_at', 'released_at'],
    ].map(([label, a, b]) => ({ label, minutes: Math.round(mean(closed.map((h) => Math.max(0, mins(h[a], h[b]))))) })),
    steps: STEPS.slice(0, -1).map(([key]) => ({ key, label: STEP_LABEL[key], count: row.open.filter((o) => o.status === key).length })),
  };
}
