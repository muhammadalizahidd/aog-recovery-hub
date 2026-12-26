// What else changes when a fact is corrected. The web app shows these lines before saving, and the API acts
// on the same answer, so a user is never surprised by the result.
import { isOrdered, liveRequests } from './flow.js';

const time = (v) => (v == null || v === '' ? 0 : new Date(v).getTime());
const same = (k, a, b) => (k.endsWith('_at') ? time(a) === time(b) : Array.isArray(a) ? [...a].sort().join() === [...(b ?? [])].sort().join() : (a ?? null) === (b ?? null));
export const changedKeys = (before, after) => Object.keys(after).filter((k) => after[k] !== undefined && !same(k, before[k], after[k]));

const supplierOf = (d, part) => liveRequests(d, part).find((r) => r.quote?.status === 'approved')?.supplier;
const orderLines = (d, parts) => parts.filter(isOrdered).map((p) => `The order with ${supplierOf(d, p) ?? 'the supplier'} is cancelled.`);

/** Facts that a customer has read or will read. */
const TOLD = ['registration', 'station', 'fault'];

export function reportImpact(d, values) {
  const keys = changedKeys(d.incident, values);
  // Delivery times are quoted to a station, so a new station means new quotes.
  const requote = keys.includes('station') ? d.parts.filter((p) => p.status !== 'received' && liveRequests(d, p).length) : [];
  const orders = requote.filter(isOrdered);
  const told = keys.some((k) => TOLD.includes(k));
  const sent = told && d.updates.some((u) => u.status === 'sent') && !requote.length;
  const redraft = told && !requote.length && d.updates.some((u) => u.status === 'draft');
  return {
    keys, requote, orders, sent, redraft,
    lines: [
      ...orderLines(d, requote),
      ...(requote.length ? ['The suppliers are asked again, because their delivery times were for the old station.'] : []),
      ...(redraft ? ['The unsent customer update is written again.'] : sent ? ['A corrected customer update is drafted for approval.'] : []),
    ],
  };
}

export function partImpact(d, part, values) {
  const keys = changedKeys(part, values);
  const orders = keys.length && isOrdered(part) ? [part] : [];
  const asked = liveRequests(d, part).length > 0;
  const requote = asked && (orders.length > 0 || keys.some((k) => ['part_number', 'quantity', 'condition'].includes(k)));
  return {
    keys, orders, requote,
    lines: [...orderLines(d, orders), ...(requote ? ['The suppliers are asked again. The old quotes stay in the history.'] : asked && keys.includes('required_docs') ? ['The supplier documents must be reviewed again.'] : [])],
  };
}

export function quoteImpact(d, request, values) {
  const keys = changedKeys(request.quote, values);
  const approved = request.quote.status === 'approved' && keys.length > 0;
  const moved = approved && keys.includes('lead_minutes');
  return {
    keys, approved, moved,
    lines: [
      ...(approved ? [`The approval of ${request.supplier} must be confirmed again.`] : keys.length && request.quote.status === 'confirmed' ? ['The scores and the ranking are worked out again.'] : []),
      ...(moved ? ['The arrival time changes, and a new customer update is drafted.'] : []),
    ],
  };
}
