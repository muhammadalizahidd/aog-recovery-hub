export class Fail extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const MIN = 60_000;
export const addMin = (d, m) => new Date(new Date(d).getTime() + m * MIN);

const TZ = 'America/Chicago';
const clockFmt = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const dayFmt = new Intl.DateTimeFormat('en-US', { timeZone: TZ, month: 'short', day: 'numeric' });
/** "01:00 CT on Jan 13" */
export const clock = (d) => `${clockFmt.format(new Date(d))} CT on ${dayFmt.format(new Date(d))}`;

/** "18:50", Central */
export const timeOfDay = (d) => clockFmt.format(new Date(d));

export const duration = (minutes) => {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return [h && `${h} hour${h === 1 ? '' : 's'}`, m && `${m} minutes`].filter(Boolean).join(' ') || '0 minutes';
};
export const money = (cents) => `$${(cents / 100).toLocaleString('en-US')}`;
