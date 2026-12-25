// Values for the Autofill buttons. All of them are synthetic.
import { fromLocal, toLocal } from './format';

type Report = { registration: string; station: string; aircraft_type: string; fault: string; next_flight: string; passengers: string; contact: string; part_number: string; part_description: string; quantity: string };

export const REPORTS: Report[] = [
  { registration: 'N0472R', station: 'Dallas', aircraft_type: 'SJ-200', fault: 'Left bleed air valve will not close on command', next_flight: 'RB 218', passengers: '132', contact: 'Dallas line desk, 555-0118', part_number: 'SYN-4471-02', part_description: 'Bleed air valve', quantity: '1' },
  { registration: 'N0744M', station: 'Memphis', aircraft_type: 'SJ-200', fault: 'Cabin temperature will not hold on the right pack', next_flight: 'RB 361', passengers: '96', contact: 'Memphis line desk, 555-0142', part_number: 'SYN-2110-04', part_description: 'Temperature control valve', quantity: '1' },
  { registration: 'N0390H', station: 'Chicago', aircraft_type: 'SJ-200', fault: 'Number 1 brake worn beyond limits', next_flight: 'RB 507', passengers: '118', contact: 'Chicago line desk, 555-0163', part_number: 'SYN-3242-06', part_description: 'Brake assembly', quantity: '1' },
  { registration: 'N0319E', station: 'Denver', aircraft_type: 'SJ-200', fault: 'Weather radar display blank', next_flight: 'RB 642', passengers: '74', contact: 'Denver line desk, 555-0175', part_number: 'SYN-7730-01', part_description: 'Radar display unit', quantity: '1' },
];

export const PART = { part_number: 'SYN-3240-15', description: 'Main wheel assembly', quantity: '1' };
export const ACTION = 'Call the station to confirm that the bay and crew are ready';
export const REASONS = {
  approve: 'The documents are complete and reviewed, and the delivery time is acceptable.',
  reject: 'The documents do not cover the traceability that we need.',
  withdraw: 'The supplier told us that the part is no longer available.',
  cancel: 'The report was a duplicate of an earlier one.',
};
export const releaseRef = (id: number) => `SYN-REL-${2000 + id}`;

/** The next time the desk clock shows this time of day, in the form's own format. */
export function nextLocal(time: string, now: string) {
  const at = `${toLocal(now).slice(0, 10)}T${time}`;
  return fromLocal(at) < new Date(now).toISOString() ? toLocal(new Date(Date.parse(fromLocal(at)) + 86_400_000).toISOString()) : at;
}
export const departure = (r: Report, now: string) =>
  r.station === 'Dallas' ? nextLocal('09:40', now) : toLocal(new Date(Date.parse(now) + 4 * 3_600_000).toISOString());

/** Sample values for the empty fields only, so nothing a person typed is replaced. */
export const fillEmpty = <T extends Record<string, any>>(form: T, sample: Partial<Record<keyof T, string>>): T =>
  ({ ...form, ...Object.fromEntries(Object.entries(sample).filter(([k]) => form[k] === '')) });
