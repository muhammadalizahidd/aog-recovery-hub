import { listDocs as list, requestEmail } from '../../shared/email.js';

/** Simulated start: 12 January 2027, 06:10 Central. */
export const EPOCH = new Date('2027-01-12T12:10:00Z');
export const OPERATOR = 'Redbud Regional Air';

/** The technician's note that opens the Dallas story. */
export const DALLAS_NOTE = `From: Line maintenance, Dallas
Subject: N0472R grounded, gate 14

N0472R (SJ-200) is AOG at Dallas as of 06:10 CT. Crew got a left engine bleed fault on start. Troubleshooting points to the left bleed air valve, it will not close on command. No spare in the station store.

Tail plate reads SYN-4471-02, need one each. Please get engineering to confirm the number before we order.

Aircraft is due out as RB 218 at 09:40 with 132 booked. Will need about four hours to fit and check once the part is here.`;

export const DALLAS_INTAKE = {
  registration: 'N0472R',
  aircraft_type: 'SJ-200',
  station: 'Dallas',
  fault: 'Left bleed air valve will not close on command',
  next_flight: 'RB 218',
  next_flight_time: '09:40',
  passengers: 132,
  contact: null,
  part_number: 'SYN-4471-02',
  part_description: 'Bleed air valve',
  quantity: 1,
  summary: [
    { text: 'N0472R has been grounded at Dallas since 06:10 CT with a left engine bleed fault.', quote: 'N0472R (SJ-200) is AOG at Dallas as of 06:10 CT.' },
    { text: 'The left bleed air valve will not close, and the station has no spare.', quote: 'it will not close on command. No spare in the station store.' },
    { text: 'The note gives part number SYN-4471-02, which engineering still has to confirm.', quote: 'Please get engineering to confirm the number before we order.' },
  ],
};

export const SUPPLIERS = [
  {
    id: 1, name: 'Tamarind Aero Supply', city: 'Miami', email: 'aog@tamarind.example',
    profile: { reply: 45, price: 18400, lead: 540, condition: 'Overhauled', docs: ['release', 'conformance'], risk: 'high', route: 'with a tight 35-minute connection in Atlanta', valid: 12 },
  },
  {
    id: 2, name: 'Copperline Aviation Parts', city: 'Phoenix', email: 'desk@copperline.example',
    profile: { reply: 75, price: 21900, lead: 960, condition: 'Overhauled', docs: ['release', 'trace', 'conformance'], risk: 'low', route: 'on a direct service with no connections', valid: 24 },
  },
  {
    id: 3, name: 'Halden Rotables', city: 'Chicago', email: 'quotes@halden.example',
    profile: { reply: 150, price: 19800, lead: 780, condition: 'Serviceable', docs: ['release', 'trace', 'conformance'], risk: 'medium', route: 'by road and then an evening flight', valid: 24 },
  },
];

/** Price varies by part, but the Dallas valve always has the briefed prices. */
export function supplierPrice(supplier, partNumber) {
  if (partNumber === 'SYN-4471-02') return supplier.profile.price;
  const n = [...partNumber].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 997, 7);
  return Math.round((supplier.profile.price * (0.4 + n / 997)) / 50) * 50;
}

export function supplierReply(supplier, part, incident) {
  const p = supplier.profile;
  const absent = part.required_docs.filter((d) => !p.docs.includes(d));
  return {
    subject: `RE: AOG quote request, ${part.part_number} for ${incident.registration}`,
    body: `Hello,

We have ${part.quantity} x ${part.part_number} on the shelf in ${supplier.city}, ${p.condition.toLowerCase()} condition. Price is USD ${supplierPrice(supplier, part.part_number).toLocaleString('en-US')} and the quote is valid for ${p.valid} hours.

Shelf to aircraft in ${incident.station} is about ${p.lead / 60} hours, ${p.route}.

Attached: ${list(p.docs)}.${absent.length ? `\nWe are still looking for the ${list(absent)} and will follow up.` : ''}

Regards,
AOG desk, ${supplier.name}`,
  };
}

export { requestEmail };
