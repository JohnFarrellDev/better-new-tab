export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

const pad = (n: number) => String(n).padStart(2, '0');

/** Local time as "09:30". */
export function clock(ms: number): string {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Whole calendar days from one local date to another. Unaffected by clock changes. */
export function calendarDays(from: number, to: number): number {
  const a = new Date(from);
  const b = new Date(to);
  const utc = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.round((utc(b) - utc(a)) / DAY);
}

/** "12 min", "1 h", "1 h 5 min", rounded up so it never reads "0 min". */
export function duration(ms: number): string {
  const total = Math.max(1, Math.ceil(ms / MINUTE));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

/** "24:58". Rounded up so a fresh 25 minutes reads 25:00 and zero means done. */
export function countdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
}

/** "Monday 5 January". */
export function longDate(ms: number): string {
  const d = new Date(ms);
  const part = (o: Intl.DateTimeFormatOptions) => d.toLocaleDateString('en-GB', o);
  return `${part({ weekday: 'long' })} ${d.getDate()} ${part({ month: 'long' })}`;
}

/** When something starts, read after its name: "in 12 min", "at 16:00", "tomorrow at 09:30". */
export function startsWhen(start: number, now: number): string {
  if (start - now <= 2 * HOUR) return `in ${duration(start - now)}`;
  const days = calendarDays(now, start);
  if (days === 0) return `at ${clock(start)}`;
  if (days === 1) return `tomorrow at ${clock(start)}`;
  if (days < 7) {
    const weekday = new Date(start).toLocaleDateString('en-GB', { weekday: 'long' });
    return `on ${weekday} at ${clock(start)}`;
  }
  return `on ${longDate(start)} at ${clock(start)}`;
}
