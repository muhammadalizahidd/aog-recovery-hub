// Business rules used by both the API (which enforces them) and the web app (which explains them).

export const DOCS = {
  release: 'Authorized release certificate',
  trace: 'Trace statement',
  conformance: 'Certificate of conformance',
};
export const REQUIRED_DOCS = Object.keys(DOCS);

export const ROLES = {
  lead: 'AOG desk lead',
  coordinator: 'AOG coordinator',
  reviewer: 'Maintenance reviewer',
  manager: 'Duty manager',
  viewer: 'Management viewer',
};

export const STEPS = [
  ['opened', 'Opened'],
  ['triaged', 'Triaged'],
  ['sourcing', 'Sourcing'],
  ['approved', 'Option approved'],
  ['in_transit', 'In transit'],
  ['received', 'Part received'],
  ['closed', 'Closed'],
];

export const DEFAULT_WEIGHTS = { time: 40, documents: 30, shipping: 15, price: 15 };
export const FACTORS = {
  time: 'Time to aircraft',
  documents: 'Documents',
  shipping: 'Shipping risk',
  price: 'Price',
};
const RISK_SCORE = { low: 100, medium: 60, high: 20 };

/** Allowance for fitting the part and completing checks after it arrives. */
export const INSTALL_MINUTES = 240;

const hours = (from, to) => (new Date(to) - new Date(from)) / 3_600_000;

export function suggestUrgency({ next_flight_at, passengers }, now) {
  const h = next_flight_at ? hours(now, next_flight_at) : Infinity;
  if (h <= 6) return { level: 'critical', rule: 'The next affected flight is within 6 hours' };
  if (passengers >= 100) return { level: 'critical', rule: '100 or more passengers are affected' };
  if (h <= 24) return { level: 'high', rule: 'The next affected flight is within 24 hours' };
  return { level: 'standard', rule: 'No affected flight within 24 hours and fewer than 100 passengers' };
}

/**
 * quotes: [{ id, lead_minutes, price_cents, shipping_risk, docs: string[] }]
 * Returns the same quotes with factor scores (0-100), points and a total, best first.
 */
export function rankQuotes(quotes, requiredDocs, weights = DEFAULT_WEIGHTS) {
  if (!quotes.length) return [];
  const fastest = Math.min(...quotes.map((q) => q.lead_minutes));
  const cheapest = Math.min(...quotes.map((q) => q.price_cents));
  return quotes
    .map((q) => {
      const supplied = requiredDocs.filter((d) => q.docs.includes(d)).length;
      const factors = {
        time: (100 * fastest) / q.lead_minutes,
        documents: requiredDocs.length ? (100 * supplied) / requiredDocs.length : 100,
        shipping: RISK_SCORE[q.shipping_risk],
        price: (100 * cheapest) / q.price_cents,
      };
      const points = Object.fromEntries(
        Object.keys(FACTORS).map((f) => [f, (factors[f] * weights[f]) / 100]),
      );
      const total = Object.values(points).reduce((a, b) => a + b, 0);
      return { ...q, factors, points, total };
    })
    .sort((a, b) => b.total - a.total || a.id - b.id);
}

/** Best first. A part may be in the required condition or a better one. */
export const CONDITIONS = ['New', 'Overhauled', 'Serviceable'];
export const expired = (quote, now) => new Date(quote.valid_until) <= new Date(now);
export const NOT_REVIEWED = 'Documents have not been reviewed';

/** Reasons a quote cannot be approved. An empty list means it can be. */
export function approvalBlocks(quote, part, now) {
  const blocks = [];
  for (const d of part.required_docs) {
    if (!quote.docs.includes(d)) blocks.push(`${DOCS[d]} is missing`);
  }
  if (quote.part_number !== part.part_number) {
    blocks.push(`Part number ${quote.part_number} differs. Needs engineering review`);
  }
  if (CONDITIONS.indexOf(quote.condition) > CONDITIONS.indexOf(part.condition)) blocks.push(`${quote.condition} is below the required condition, ${part.condition.toLowerCase()}`);
  if (expired(quote, now)) blocks.push('The quote has expired');
  if (!quote.docs_reviewed_at) blocks.push(NOT_REVIEWED);
  return blocks;
}

/** Details an incident should have, and the question to ask when one is absent. */
export function missingInfo(incident, parts) {
  const missing = [];
  const need = (ok, label, question) => ok || missing.push({ label, question });
  need(incident.contact, 'Station contact', 'Who is the contact at the aircraft, and on what number?');
  need(incident.next_flight_at, 'Next affected flight', 'Which flight is affected next, and when does it leave?');
  need(incident.passengers != null, 'Passengers affected', 'How many passengers are booked on the affected flights?');
  need(parts.length, 'Required part', 'Which part is needed, and what is its part number?');
  return missing;
}

export function closingChecks({ incident, parts, actions, updates }) {
  const open = actions.filter((a) => !a.done_at).length;
  return [
    { label: 'Part received', ok: parts.length > 0 && parts.every((p) => p.status === 'received') },
    { label: 'Release recorded, with a reference', ok: Boolean(incident.release_ref) },
    { label: open ? `No open tasks (${open} left)` : 'No open tasks', ok: open === 0 },
    { label: 'Final customer update approved', ok: updates.some((u) => u.kind === 'final' && u.status === 'sent') },
  ];
}

/** An incident's step follows from the state of its parts. */
export function deriveStatus(incident, parts) {
  if (['closed', 'cancelled'].includes(incident.status)) return incident.status;
  const all = (...s) => parts.length > 0 && parts.every((p) => s.includes(p.status));
  if (all('received')) return 'received';
  if (all('dispatched', 'arrived', 'received')) return 'in_transit';
  if (all('ordered', 'dispatched', 'arrived', 'received')) return 'approved';
  if (parts.some((p) => p.status !== 'needed')) return 'sourcing';
  return incident.urgency ? 'triaged' : 'opened';
}
