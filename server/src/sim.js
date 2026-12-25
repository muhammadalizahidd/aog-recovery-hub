import { insert, update } from './db.js';
import { Fail, addMin, clock, duration } from './util.js';
import { DOCS, INSTALL_MINUTES, deriveStatus } from '../../shared/rules.js';
import { supplierReply } from './samples.js';

/*
 * The simulated clock. Everything that will happen later (a supplier replying,
 * a deadline passing, a courier calling) is a row in sim_events. Moving the
 * clock runs the rows that fall due, in time order.
 *
 * ctx = { q, user, now, drafts }. `drafts` collects customer updates to write
 * once the transaction has committed, so AI calls never hold a lock.
 */

export async function begin(q, user) {
  const [state] = await q('select now from aog.sim_state where id = 1 for update');
  return { q, user, now: new Date(state.now), drafts: [] };
}
export const finish = (ctx) => ctx.q('update aog.sim_state set now = $1, rev = rev + 1 where id = 1', [ctx.now]);

export const schedule = (ctx, incidentId, minutes, kind, payload) =>
  insert(ctx.q, 'sim_events', { incident_id: incidentId, due_at: addMin(ctx.now, minutes), kind, payload });

export async function log(ctx, incidentId, type, title, detail, actor) {
  const who = actor ?? { name: ctx.user?.name ?? 'System', kind: ctx.user ? 'person' : 'system' };
  const [row] = await insert(ctx.q, 'audit_events', {
    incident_id: incidentId, at: ctx.now, actor: who.name, actor_kind: who.kind, type, title, detail,
  });
  return row.id;
}
const SYSTEM = { name: 'Hub', kind: 'system' };
const simulated = (name) => ({ name, kind: 'simulator' });

export async function addAction(ctx, incidentId, key, title, role, dueMinutes) {
  const [a] = await insert(ctx.q, 'actions', {
    incident_id: incidentId, key, title, owner_role: role, due_at: addMin(ctx.now, dueMinutes),
  });
  await schedule(ctx, incidentId, dueMinutes, 'action_due', { action_id: a.id });
  return a;
}
export async function finishAction(ctx, incidentId, key) {
  const rows = await ctx.q(
    `update aog.actions set done_at = $3, done_by = $4
      where incident_id = $1 and key = $2 and done_at is null returning id`,
    [incidentId, key, ctx.now, ctx.user?.name ?? 'Hub'],
  );
  for (const r of rows) await cancelScheduled(ctx, incidentId, 'action_due', 'action_id', r.id);
}
export const cancelScheduled = (ctx, incidentId, kind, field, value) =>
  ctx.q(`delete from aog.sim_events where incident_id = $1 and kind = $2 and (payload->>$3::text)::int = $4`, [incidentId, kind, field, value]);

export async function syncStatus(ctx, incidentId) {
  const [incident] = await ctx.q('select * from aog.incidents where id = $1', [incidentId]);
  const parts = await ctx.q('select * from aog.part_demands where incident_id = $1', [incidentId]);
  const status = deriveStatus(incident, parts);
  if (status !== incident.status) await update(ctx.q, 'incidents', incidentId, { status });
  return status;
}

/** Record a new part ETA and move the expected return to service with it. */
export async function setEta(ctx, incidentId, partId, eta, reason) {
  await update(ctx.q, 'part_demands', partId, { eta });
  const [{ latest }] = await ctx.q('select max(eta) as latest from aog.part_demands where incident_id = $1', [incidentId]);
  const part_eta = new Date(latest);
  const rts_eta = addMin(part_eta, INSTALL_MINUTES);
  await update(ctx.q, 'incidents', incidentId, { part_eta, rts_eta });
  await insert(ctx.q, 'eta_changes', { incident_id: incidentId, part_eta, rts_eta, reason, at: ctx.now });
  await log(ctx, incidentId, 'eta', `Part ETA set to ${clock(part_eta)}`, `${reason}. Estimated return to service ${clock(rts_eta)}.`, SYSTEM);
}

/** Move the clock to `target`, running whatever falls due on the way. */
export async function advanceTo(ctx, target) {
  if (target < ctx.now) throw new Fail(400, 'The clock can only move forward');
  for (;;) {
    const [e] = await ctx.q('select * from aog.sim_events where due_at <= $1 order by due_at, id limit 1', [target]);
    if (!e) break;
    ctx.now = new Date(Math.max(new Date(e.due_at), ctx.now));
    await ctx.q('delete from aog.sim_events where id = $1', [e.id]);
    await handlers[e.kind](ctx, e.incident_id, e.payload);
  }
  ctx.now = target;
}
export const work = (ctx, minutes) => advanceTo(ctx, addMin(ctx.now, minutes));

const loadRequest = async (ctx, id) => {
  const [r] = await ctx.q(
    `select r.*, to_jsonb(s) as supplier, to_jsonb(p) as part, to_jsonb(i) as incident
       from aog.quote_requests r
       join aog.suppliers s on s.id = r.supplier_id
       join aog.part_demands p on p.id = r.part_id
       join aog.incidents i on i.id = p.incident_id
      where r.id = $1`, [id]);
  return r;
};
const loadPart = async (ctx, id) => (await ctx.q('select * from aog.part_demands where id = $1', [id]))[0];

async function attachSamples(ctx, r, kinds) {
  await insert(ctx.q, 'documents', kinds.map((kind) => ({
    incident_id: r.incident.id, request_id: r.id, kind,
    filename: `${kind}-${r.part.part_number}.pdf`, mime: 'application/pdf',
    added_by: r.supplier.name, added_at: ctx.now,
  })));
}

const handlers = {
  async reply(ctx, incidentId, { request_id }) {
    const r = await loadRequest(ctx, request_id);
    await insert(ctx.q, 'messages', {
      incident_id: incidentId, request_id, kind: 'supplier', sender: r.supplier.name,
      ...supplierReply(r.supplier, r.part, r.incident), sent_at: ctx.now,
    });
    await attachSamples(ctx, r, r.supplier.profile.docs);
    await update(ctx.q, 'quote_requests', request_id, { status: 'replied', replied_at: ctx.now });
    await cancelScheduled(ctx, incidentId, 'rfq_deadline', 'request_id', request_id);
    await finishAction({ ...ctx, user: null }, incidentId, `chase:${request_id}`);
    await log(ctx, incidentId, 'reply', `${r.supplier.name} replied`, 'The quote is waiting to be read and confirmed.', simulated(r.supplier.name));
  },

  async rfq_deadline(ctx, incidentId, { request_id }) {
    const r = await loadRequest(ctx, request_id);
    if (r.status !== 'sent') return;
    await update(ctx.q, 'quote_requests', request_id, { status: 'overdue' });
    const a = await addAction(ctx, incidentId, `chase:${request_id}`, `Decide whether to wait for ${r.supplier.name}`, 'manager', 60);
    await update(ctx.q, 'actions', a.id, { escalated_at: ctx.now });
    await log(ctx, incidentId, 'overdue', `${r.supplier.name} missed the reply deadline`, 'Escalated to the duty manager.', SYSTEM);
  },

  async action_due(ctx, incidentId, { action_id }) {
    const [a] = await ctx.q('select * from aog.actions where id = $1', [action_id]);
    if (!a || a.done_at || a.escalated_at) return;
    await update(ctx.q, 'actions', action_id, { escalated_at: ctx.now });
    await log(ctx, incidentId, 'overdue', `Overdue: ${a.title}`, 'Escalated to the duty manager.', SYSTEM);
  },

  async follow_up(ctx, incidentId, { request_id, docs }) {
    const r = await loadRequest(ctx, request_id);
    const names = docs.map((d) => DOCS[d].toLowerCase()).join(', ');
    await attachSamples(ctx, r, docs);
    await insert(ctx.q, 'messages', {
      incident_id: incidentId, request_id, kind: 'supplier', sender: r.supplier.name,
      subject: `Missing document, ${r.part.part_number}`,
      body: `Hello,\n\nWe have found the ${names}. It is attached.\n\nRegards,\nAOG desk, ${r.supplier.name}`, sent_at: ctx.now,
    });
    // New evidence means the earlier review no longer covers the whole file.
    await ctx.q('update aog.quotes set docs_reviewed_at = null, docs_reviewed_by = null where request_id = $1', [request_id]);
    await log(ctx, incidentId, 'document', `${r.supplier.name} sent the ${names}`, 'The documents need a new review.', simulated(r.supplier.name));
  },

  async dispatch(ctx, incidentId, { part_id }) {
    const p = await loadPart(ctx, part_id);
    await update(ctx.q, 'part_demands', part_id, { status: 'dispatched' });
    await syncStatus(ctx, incidentId);
    await log(ctx, incidentId, 'dispatch', `${p.part_number} left the supplier`, `Due at the aircraft ${clock(p.eta)}.`, simulated('Courier'));
  },

  async courier_delay(ctx, incidentId, { part_id, minutes }) {
    const p = await loadPart(ctx, part_id);
    await insert(ctx.q, 'messages', {
      incident_id: incidentId, kind: 'courier', sender: 'Courier desk', subject: `Delay notice, ${p.part_number}`,
      body: `The inbound aircraft carrying ${p.part_number} is running late. Expect delivery about ${duration(minutes)} later than planned.`, sent_at: ctx.now,
    });
    await log(ctx, incidentId, 'delay', `Courier reports a delay of ${duration(minutes)}`, null, simulated('Courier'));
    await setEta(ctx, incidentId, part_id, addMin(p.eta, minutes), `Courier delay of ${duration(minutes)}`);
    await ctx.q(`update aog.sim_events set due_at = due_at + make_interval(mins => $3::int)
                  where incident_id = $1 and kind = 'arrival' and (payload->>'part_id')::int = $2`, [incidentId, part_id, minutes]);
    ctx.drafts.push({ incidentId, kind: 'delay' });
  },

  async arrival(ctx, incidentId, { part_id }) {
    const p = await loadPart(ctx, part_id);
    await update(ctx.q, 'part_demands', part_id, { status: 'arrived' });
    await syncStatus(ctx, incidentId);
    await addAction(ctx, incidentId, `receive:${part_id}`, `Check ${p.part_number} against the order`, 'reviewer', 30);
    await log(ctx, incidentId, 'arrival', `${p.part_number} arrived at the aircraft`, null, simulated('Courier'));
  },
};
