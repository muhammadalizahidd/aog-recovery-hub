import { DOCS } from './rules.js';

export const listDocs = (keys) => keys.map((d) => DOCS[d].toLowerCase()).join(', ');

/** The quote request, used by the API to send it and by the web app to preview it. */
export function requestEmail(supplier, part, incident) {
  return {
    subject: `AOG quote request, ${part.part_number} for ${incident.registration}`,
    body: `Hello ${supplier.name},

${incident.registration} is on the ground in ${incident.station}. Please quote for ${part.quantity} x ${part.part_number} (${part.description}), ${part.condition.toLowerCase()} condition or better.

Include price, location, total time to the aircraft and how long the quote is valid. Attach the ${listDocs(part.required_docs)}.

AOG desk, ${incident.operator}`,
  };
}
