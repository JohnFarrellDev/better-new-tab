import { describe, expect, it } from 'vitest';
import { findJoinUrl, loadProblem, mergeFeeds, parseCalendar } from '../src/calendar';
import type { CalendarEvent } from '../src/types';

const SOURCE = 'https://calendar.example.com/a.ics';
const at = (iso: string) => Date.parse(iso);
const vevent = (...lines: string[]) => ['BEGIN:VEVENT', ...lines, 'END:VEVENT'];
const feed = (...blocks: string[][]) =>
  ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:test', ...blocks.flat(), 'END:VCALENDAR'].join('\r\n');
const parse = (now: string, ...blocks: string[][]) => parseCalendar(feed(...blocks), SOURCE, at(now));
const starts = (events: CalendarEvent[]) => events.map((e) => new Date(e.start).toISOString().slice(0, 16));

const LONDON = [
  'BEGIN:VTIMEZONE', 'TZID:Europe/London',
  'BEGIN:DAYLIGHT', 'TZOFFSETFROM:+0000', 'TZOFFSETTO:+0100', 'DTSTART:19700329T010000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU', 'END:DAYLIGHT',
  'BEGIN:STANDARD', 'TZOFFSETFROM:+0100', 'TZOFFSETTO:+0000', 'DTSTART:19701025T020000', 'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU', 'END:STANDARD',
  'END:VTIMEZONE',
];

describe('recurring events', () => {
  const series = vevent('UID:s', 'SUMMARY:Stand-up', 'DTSTART:20250106T093000Z', 'DTEND:20250106T094500Z', 'RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', 'EXDATE:20260113T093000Z');

  it('expands within the window and leaves out deleted occurrences', () => {
    const events = parse('2026-01-12T08:00:00Z', series);
    expect(starts(events)).toEqual(['2026-01-12T09:30', '2026-01-14T09:30', '2026-01-15T09:30', '2026-01-16T09:30']);
    expect(events[0]).toMatchObject({ title: 'Stand-up', source: SOURCE, end: at('2026-01-12T09:45:00Z') });
  });
  it('shows a moved occurrence only at its new time', () => {
    const moved = vevent('UID:s', 'SUMMARY:Stand-up (late)', 'RECURRENCE-ID:20260114T093000Z', 'DTSTART:20260114T150000Z', 'DTEND:20260114T151500Z');
    expect(starts(parse('2026-01-12T08:00:00Z', series, moved))).toEqual(['2026-01-12T09:30', '2026-01-14T15:00', '2026-01-15T09:30', '2026-01-16T09:30']);
  });
  it('finds an occurrence moved into the window from beyond it', () => {
    const moved = vevent('UID:s', 'SUMMARY:Early', 'RECURRENCE-ID:20260209T093000Z', 'DTSTART:20260113T100000Z', 'DTEND:20260113T101500Z');
    expect(parse('2026-01-12T08:00:00Z', series, moved).map((e) => e.title)).toContain('Early');
  });
  it('drops an occurrence whose own entry is cancelled', () => {
    const gone = vevent('UID:s', 'SUMMARY:Stand-up', 'STATUS:CANCELLED', 'RECURRENCE-ID:20260114T093000Z', 'DTSTART:20260114T093000Z');
    expect(starts(parse('2026-01-12T08:00:00Z', series, gone))).not.toContain('2026-01-14T09:30');
  });
  it('honours COUNT, UNTIL and extra dates', () => {
    const count = vevent('UID:c', 'SUMMARY:c', 'DTSTART:20260112T090000Z', 'DURATION:PT30M', 'RRULE:FREQ=DAILY;COUNT=2', 'RDATE:20260116T120000Z');
    const until = vevent('UID:u', 'SUMMARY:u', 'DTSTART:20260112T100000Z', 'DURATION:PT30M', 'RRULE:FREQ=DAILY;UNTIL=20260113');
    expect(starts(parse('2026-01-12T08:00:00Z', count, until))).toEqual([
      '2026-01-12T09:00', '2026-01-12T10:00', '2026-01-13T09:00', '2026-01-13T10:00', '2026-01-16T12:00',
    ]);
  });
  it('only looks 12 hours back and 7 days ahead', () => {
    const daily = vevent('UID:d', 'SUMMARY:d', 'DTSTART:20260101T120000Z', 'DTEND:20260101T130000Z', 'RRULE:FREQ=DAILY');
    const found = starts(parse('2026-01-12T12:30:00Z', daily));
    expect(found[0]).toBe('2026-01-12T12:00');
    expect(found.at(-1)).toBe('2026-01-19T12:00');
  });
});

describe('time zones', () => {
  it('keeps the local time when clocks go forward', () => {
    const e = vevent('UID:l', 'SUMMARY:l', 'DTSTART;TZID=Europe/London:20260302T093000', 'DTEND;TZID=Europe/London:20260302T100000', 'RRULE:FREQ=DAILY', 'EXDATE;TZID=Europe/London:20260330T093000');
    expect(starts(parse('2026-03-28T00:00:00Z', LONDON, e)).slice(0, 4)).toEqual(['2026-03-28T09:30', '2026-03-29T08:30', '2026-03-31T08:30', '2026-04-01T08:30']);
  });
  it('trusts the definition in the feed over the name', () => {
    const custom = ['BEGIN:VTIMEZONE', 'TZID:Asia/Tokyo', 'BEGIN:STANDARD', 'TZOFFSETFROM:+0300', 'TZOFFSETTO:+0300', 'DTSTART:19700101T000000', 'END:STANDARD', 'END:VTIMEZONE'];
    const e = vevent('UID:t', 'SUMMARY:t', 'DTSTART;TZID=Asia/Tokyo:20260112T120000', 'DURATION:PT1H');
    expect(starts(parse('2026-01-12T08:00:00Z', custom, e))).toEqual(['2026-01-12T09:00']);
  });
  it('works out a named zone the feed does not define, across its own clock change', () => {
    // US clocks change on 8 March 2026, three weeks before UK ones.
    const e = vevent('UID:ny', 'SUMMARY:ny', 'DTSTART;TZID=America/New_York:20260301T100000', 'DTEND;TZID=America/New_York:20260301T103000', 'RRULE:FREQ=DAILY;UNTIL=20260309T140000Z');
    expect(starts(parse('2026-03-07T06:00:00Z', e))).toEqual(['2026-03-07T15:00', '2026-03-08T14:00', '2026-03-09T14:00']);
  });
  it('copes with a prefixed zone name', () => {
    const e = vevent('UID:p', 'SUMMARY:p', 'DTSTART;TZID=/example.org/America/New_York:20260112T100000', 'DURATION:PT1H');
    expect(starts(parse('2026-01-12T08:00:00Z', e))).toEqual(['2026-01-12T15:00']);
  });
  it('reads floating times as local', () => {
    const e = vevent('UID:f', 'SUMMARY:f', 'DTSTART:20260701T100000', 'DURATION:PT1H');
    expect(starts(parse('2026-07-01T05:00:00Z', e))).toEqual(['2026-07-01T09:00']);
  });
});

describe('skipped events', () => {
  it('leaves out all-day and cancelled events', () => {
    const time = ['DTSTART:20260112T100000Z', 'DTEND:20260112T110000Z'];
    const events = parse(
      '2026-01-12T08:00:00Z',
      vevent('UID:1', 'SUMMARY:Holiday', 'DTSTART;VALUE=DATE:20260112', 'DTEND;VALUE=DATE:20260113'),
      vevent('UID:2', 'SUMMARY:Off', 'STATUS:CANCELLED', ...time),
      vevent('UID:3', 'SUMMARY:Canceled: Review', ...time),
      vevent('UID:4', 'SUMMARY:Cancellation policy', ...time),
    );
    expect(events.map((e) => e.title)).toEqual(['Cancellation policy']);
  });
  it('keeps the rest when one event is malformed', () => {
    const events = parse(
      '2026-01-12T08:00:00Z',
      vevent('UID:1', 'SUMMARY:No start'),
      vevent('UID:2', 'SUMMARY:Bad', 'DTSTART:20260112T100000Z', 'RRULE:FREQ=NEVER'),
      vevent('UID:3', 'SUMMARY:Fine', 'DTSTART:20260112T100000Z', 'DURATION:PT1H'),
    );
    expect(events.map((e) => e.title)).toEqual(['Fine']);
  });
  it('rejects a page that is not a calendar', () => {
    expect(() => parseCalendar('<html>Sign in</html>', SOURCE, 0)).toThrow();
  });
});

describe('join links', () => {
  it('accepts only known meeting hosts', () => {
    expect(findJoinUrl('Join: https://us02web.zoom.us/j/123?pwd=a.')).toBe('https://us02web.zoom.us/j/123?pwd=a');
    expect(findJoinUrl('<a href="https://teams.microsoft.com/l/meetup-join/x?a=1&amp;b=2">')).toBe('https://teams.microsoft.com/l/meetup-join/x?a=1&b=2');
    expect(findJoinUrl('Docs https://example.com then https://meet.google.com/abc-defg-hij')).toBe('https://meet.google.com/abc-defg-hij');
    expect(findJoinUrl('https://acme.webex.com/meet/sam')).toBe('https://acme.webex.com/meet/sam');
    for (const bad of ['https://zoom.us.evil.com/j/1', 'https://notzoom.us/j/1', 'https://evil.com/?u=meet.google.com', 'http://zoom.us/j/1', 'https://zoom.us@evil.com/j/1', 'Room 4']) {
      expect(findJoinUrl(bad)).toBeNull();
    }
  });
  it('prefers the dedicated properties over the description', () => {
    const [event] = parse(
      '2026-01-12T08:00:00Z',
      vevent('UID:1', 'SUMMARY:x', 'DTSTART:20260112T100000Z', 'DURATION:PT1H', 'DESCRIPTION:Old link https://zoom.us/j/1', 'LOCATION:https://zoom.us/j/2', 'X-GOOGLE-CONFERENCE:https://meet.google.com/abc'),
    );
    expect(event?.joinUrl).toBe('https://meet.google.com/abc');
  });
});

describe('combining feeds', () => {
  const event = (id: string, source: string): CalendarEvent => ({ id, title: id, start: 1, end: 2, joinUrl: null, source });
  it('keeps the last good events of a feed that failed and drops removed feeds', () => {
    const a = 'https://a.example/x.ics';
    const b = 'https://b.example/secret-key.ics';
    const merged = mergeFeeds(
      [event('a-old', a), event('b-old', b), event('gone', 'https://c.example/')],
      [{ url: a, events: [event('a-new', a)] }, { url: b, problem: loadProblem(b) }],
    );
    expect(merged.events.map((e) => e.id)).toEqual(['a-new', 'b-old']);
    expect(merged.error).toBe("Couldn't load the calendar from b.example. Check the link in settings.");
  });
  it('has no error when everything loads', () => {
    expect(mergeFeeds([], [{ url: SOURCE, events: [] }]).error).toBeNull();
  });
});
