import { MINUTE } from './time';

/** Sent by a visible tab to ask the background page to refresh calendars. */
export const REFRESH_CALENDARS = 'refresh-calendars';

const CALENDAR_MAX_AGE = 5 * MINUTE;

export function isStale(fetchedAt: number, now: number): boolean {
  // A time in the future means the computer's clock was put back.
  return now - fetchedAt > CALENDAR_MAX_AGE || fetchedAt > now;
}
