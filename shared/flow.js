// The steps of a recovery, in order, with the one role that does each.
// role: null means the step happens outside the team (suppliers, courier).

export const FLOW = [
  { key: 'report', role: 'coordinator', title: 'Report the grounded aircraft', why: 'Everyone needs the same facts: which aircraft, where, and what is wrong.' },
  { key: 'urgency', role: 'coordinator', title: 'Set the urgency', why: 'The app suggests a level from the next flight and the passengers affected.' },
  { key: 'part', role: 'reviewer', title: 'Confirm the part number', why: 'Ordering the wrong part wastes hours, so a maintenance person checks it first.' },
  { key: 'ask', role: 'coordinator', title: 'Ask suppliers for quotes', why: 'Asking several suppliers at once gives a real choice.' },
  { key: 'replies', role: 'coordinator', title: 'Check the supplier replies', why: 'AI reads each email. A person checks the values before they count.' },
  { key: 'documents', role: 'reviewer', title: 'Review the documents', why: 'A part without the right documents cannot be used, however fast it arrives.' },
  { key: 'approve', role: 'manager', title: 'Choose a supplier', why: 'The app scores each option by fixed rules. The manager decides.' },
  { key: 'update', role: 'manager', title: 'Approve the customer update', why: 'AI drafts the message. Nothing is sent until the manager approves it.' },
  { key: 'delivery', role: null, title: 'Wait for the delivery', why: 'The courier is simulated. Delays change the arrival time and create a new customer update.' },
  { key: 'receive', role: 'reviewer', title: 'Check the delivered part', why: 'The part must match what was ordered.' },
  { key: 'release', role: 'reviewer', title: 'Record the release', why: 'Qualified staff release the aircraft outside this app. The app only records it.' },
  { key: 'final', role: 'manager', title: 'Approve the final update', why: 'The customer hears that the aircraft is back in service.' },
  { key: 'close', role: 'coordinator', title: 'Close the incident', why: 'The app checks that nothing is left open.' },
];

/** Which step an incident is on, from its next move. FLOW.length means finished. */
export function stepIndex(next, incident) {
  const key = {
    triage: 'urgency', add_part: 'part', confirm_part: 'part', send_requests: 'ask', read_quote: 'replies', review_docs: 'documents',
    approve: 'approve', blocked: 'approve', approve_update: incident.released_at ? 'final' : 'update', wait: incident.part_eta ? 'delivery' : 'replies',
    receive: 'receive', release: 'release', draft_final: 'final', actions: 'close', close: 'close',
  }[next.key];
  return key ? FLOW.findIndex((s) => s.key === key) : FLOW.length;
}
