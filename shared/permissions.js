// Who may do what. The API enforces this table and the web app displays it, so they always match.

const C = 'coordinator';
const R = 'reviewer';
const M = 'manager';

export const PERMISSIONS = {
  createIncident: { group: 'Incident', label: 'Open an incident', roles: [C] },
  editIncident: { group: 'Incident', label: 'Edit incident details', roles: [C] },
  triage: { group: 'Incident', label: 'Set the urgency', roles: [C] },
  cancelIncident: { group: 'Incident', label: 'Cancel an incident', roles: [M] },
  closeIncident: { group: 'Incident', label: 'Close an incident', roles: [C] },

  addPart: { group: 'Part and suppliers', label: 'Add or remove a part', roles: [C, R] },
  confirmPart: { group: 'Part and suppliers', label: 'Confirm a part number', roles: [R] },
  sendRequests: { group: 'Part and suppliers', label: 'Ask suppliers for quotes', roles: [C] },
  confirmQuote: { group: 'Part and suppliers', label: 'Read and confirm quotes', roles: [C] },
  requestDocs: { group: 'Part and suppliers', label: 'Ask for a missing document', roles: [C] },
  addDocument: { group: 'Part and suppliers', label: 'Upload a document', roles: [C, R] },
  reviewDocs: { group: 'Part and suppliers', label: 'Review supplier documents', roles: [R] },

  decideQuote: { group: 'Decisions', label: 'Approve or reject a supplier', roles: [M] },
  withdrawOrder: { group: 'Decisions', label: 'Withdraw an order', roles: [M] },
  saveWeights: { group: 'Decisions', label: 'Change the scoring weights', roles: [M] },

  draftUpdate: { group: 'Customer updates', label: 'Draft or edit an update', roles: [C, M] },
  approveUpdate: { group: 'Customer updates', label: 'Approve and send an update', roles: [M] },

  receivePart: { group: 'Back in service', label: 'Check a delivered part', roles: [R] },
  recordRelease: { group: 'Back in service', label: 'Record the aircraft release', roles: [R] },

  manageActions: { group: 'Everyday', label: 'Add actions and finish your own', roles: [C, R, M] },
  summarize: { group: 'Everyday', label: 'Ask AI for a summary', roles: [C, R, M] },
  view: { group: 'Everyday', label: 'See everything, including history', roles: [C, R, M, 'viewer'] },
};

export const can = (role, permission) => PERMISSIONS[permission].roles.includes(role);

export const ROLE_INFO = {
  coordinator: { job: 'Runs the recovery from first report to closing', does: ['Opens and closes incidents', 'Asks suppliers for quotes', 'Checks the replies'], not: 'Cannot confirm parts or approve suppliers' },
  reviewer: { job: 'Checks everything technical', does: ['Confirms the part number', 'Reviews supplier documents', 'Checks the delivery and records release'], not: 'Cannot contact suppliers or approve spending' },
  manager: { job: 'Makes the decisions', does: ['Approves or rejects suppliers', 'Approves customer updates', 'Sets the scoring weights'], not: 'Cannot confirm parts or review documents' },
  viewer: { job: 'Watches progress', does: ['Sees every incident', 'Reads the summary and history'], not: 'Cannot change anything' },
};
