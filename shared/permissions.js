// Who may do what. The API enforces this table and the web app displays it, so they always match.

const C = 'coordinator';
const R = 'reviewer';
const M = 'manager';

/** Accounts that hold more than one role. */
const HOLDS = { lead: [C, R, M] };
export const rolesOf = (account) => HOLDS[account] ?? [account];

export const PERMISSIONS = {
  createIncident: { group: 'Incident', label: 'Open an incident, and handle station reports', roles: [C] },
  editIncident: { group: 'Incident', label: 'Correct the report and the urgency', roles: [C] },
  closeIncident: { group: 'Incident', label: 'Close an incident', roles: [C] },
  cancelIncident: { group: 'Incident', label: 'Cancel an incident', roles: [M] },
  deleteIncident: { group: 'Incident', label: 'Delete a cancelled incident', roles: [M] },
  reopenIncident: { group: 'Incident', label: 'Reopen an incident', roles: [M] },

  addPart: { group: 'Part and suppliers', label: 'Add, change or remove a part', roles: [C, R] },
  confirmPart: { group: 'Part and suppliers', label: 'Confirm a part number', roles: [R] },
  sendRequests: { group: 'Part and suppliers', label: 'Ask suppliers for quotes', roles: [C] },
  confirmQuote: { group: 'Part and suppliers', label: 'Enter, correct and accept quotes', roles: [C] },
  requestDocs: { group: 'Part and suppliers', label: 'Ask for a missing document', roles: [C, R] },
  addDocument: { group: 'Part and suppliers', label: 'Upload a document, or delete an upload', roles: [C, R] },
  reviewDocs: { group: 'Part and suppliers', label: 'Review or reject supplier documents', roles: [R] },

  decideQuote: { group: 'Decisions', label: 'Approve or reject a supplier', roles: [M] },
  withdrawOrder: { group: 'Decisions', label: 'Cancel an order', roles: [M] },
  manageDesk: { group: 'Decisions', label: 'Change the scoring weights and desk settings', roles: [M] },

  manageSuppliers: { group: 'Desk', label: 'Add, change or remove a supplier', roles: [C, M] },
  manageUsers: { group: 'Desk', label: 'Add, change or remove an account', roles: [M] },

  draftUpdate: { group: 'Customer updates', label: 'Draft, edit or discard an update', roles: [C, M] },
  approveUpdate: { group: 'Customer updates', label: 'Approve and send an update', roles: [M] },

  trackDelivery: { group: 'Back in service', label: 'Record dispatch, delays and arrival', roles: [C] },
  receivePart: { group: 'Back in service', label: 'Check a delivered part', roles: [R] },
  reportProblem: { group: 'Back in service', label: 'Report a problem with a part', roles: [C, R] },
  recordRelease: { group: 'Back in service', label: 'Record the aircraft release', roles: [R] },

  manageActions: { group: 'Everyday', label: 'Add, change and delete tasks', roles: [C, R, M] },
  summarize: { group: 'Everyday', label: 'Ask AI for a summary', roles: [C, R, M] },
  view: { group: 'Everyday', label: 'See everything, including history', roles: [C, R, M, 'viewer'] },
};

/** The role in which this account may use a permission, if any. */
export const actsAs = (account, permission) => rolesOf(account).find((r) => PERMISSIONS[permission].roles.includes(r));
export const can = (account, permission) => Boolean(actsAs(account, permission));

export const ROLE_INFO = {
  lead: { job: 'Holds all three desk roles and can do every step', does: ['Coordinates the recovery', 'Reviews parts and documents', 'Approves suppliers and updates'], not: 'Can be required to hand approvals to a second person' },
  coordinator: { job: 'Runs the recovery from first report to closing', does: ['Opens and closes incidents', 'Asks suppliers for quotes', 'Records the delivery'], not: 'Cannot confirm parts or approve suppliers' },
  reviewer: { job: 'Checks everything technical', does: ['Confirms the part number', 'Reviews supplier documents', 'Checks the delivery and records release'], not: 'Cannot contact suppliers or approve spending' },
  manager: { job: 'Makes the decisions', does: ['Approves or rejects suppliers', 'Approves customer updates', 'Sets the scoring weights'], not: 'Cannot confirm parts or review documents' },
  viewer: { job: 'Watches progress', does: ['Sees every incident', 'Reads the dashboard and history'], not: 'Cannot change anything' },
};
