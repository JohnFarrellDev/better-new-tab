import { MINUTE } from './time';
import type { CalendarEvent, Meeting } from './types';

/** Turn weekly slots into events from yesterday to 7 days ahead, at the same local time each day. */
export function expandMeetings(meetings: Meeting[], now: number): CalendarEvent[] {
  const today = new Date(now);
  const events: CalendarEvent[] = [];
  for (const meeting of meetings) {
    const [hours = 0, minutes = 0] = meeting.start.split(':').map(Number);
    for (let offset = -1; offset <= 7; offset++) {
      // Building from local parts, rather than adding 24 h, keeps the wall-clock time across clock changes.
      const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset, hours, minutes);
      if (!meeting.days.includes(start.getDay())) continue;
      events.push({
        id: `${meeting.id}@${start.getTime()}`,
        title: meeting.name,
        start: start.getTime(),
        end: start.getTime() + meeting.minutes * MINUTE,
        joinUrl: null,
        source: 'meeting',
      });
    }
  }
  return events;
}
