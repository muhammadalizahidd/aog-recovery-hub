import * as s from './services.js';
import { draftUpdate, extractQuote, readNote } from './ai.js';
import { resetDemo } from './seed.js';
import { EPOCH } from './samples.js';
import { addMin } from './util.js';

/** Replay the Dallas story through the real services, up to a chapter. */
export const CHAPTERS = ['start', 'quotes', 'decision', 'delay', 'delivered', 'closed'];

export async function playTo(db, chapter) {
  const reached = (c) => CHAPTERS.indexOf(chapter) >= CHAPTERS.indexOf(c);
  await resetDemo(db);
  if (!reached('quotes')) return {};
  const people = Object.fromEntries((await db.query('select * from aog.users')).map((u) => [u.role, u]));
  const { coordinator, reviewer, manager } = people;
  const run = async (fn, user, args) => {
    const { result, drafts } = await fn(db, user, args);
    for (const d of drafts) await draftUpdate(db, d);
    return result;
  };
  const load = (id) => s.getIncident(db.query, id);

  const n = await readNote(s.DALLAS_NOTE);
  const { id } = await run(s.createIncident, coordinator, {
    registration: n.registration, aircraft_type: n.aircraft_type, station: n.station, fault: n.fault, next_flight: n.next_flight,
    next_flight_at: addMin(EPOCH, 210), passengers: n.passengers, contact: 'Dallas line desk, 555-0118', note: s.DALLAS_NOTE,
    part_number: n.part_number, part_description: n.part_description, quantity: n.quantity,
  });
  await run(s.triage, coordinator, { id, urgency: 'critical' });
  const part = (await load(id)).parts[0];
  await run(s.confirmPart, reviewer, { id: part.id, part_number: part.part_number });
  await run(s.sendRequests, coordinator, { id: part.id, supplier_ids: [1, 2, 3], deadline_minutes: 120 });
  const next = () => run(s.advance, coordinator, { incident_id: id });
  await next();
  await next();
  if (!reached('decision')) return { id };

  for (const r of (await load(id)).requests.filter((x) => x.status === 'replied')) {
    const { output } = await extractQuote(db, r.id);
    await run(s.confirmQuote, coordinator, { request_id: r.id, ...output });
  }
  const best = (await load(id)).requests.find((r) => r.supplier_id === 2).quote;
  await run(s.reviewDocs, reviewer, { id: best.id });
  await next();
  if (!reached('delay')) return { id };

  const send = async () => {
    const u = (await load(id)).updates.find((x) => x.status === 'draft');
    if (u) await run(s.approveUpdate, manager, { id: u.id });
  };
  await run(s.approveQuote, manager, { id: best.id, reason: 'Complete documents and a direct route. The faster option has no trace statement.' });
  await send();
  await next();
  await next();
  if (!reached('delivered')) return { id };

  await send();
  await next();
  if (!reached('closed')) return { id };

  await run(s.receivePart, reviewer, { id: part.id });
  await run(s.recordRelease, reviewer, { id, reference: 'SYN-REL-2012' });
  await send();
  await run(s.closeIncident, coordinator, { id });
  return { id };
}
