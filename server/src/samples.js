import { listDocs as list, requestEmail } from '../../shared/email.js';
import { CONDITIONS, REQUIRED_DOCS } from '../../shared/rules.js';
import { addMin, timeOfDay } from './util.js';

// Synthetic data. Every company, aircraft, part and person here is fictional.

export const OPERATOR = 'Redbud Regional Air';

/** The technician's note shown on the front page. */
export const DALLAS_NOTE = `From: Line maintenance, Dallas
Subject: N0472R grounded, gate 14

N0472R (SJ-200) is AOG at Dallas as of 06:10 CT. Crew got a left engine bleed fault on start. Troubleshooting points to the left bleed air valve, it will not close on command. No spare in the station store.

Tail plate reads SYN-4471-02, need one each. Please get engineering to confirm the number before we order.

Aircraft is due out as RB 218 at 09:40 with 132 booked. Will need about four hours to fit and check once the part is here.`;

// ---------------------------------------------------------------- Suppliers

/** `profile` holds three fixed quotes for the front page. The app itself asks for new ones each time. */
export const SUPPLIERS = [
  { name: 'Tamarind Aero Supply', city: 'Miami', profile: { price: 18400, lead: 540, docs: ['release', 'conformance'], risk: 'high' } },
  { name: 'Copperline Aviation Parts', city: 'Phoenix', profile: { price: 21900, lead: 960, docs: REQUIRED_DOCS, risk: 'low' } },
  { name: 'Halden Rotables', city: 'Chicago', profile: { price: 19800, lead: 780, docs: REQUIRED_DOCS, risk: 'medium' } },
  { name: 'Larkspur Components', city: 'Atlanta' },
  { name: 'Northmoor Air Spares', city: 'Minneapolis' },
  { name: 'Quillfeather Aviation', city: 'Seattle' },
  { name: 'Saltgrass Rotables', city: 'Houston' },
  { name: 'Ferrowick Parts Exchange', city: 'Cleveland' },
  { name: 'Bluestem Aero Stores', city: 'Kansas City' },
  { name: 'Osprey Creek Supply', city: 'Tampa' },
  { name: 'Juniper Line Aviation', city: 'Salt Lake City' },
  { name: 'Marrowstone Airparts', city: 'Portland' },
  { name: 'Cinderhill Avionics', city: 'Charlotte' },
  { name: 'Wexcombe Turbine Stock', city: 'Boston' },
].map((s, n) => ({ id: n + 1, email: `aog@${s.name.split(' ')[0].toLowerCase()}.example`, profile: {}, ...s }));

/** Where the chance comes from. Tests replace it, so that they can repeat a case. */
export const dice = { roll: Math.random };
const between = (a, b) => a + dice.roll() * (b - a);
const pick = (list) => list[Math.floor(dice.roll() * list.length)];
const chance = (p) => dice.roll() < p;

const ROUTES = {
  low: ['on a direct flight with no connections', 'direct by road, door to door'],
  medium: ['with one connection in Denver', 'by road and then an evening flight', 'with one connection in Atlanta'],
  high: ['with a tight 35-minute connection in Atlanta', 'with a tight connection in Chicago'],
};

/** A price level that always comes out the same for one part number. */
const listPrice = (partNumber) => 3000 + ([...partNumber].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 9973, 7) / 9973) * 24000;

/**
 * One reply for each supplier asked, all different. Some decline, some lack a document or offer something
 * else, as in real life. At least one reply can always be approved, so that a recovery never gets stuck.
 */
export function supplierReplies(suppliers, part) {
  const sure = Math.floor(dice.roll() * suppliers.length);
  return suppliers.map((supplier, n) => {
    const safe = n === sure;
    if (!safe && chance(0.14)) return { supplier, declined: pick(['It is out of stock, and we expect the next one in about ten days.', 'Our last unit went out this morning.', 'We only hold this part for contract customers.']) };
    const risk = pick(['low', 'low', 'medium', 'medium', 'high']);
    const allowed = CONDITIONS.slice(0, CONDITIONS.indexOf(part.condition) + 1);
    const condition = !safe && chance(0.08) ? 'Serviceable' : pick(allowed);
    const lead = Math.round(between(4, { low: 22, medium: 30, high: 15 }[risk]) * 2) / 2;
    const price = Math.round((listPrice(part.part_number) * between(0.8, 1.25) * { New: 1.3, Overhauled: 1, Serviceable: 0.85 }[condition] * (lead < 8 ? 1.12 : 1)) / 50) * 50;
    const missing = !safe && chance(0.28) ? pick(part.required_docs) : null;
    return {
      supplier, risk, condition, lead, price, route: pick(ROUTES[risk]), valid: pick([24, 48, 72]), docs: part.required_docs.filter((d) => d !== missing), missing,
      part_number: !safe && chance(0.06) ? `${part.part_number}A` : part.part_number,
    };
  });
}

export function replyEmail(r, part, incident) {
  const subject = `RE: AOG quote request, ${part.part_number} for ${incident.registration}`;
  if (r.declined) return { subject, body: `Hello,\n\nWe cannot help with ${part.part_number} this time. ${r.declined}\n\nRegards,\nAOG desk, ${r.supplier.name}` };
  return {
    subject,
    body: `Hello,

We have ${part.quantity} x ${r.part_number} on the shelf in ${r.supplier.city}, ${r.condition.toLowerCase()} condition. Price is USD ${r.price.toLocaleString('en-US')} and the quote is valid for ${r.valid} hours.${r.part_number === part.part_number ? '' : ' Please note that this is a later issue of the number you asked for.'}

Shelf to aircraft in ${incident.station} is about ${r.lead} hours, ${r.route}.

${r.docs.length ? `Attached: ${list(r.docs)}.` : 'The documents will follow.'}${r.missing ? `\nWe are still looking for the ${list([r.missing])}. Ask us and we will send it.` : ''}

Regards,
AOG desk, ${r.supplier.name}`,
  };
}
export { requestEmail };

// --------------------------------------------------- Reports from the stations

/** Technicians' notes that wait to be opened, with times that fit the moment they arrive. */
export function incomingReports(now) {
  const make = (minutesAgo, r) => {
    const received_at = addMin(now, -minutesAgo);
    const grounded = timeOfDay(addMin(received_at, -25));
    const leaves = timeOfDay(addMin(received_at, r.flightIn));
    const body = r.body(grounded, leaves);
    const { flightIn, body: _, summary, ...facts } = r;
    return {
      sender: `Line maintenance, ${r.station}`, station: r.station, subject: `${r.registration} grounded`, body, received_at,
      reading: { ...facts, aircraft_type: 'SJ-200', quantity: 1, contact: null, grounded_time: grounded, next_flight_time: leaves, summary: summary(grounded, leaves) },
    };
  };
  return [
    make(12, {
      registration: 'N0472R', station: 'Dallas', fault: 'Left bleed air valve will not close on command', next_flight: 'RB 218', passengers: 132, part_number: 'SYN-4471-02', part_description: 'Bleed air valve', flightIn: 205,
      body: (g, f) => DALLAS_NOTE.replace('06:10', g).replace('09:40', f),
      summary: (g) => [
        { text: `N0472R has been grounded at Dallas since ${g} CT with a left engine bleed fault.`, quote: `N0472R (SJ-200) is AOG at Dallas as of ${g} CT.` },
        { text: 'The left bleed air valve will not close, and the station has no spare.', quote: 'it will not close on command. No spare in the station store.' },
        { text: 'The note gives part number SYN-4471-02, which engineering still has to confirm.', quote: 'Please get engineering to confirm the number before we order.' },
      ],
    }),
    make(41, {
      registration: 'N0744M', station: 'Memphis', fault: 'Cabin temperature will not hold on the right pack', next_flight: 'RB 361', passengers: 96, part_number: 'SYN-2110-04', part_description: 'Temperature control valve', flightIn: 640,
      body: (g, f) => `From: Line maintenance, Memphis\nSubject: N0744M, right pack\n\nN0744M (SJ-200) taken out of service at Memphis at ${g} CT. Cabin temperature will not hold on the right pack. We swapped the sensor with no change, so it looks like the temperature control valve.\n\nPart is SYN-2110-04, one each. None here.\n\nNext out is RB 361 at ${f} with 96 booked.`,
      summary: (g) => [
        { text: `N0744M has been out of service at Memphis since ${g} CT.`, quote: `N0744M (SJ-200) taken out of service at Memphis at ${g} CT.` },
        { text: 'The right pack does not hold the cabin temperature. A new sensor did not help.', quote: 'We swapped the sensor with no change, so it looks like the temperature control valve.' },
      ],
    }),
    make(67, {
      registration: 'N0319E', station: 'Phoenix', fault: 'Weather radar display blank', next_flight: 'RB 642', passengers: 74, part_number: 'SYN-7730-01', part_description: 'Radar display unit', flightIn: 1130,
      body: (g, f) => `From: Line maintenance, Phoenix\nSubject: N0319E radar\n\nN0319E (SJ-200) grounded at Phoenix since ${g} CT. Weather radar display blank after a power reset. Connections are fine, so the display unit has failed.\n\nNeed one SYN-7730-01, radar display unit.\n\nDue out as RB 642 at ${f}, 74 booked.`,
      summary: (g) => [
        { text: `N0319E has been grounded at Phoenix since ${g} CT with a blank weather radar display.`, quote: `N0319E (SJ-200) grounded at Phoenix since ${g} CT. Weather radar display blank after a power reset.` },
        { text: 'The connections are fine, so the display unit has failed.', quote: 'Connections are fine, so the display unit has failed.' },
      ],
    }),
  ];
}
