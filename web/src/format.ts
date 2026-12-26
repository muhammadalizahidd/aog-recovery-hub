import { ROLES } from '../../shared/rules.js';

const TZ = 'America/Chicago';
const time = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const day = new Intl.DateTimeFormat('en-US', { timeZone: TZ, month: 'short', day: 'numeric' });
const weekday = new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'short', month: 'short', day: 'numeric' });

export const ms = (d: string | Date) => new Date(d).getTime();
export const clock = (d: string | Date) => time.format(new Date(d));
export const date = (d: string | Date) => day.format(new Date(d));
export const longDate = (d: string) => weekday.format(new Date(d));
/** "18:50", or "18:50, Jan 13" when it is not the same day as `now`. */
export const when = (d: string, now: string) => (date(d) === date(now) ? clock(d) : `${clock(d)}, ${date(d)}`);

/** Elapsed time as h:mm */
export const span = (from: string, to: string) => {
  const m = Math.max(0, Math.round((ms(to) - ms(from)) / 60000));
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
};
export const hours = (minutes: number) => {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return [h ? `${h} h` : '', m || !h ? `${m} min` : ''].filter(Boolean).join(' ');
};
export const money = (cents: number) => `$${(cents / 100).toLocaleString('en-US')}`;

/** Desk time ("2027-01-12T09:40", US Central) to ISO, and back. */
export function toLocal(iso: string) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date(iso)).map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
export function fromLocal(local: string) {
  const guess = ms(`${local}:00Z`);
  const offset = ms(`${toLocal(new Date(guess).toISOString())}:00Z`) - guess;
  return new Date(guess - offset).toISOString();
}

/** The next, or the latest, moment at which the desk clock shows this time, as desk time. */
export function nearest(time: string, which: 'next' | 'last') {
  const now = Date.now();
  const at = [-1, 0, 1].map((d) => ms(fromLocal(`${toLocal(new Date(now + d * 86_400_000).toISOString()).slice(0, 10)}T${time}`)));
  const best = which === 'next' ? at.find((t) => t > now)! : at.findLast((t) => t <= now)!;
  return toLocal(new Date(best).toISOString());
}

export const initials = (name: string) => name.split(' ').map((w) => w[0]).join('').slice(0, 2);
export const roleTitle = (role: string) => (ROLES as Record<string, string>)[role];
/** Role name for use inside a sentence: "duty manager", but still "AOG coordinator". */
export const roleName = (role: string) => roleTitle(role).replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase());
