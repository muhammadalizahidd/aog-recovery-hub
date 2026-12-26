// The nine steps of a recovery, in order, and how far an incident has come. Used by the API and the web app.
import { NOT_REVIEWED, expired } from './rules.js';

export const FLOW = [
  { key: 'report', role: 'coordinator', title: 'Report', task: 'Report the grounded aircraft', why: 'Everyone needs the same facts: which aircraft, where, what is wrong and how urgent it is.' },
  { key: 'part', role: 'reviewer', title: 'Part', task: 'Confirm the part', why: 'Ordering the wrong part wastes hours, so a maintenance person checks it first.' },
  { key: 'quotes', role: 'coordinator', title: 'Quotes', task: 'Get quotes from suppliers', why: 'Asking several suppliers at once gives a real choice.' },
  { key: 'documents', role: 'reviewer', title: 'Documents', task: 'Review the documents', why: 'A part without the right documents cannot be used, however fast it arrives.' },
  { key: 'decision', role: 'manager', title: 'Decision', task: 'Choose a supplier', why: 'Fixed rules score each option. The duty manager decides.' },
  { key: 'update', role: 'manager', title: 'Customer update', task: 'Tell the customer', why: 'The message is drafted from the record. Nothing is sent until the manager approves it.' },
  { key: 'delivery', role: 'coordinator', title: 'Delivery', task: 'Follow the delivery', why: 'The part is tracked to the aircraft and checked against the order when it arrives.' },
  { key: 'release', role: 'reviewer', title: 'Release', task: 'Record the release', why: 'Qualified staff release the aircraft outside this app. The app only records it.' },
  { key: 'close', role: 'coordinator', title: 'Close', task: 'Close the incident', why: 'The customer hears that the aircraft is back, and nothing is left open.' },
];
export const STEP_KEYS = FLOW.map((s) => s.key);

export const ORDERED = ['ordered', 'dispatched', 'arrived', 'received'];
export const isOrdered = (part) => ORDERED.includes(part.status);
/** The current requests for a part. Requests replaced after a correction are left out. */
export const liveRequests = (d, part) => d.requests.filter((r) => r.part_id === part.id && !r.outdated_at);
/** Quotes that are still in the running for a part. */
export const openQuotes = (d, part) => liveRequests(d, part).filter((r) => ['received', 'confirmed'].includes(r.quote?.status) && !expired(r.quote, d.now));

const FIRST = {
  part: (i, parts) => (i.urgency ? undefined : 'Set the urgency in the Report step first.'),
  quotes: (i, parts) => (parts.some((p) => p.status !== 'needed') ? undefined : 'The part must be confirmed first, so that suppliers quote for the right one.'),
  documents: (i, parts, d) => (parts.some((p) => liveRequests(d, p).some((r) => ['confirmed', 'approved'].includes(r.quote?.status))) ? undefined : 'Documents come with the quotes. Accept the quotes first.'),
  decision: (i, parts, d) => FIRST.documents(i, parts, d) && 'There is nothing to choose from yet. Accept the quotes first.',
  update: (i, parts) => (parts.some(isOrdered) ? undefined : 'The customer hears about the delivery once a supplier is approved.'),
  delivery: (i, parts) => (parts.some(isOrdered) ? undefined : 'Nothing is on order yet. Approve a supplier first.'),
  release: (i, parts) => (parts.length && parts.every((p) => p.status === 'received') ? undefined : 'Every part must be received and checked first.'),
  close: (i) => (i.released_at ? undefined : 'The aircraft must be released first.'),
};

/** Which steps are finished, which one is next, and which need another look. */
export function progress(d) {
  const { incident: i, parts, updates } = d;
  const each = (test) => parts.length > 0 && parts.every(test);
  const accepted = (p) => openQuotes(d, p).filter((r) => r.quote.status === 'confirmed');
  const news = updates.filter((u) => u.kind !== 'final');
  const done = {
    report: Boolean(i.urgency),
    part: each((p) => p.status !== 'needed'),
    quotes: each((p) => isOrdered(p) || (accepted(p).length > 0 && !openQuotes(d, p).some((r) => r.quote.status === 'received'))),
    documents: each((p) => isOrdered(p) || accepted(p).some((r) => !r.quote.blocks.length)),
    decision: each(isOrdered),
    // Once the aircraft is released, only the final update is left to send.
    update: Boolean(i.released_at) || Boolean(i.approved_at) && !news.some((u) => u.status === 'draft') && news.some((u) => u.status === 'sent' && new Date(u.approved_at) >= new Date(i.approved_at)),
    delivery: each((p) => p.status === 'received'),
    release: Boolean(i.released_at),
    close: i.status === 'closed',
  };
  const over = ['closed', 'cancelled'].includes(i.status);
  if (!over) for (const k of Object.keys(i.needs)) done[k] = false;
  const at = i.status === 'closed' ? FLOW.length : FLOW.findIndex((s) => !done[s.key]);
  return FLOW.map((s, n) => ({
    key: s.key,
    /** What has to happen before this step can be worked on. */
    first: over ? undefined : FIRST[s.key]?.(i, parts, d),
    state: over ? (done[s.key] ? 'done' : 'later') : i.needs[s.key] ? 'attention' : n === at ? 'current' : done[s.key] && n < at ? 'done' : 'later',
    current: !over && n === at,
    reason: over ? undefined : i.needs[s.key],
  }));
}

/** The single most useful thing to do next, whose job it is, and on which step. */
export function nextMove(d) {
  const { incident: i, parts, updates, checks } = d;
  if (i.status === 'closed') return { key: 'done', step: null, role: null, text: 'This incident is closed.' };
  if (i.status === 'cancelled') return { key: 'done', step: null, role: null, text: 'This incident was cancelled.' };
  const step = progress(d).find((s) => s.current).key;
  const move = (key, role, text, extra) => ({ key, step, role, text, ...(i.needs[step] && { reason: i.needs[step] }), ...extra });
  const open = parts.filter((p) => !isOrdered(p));
  switch (step) {
    case 'report': return move('triage', 'coordinator', i.urgency ? 'Check the report again.' : 'Set the urgency.');
    case 'part': {
      const p = parts.find((x) => x.status === 'needed');
      return p ? move('confirm_part', 'reviewer', `Confirm part number ${p.part_number}.`) : parts.length ? move('confirm_part', 'reviewer', 'Check the part again.') : move('add_part', 'coordinator', 'Add the part that is needed.');
    }
    case 'quotes': {
      const unread = open.find((p) => openQuotes(d, p).some((r) => r.quote.status === 'received'));
      if (unread) return move('accept_quotes', 'coordinator', `Check the quotes for ${unread.part_number}.`);
      const p = open.find((x) => !openQuotes(d, x).length) ?? open[0];
      return move('send_requests', 'coordinator', p ? `${liveRequests(d, p).length ? 'Ask suppliers again' : 'Ask suppliers'} for ${p.part_number}.` : 'Check the quotes again.');
    }
    case 'documents': {
      const waiting = open.filter((p) => !openQuotes(d, p).some((r) => !r.quote.blocks.length));
      const p = waiting[0] ?? open[0] ?? parts[0];
      const reviewable = !waiting.length || openQuotes(d, p).some((r) => r.quote.blocks.every((b) => b === NOT_REVIEWED));
      return reviewable ? move('review_docs', 'reviewer', `Review the supplier documents for ${p.part_number}.`) : move('blocked', 'coordinator', `No quote for ${p.part_number} can be approved yet.`);
    }
    case 'decision': return move('approve', 'manager', open.length ? `Choose a supplier for ${open[0].part_number}.` : 'Confirm the supplier decision again.');
    case 'update': return updates.some((u) => u.status === 'draft' && u.kind !== 'final') ? move('approve_update', 'manager', 'Check and send the customer update.') : move('draft_update', 'manager', 'Write the customer update.');
    case 'delivery': {
      const p = parts.find((x) => x.status === 'arrived') ?? parts.find((x) => x.status === 'ordered') ?? parts.find((x) => x.status === 'dispatched') ?? parts[0];
      if (p.status === 'arrived') return move('receive', 'reviewer', `Check ${p.part_number} against the order.`);
      if (p.status === 'ordered') return move('dispatch', 'coordinator', `Record the dispatch of ${p.part_number}.`);
      return move('arrive', 'coordinator', `${p.part_number} is on its way.`, { waiting: true });
    }
    case 'release': return move('release', 'reviewer', 'Record the release once the aircraft is signed off.');
    default: {
      if (!checks.at(-1).ok) return updates.some((u) => u.status === 'draft' && u.kind === 'final') ? move('approve_update', 'manager', 'Check and send the final customer update.') : move('draft_update', 'manager', 'Write the final customer update.');
      return checks.every((c) => c.ok) ? move('close', 'coordinator', 'Close the incident.') : move('actions', 'coordinator', 'Finish the open tasks.');
    }
  }
}
