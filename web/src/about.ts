/** What each page is for, shown by the info mark beside its title. */
export const ABOUT = {
  front: ['This is the front page. It explains what AOG Recovery does, using one fictional grounded aircraft.', 'Sign in to use the app itself.'],
  login: ['Choose who you are. Each account has a role, and the role decides which steps you can do.', 'You can switch to another account later from the menu at the top right.'],
  dashboard: ['The state of the whole desk on one page: how many aircraft are grounded, what is late, and what it costs in time and money.', 'The numbers follow the records, so they change as soon as anybody finishes a step. Nothing is edited here.'],
  aircraft: ['Every aircraft that cannot fly, with its next step and the person who has to do it. Select one to continue the work.', 'New reports from the stations wait at the bottom until somebody opens them as an incident.'],
  new: ['Use this page when an aircraft has just been grounded. Paste the technician’s note and the form fills itself in, or type the details.', 'Opening the incident starts the nine steps.'],
  incident: ['Everything about one aircraft. The bar shows the nine steps, the middle shows the step you are on, and the incident file keeps the facts, messages, tasks and history.', 'You can open a finished step and correct it. The app tells you what else will change.'],
  parts: ['Every part that a grounded aircraft is waiting for, sorted by how far it has come: to confirm, being quoted, ordered, on its way or received.', 'Parts are added and changed inside the incident. Select a card to go there.'],
  setup: ['The lists behind the daily work: the suppliers you can ask for quotes and the people who can sign in.', 'Coordinators and managers change suppliers. Only managers change accounts. Everyone else can read.'],
  help: ['How the app works: the roles, the nine steps, who may do what, and how to correct a mistake.'],
  report: ['Record what happened: the aircraft, the station, the fault and the next flight. This sets the urgency.', 'Done by the AOG coordinator. The part comes next.'],
  part: ['Say exactly which part is needed, in what condition and with which documents. Suppliers are asked for this and nothing else.', 'Done by the maintenance reviewer. An incident can need more than one part.'],
  quotes: ['Ask suppliers for the part, then check what they answered. If a supplier phones instead of writing, enter the quote yourself.', 'Done by the AOG coordinator.'],
  documents: ['Open the papers that came with each quote and mark the good ones as reviewed. A supplier without reviewed papers cannot be approved.', 'Done by the maintenance reviewer.'],
  decision: ['Compare the suppliers and approve one. Fixed rules score time, documents, shipping risk and price. A person decides.', 'Done by the duty manager. The reason stays in the history.'],
  update: ['Tell the customer what happens next. A draft is ready to edit, and each statement shows the record it comes from.', 'Approved by the duty manager. No email leaves this app.'],
  delivery: ['Follow the part from the supplier to the aircraft: sent, arrived, checked. Delays and problems are recorded here too.', 'The coordinator follows the delivery. The maintenance reviewer checks the part.'],
  release: ['Record that qualified staff released the aircraft. The release itself happens outside this app.', 'Done by the maintenance reviewer.'],
  close: ['Send the last update and close the incident once nothing is open. It then moves to the history on the Dashboard.', 'Done by the AOG coordinator. The duty manager can reopen it.'],
} satisfies Record<string, string[]>;
export type About = keyof typeof ABOUT;
