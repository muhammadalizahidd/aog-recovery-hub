import { insert, update } from './db.js';
import { addMin, clock } from './util.js';
import { INSTALL_MINUTES, deriveStatus } from '../../shared/rules.js';

/*
 * What every write shares. ctx = { q, user, as, now, version, drafts }.
 * `as` is the role the person acts in. `drafts` collects customer updates to
 * write once the transaction has committed, so AI calls never hold a lock.
 */

/** Locks the desk, so that changes are applied one at a time. */
export async function begin(q, user, { now, as, version } = {}) {
  await q('update aog.desk_state set rev = rev + 1 where id = 1');
  return { q, user, as, version, now: now ?? new Date(), drafts: [], events: [] };
}
/** Writes the history of the change. The transaction commits after this. */
export const finish = (ctx) => insert(ctx.q, 'audit_events', ctx.events);

export const HUB = { name: 'Hub', kind: 'system' };
export const outside = (name) => ({ name, kind: 'simulator' });

export function log(ctx, incidentId, type, title, detail, actor) {
  const who = actor ?? (ctx.user ? { name: ctx.user.name, kind: 'person', role: ctx.as } : HUB);
  ctx.events.push({
    incident_id: incidentId, at: ctx.now, actor: who.name, actor_kind: who.kind, actor_role: who.role ?? null, type, title, detail: detail ?? null,
  });
}

export async function addAction(ctx, incidentId, key, title, role, dueMinutes) {
  if (key) await finishAction(ctx, incidentId, key);
  await insert(ctx.q, 'actions', { incident_id: incidentId, key, title, owner_role: role, due_at: addMin(ctx.now, dueMinutes) });
}
export const finishAction = (ctx, incidentId, key) => ctx.q(
  'update aog.actions set done_at = $3, done_by = $4 where incident_id = $1 and key = $2 and done_at is null',
  [incidentId, key, ctx.now, ctx.user?.name ?? 'Hub'],
);

/** Mark steps that must be looked at again, each with its reason. */
export const flag = (ctx, incidentId, needs) => ctx.q('update aog.incidents set needs = needs || $2::jsonb where id = $1', [incidentId, JSON.stringify(needs)]);
export const settle = (ctx, incidentId, ...steps) => ctx.q('update aog.incidents set needs = needs - $2::text[] where id = $1', [incidentId, steps]);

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
  const { part_eta, rts_eta } = await syncEta(ctx, incidentId);
  await insert(ctx.q, 'eta_changes', { incident_id: incidentId, part_eta, rts_eta, reason, at: ctx.now });
  await log(ctx, incidentId, 'eta', `Part due ${clock(part_eta)}`, `${reason}. Estimated return to service ${clock(rts_eta)}.`, HUB);
}
/** The aircraft waits for its latest part. Once a part has arrived, its real arrival counts. */
export async function syncEta(ctx, incidentId) {
  const [{ latest }] = await ctx.q('select max(coalesce(arrived_at, eta)) as latest from aog.part_demands where incident_id = $1', [incidentId]);
  const part_eta = latest && new Date(latest);
  const dates = { part_eta, rts_eta: part_eta && addMin(part_eta, INSTALL_MINUTES) };
  await update(ctx.q, 'incidents', incidentId, dates);
  return dates;
}
