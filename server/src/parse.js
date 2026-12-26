import { DOCS } from '../../shared/rules.js';

// Reads notes and supplier emails with plain patterns. Used when the AI service is off.

export const squash = (s) => s.replace(/\s+/g, ' ').trim();

export function parseNote(text) {
  const get = (re) => text.match(re)?.[1] ?? null;
  const first = squash(text.replace(/^(From|To|Subject|Date):.*$/gim, '')).split(/(?<=[.!?])\s/)[0].slice(0, 200);
  return {
    registration: get(/\b(N\d[0-9A-Z]{2,5})\b/), aircraft_type: get(/\b(SJ-\d+)\b/), station: get(/\bat ([A-Z][a-z]+(?: [A-Z][a-z]+)?)/),
    fault: null, next_flight: get(/\b(RB ?\d{2,4})\b/), next_flight_time: get(/\b([01]\d:[0-5]\d|2[0-3]:[0-5]\d)\b(?! CT)/),
    grounded_time: get(/\b([01]\d:[0-5]\d|2[0-3]:[0-5]\d) CT\b/),
    passengers: Number(get(/(\d+) (?:booked|passengers|pax)/i)) || null, contact: null,
    part_number: get(/\b(SYN-[\dA-Z]+(?:-[\dA-Z]+)*)\b/), part_description: null, quantity: 1, summary: first ? [{ text: first, quote: first }] : [],
  };
}

export function parseReply(body) {
  const get = (re) => body.match(re)?.[1] ?? null;
  const num = (v) => (v ? Number(v.replaceAll(',', '')) : null);
  const attached = (get(/Attached: (.+?)\./) ?? '').toLowerCase();
  const route = get(/hours, (.+?)\./);
  return {
    part_number: get(/\b(SYN-[\dA-Z-]+)\b/), price: num(get(/USD ([\d,]+)/)), lead_hours: num(get(/about ([\d.]+) hours/)),
    condition: get(/, (\w+) condition/)?.replace(/^./, (c) => c.toUpperCase()) ?? null, location: get(/shelf in ([A-Z][A-Za-z ]+?),/),
    shipping_risk: !route ? null : /tight/.test(route) ? 'high' : /direct/.test(route) ? 'low' : 'medium',
    shipping_note: route && `Travels ${route}`, valid_hours: num(get(/valid for (\d+) hours/)),
    documents_attached: Object.keys(DOCS).filter((d) => attached.includes(DOCS[d].toLowerCase())),
  };
}
