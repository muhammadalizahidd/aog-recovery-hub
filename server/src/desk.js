// What the desk itself keeps: suppliers, accounts and reports from the stations.
import { insert, update } from './db.js';
import { Fail } from './util.js';
import { ROLES } from '../../shared/rules.js';
import { log } from './core.js';
import { act, one } from './services.js';
import { hashPassword } from './password.js';

const named = (before, after) => Object.keys(after).filter((k) => after[k] !== before[k]).map((k) => `${k}: ${before[k]} to ${after[k]}`).join('; ');

// ---------------------------------------------------------------- Suppliers

/** Every supplier with its record. The ones that were taken off the list come last. */
export const listSuppliers = (q) => q(
  `select s.id, s.name, s.city, s.email, s.removed_at, count(r.id)::int as asked, count(q.id)::int as quoted, (count(q.id) filter (where q.status = 'approved'))::int as ordered
     from aog.suppliers s left join aog.quote_requests r on r.supplier_id = s.id left join aog.quotes q on q.request_id = r.id
    group by s.id order by (s.removed_at is not null), s.id`);

async function refuseSameSupplier(ctx, name, except = 0) {
  const [other] = await ctx.q('select removed_at from aog.suppliers where lower(name) = lower($1) and id <> $2', [name, except]);
  if (other) throw new Fail(409, other.removed_at ? `${name} is among the removed suppliers. Put it back instead` : `${name} is already on the list`);
}
const supplier = (ctx, id) => one(ctx.q, 'select * from aog.suppliers where id = $1', [id], 'Supplier');

export const addSupplier = act('manageSuppliers', async (ctx, v) => {
  await refuseSameSupplier(ctx, v.name);
  const [s] = await insert(ctx.q, 'suppliers', { ...v, profile: {} });
  log(ctx, null, 'supplier', `Supplier added: ${v.name}`, v.city);
  return { id: s.id };
});
export const editSupplier = act('manageSuppliers', async (ctx, { id, ...v }) => {
  const s = await supplier(ctx, id);
  const changes = named(s, v);
  if (!changes) return;
  await refuseSameSupplier(ctx, v.name, id);
  await update(ctx.q, 'suppliers', id, v);
  log(ctx, null, 'supplier', `Supplier corrected: ${v.name}`, changes);
});
export const removeSupplier = act('manageSuppliers', async (ctx, { id }) => {
  const s = await supplier(ctx, id);
  if (s.removed_at) throw new Fail(409, 'This supplier is already off the list');
  const [used] = await ctx.q('select 1 from aog.quote_requests where supplier_id = $1 limit 1', [id]);
  if (used) await update(ctx.q, 'suppliers', id, { removed_at: ctx.now });
  else await ctx.q('delete from aog.suppliers where id = $1', [id]);
  log(ctx, null, 'supplier', `Supplier removed: ${s.name}`, used ? 'Its earlier quotes stay on record.' : null);
});
export const restoreSupplier = act('manageSuppliers', async (ctx, { id }) => {
  const s = await supplier(ctx, id);
  if (!s.removed_at) return;
  await update(ctx.q, 'suppliers', id, { removed_at: null });
  log(ctx, null, 'supplier', `Supplier put back: ${s.name}`);
});

// ----------------------------------------------------------------- Accounts

export const listUsers = (q) => q('select id, name, email, role from aog.users order by id');
const user = (ctx, id) => one(ctx.q, 'select * from aog.users where id = $1', [id], 'Account');

/** Names appear in the history and in the second-person rule, so two people cannot share one. */
async function refuseSameUser(ctx, { name, email }, except = 0) {
  const [other] = await ctx.q('select email from aog.users where (lower(name) = lower($1) or email = $2) and id <> $3', [name, email, except]);
  if (other) throw new Fail(409, other.email === email ? 'Another account uses this email' : 'Another account uses this name');
}
export const addUser = act('manageUsers', async (ctx, { password, ...v }) => {
  await refuseSameUser(ctx, v);
  const [u] = await insert(ctx.q, 'users', { ...v, password_hash: await hashPassword(password) });
  log(ctx, null, 'account', `Account added: ${v.name}`, ROLES[v.role]);
  return { id: u.id };
});
export const editUser = act('manageUsers', async (ctx, { id, password, ...v }) => {
  const u = await user(ctx, id);
  // Nobody can lock themselves out, so at least one account can always manage the others.
  if (u.id === ctx.user.id && v.role !== u.role) throw new Fail(409, 'You cannot change your own role. Ask another manager');
  await refuseSameUser(ctx, v, id);
  const changes = named(u, v);
  if (changes) {
    await update(ctx.q, 'users', id, v);
    log(ctx, null, 'account', `Account changed: ${v.name}`, changes);
  }
  if (password) await newPassword(ctx, { ...u, ...v }, password);
});
export const removeUser = act('manageUsers', async (ctx, { id }) => {
  const u = await user(ctx, id);
  if (u.id === ctx.user.id) throw new Fail(409, 'You cannot remove your own account');
  await ctx.q('delete from aog.users where id = $1', [id]);
  log(ctx, null, 'account', `Account removed: ${u.name}`, 'Their name stays in the history.');
});
/** A new password ends the other sessions of that account. */
async function newPassword(ctx, u, password, keep = '') {
  await update(ctx.q, 'users', u.id, { password_hash: await hashPassword(password) });
  await ctx.q('delete from aog.sessions where user_id = $1 and token_hash <> $2', [u.id, keep]);
  log(ctx, null, 'account', `Password changed for ${u.name}`);
}
export const changePassword = act('view', async (ctx, { password, keep }) => newPassword(ctx, ctx.user, password, keep));

// ------------------------------------------------------------------ Reports

const REPORT = 'id, sender, station, subject, body, reading, received_at, dismissed_by';
export const listReports = (q, aside = false) => q(`select ${REPORT} from aog.reports where incident_id is null and dismissed_by is ${aside ? 'not ' : ''}null order by received_at desc`);

async function openReport(ctx, id) {
  const r = await one(ctx.q, 'select * from aog.reports where id = $1', [id], 'Report');
  if (r.incident_id) throw new Fail(409, 'This report has become an incident. Correct it there');
  return r;
}
export const addReport = act('createIncident', async (ctx, v) => {
  const [r] = await insert(ctx.q, 'reports', { ...v, received_at: ctx.now });
  log(ctx, null, 'report', `Report added: ${v.subject}`, v.station);
  return { id: r.id };
});
export const editReport = act('createIncident', async (ctx, { id, ...v }) => {
  const r = await openReport(ctx, id);
  const keys = Object.keys(v).filter((k) => v[k] !== r[k]);
  if (!keys.length) return;
  // A stored reading only fits the text that it was made from.
  await update(ctx.q, 'reports', id, { ...v, ...(keys.includes('body') && { reading: null }) });
  log(ctx, null, 'report', `Report corrected: ${v.subject}`, `Changed: ${keys.join(', ')}.`);
});
export const dismissReport = act('createIncident', async (ctx, { id }) => {
  const r = await openReport(ctx, id);
  if (r.dismissed_by) return;
  await update(ctx.q, 'reports', id, { dismissed_by: ctx.user.name });
  log(ctx, null, 'report', `Report set aside: ${r.subject}`);
});
export const restoreReport = act('createIncident', async (ctx, { id }) => {
  const r = await openReport(ctx, id);
  if (!r.dismissed_by) return;
  await update(ctx.q, 'reports', id, { dismissed_by: null });
  log(ctx, null, 'report', `Report put back: ${r.subject}`);
});
export const deleteReport = act('createIncident', async (ctx, { id }) => {
  const r = await openReport(ctx, id);
  if (!r.dismissed_by) throw new Fail(409, 'Set the report aside first');
  await ctx.q('delete from aog.reports where id = $1', [id]);
  log(ctx, null, 'report', `Report deleted: ${r.subject}`);
});

/** Changes that belong to no incident, or to one that was deleted. */
export const deskHistory = (q) => q(
  `select e.id, e.at, e.actor, e.actor_kind, e.type, e.title, e.detail from aog.audit_events e
    where e.incident_id is null order by e.id desc limit 200`);
