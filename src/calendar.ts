/** Turning iCalendar feeds into plain events. */
import ICAL from 'ical.js';
import { DAY, HOUR } from './time';
import type { CalendarEvent } from './types';

const LOOK_BACK = 12 * HOUR;
const LOOK_AHEAD = 7 * DAY;
/** Stops a runaway rule (say, every second since 1970) from hanging the background page. */
const MAX_OCCURRENCES = 100_000;

/* ---------- Join links ---------- */

const JOIN_HOSTS = ['teams.microsoft.com', 'teams.live.com', 'teams.cloud.microsoft', 'meet.google.com', 'zoom.us', 'zoomgov.com', 'webex.com'];
const JOIN_PROPERTIES = ['x-google-conference', 'x-microsoft-skypeteamsmeetingurl', 'url', 'location', 'description'];

/** The first video-call link in some text, or null. Only known meeting hosts count. */
export function findJoinUrl(text: string): string | null {
  for (const [match] of text.replace(/&amp;/gi, '&').matchAll(/https:\/\/[^\s<>"'\\]+/gi)) {
    try {
      const url = new URL(match.replace(/[)\].,;:!?]+$/, ''));
      if (JOIN_HOSTS.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`))) return url.href;
    } catch {
      // Not a real address; keep looking.
    }
  }
  return null;
}

function joinUrlOf(vevent: ICAL.Component): string | null {
  for (const name of JOIN_PROPERTIES) {
    for (const prop of vevent.getAllProperties(name)) {
      const found = findJoinUrl(String(prop.getFirstValue() ?? ''));
      if (found) return found;
    }
  }
  return null;
}

/* ---------- Time zones ---------- */

/** A zone the feed names but doesn't define, worked out from the browser's own zone data. */
class IntlTimezone extends ICAL.Timezone {
  private format: Intl.DateTimeFormat;

  constructor(tzid: string, timeZone: string) {
    super({ tzid });
    this.format = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
  }

  private offsetAt(utc: number): number {
    const p: Record<string, number> = {};
    for (const { type, value } of this.format.formatToParts(utc)) p[type] = Number(value);
    return Date.UTC(p.year!, p.month! - 1, p.day, p.hour, p.minute, p.second) - utc;
  }

  /** Seconds east of UTC for a wall-clock time in this zone. */
  override utcOffset(time: ICAL.Time): number {
    const wall = wallClock(time);
    return this.offsetAt(wall - this.offsetAt(wall)) / 1000;
  }
}

/** ical.js uses a feed's own VTIMEZONE first and only then the zones registered here. */
function registerNamedZones(feed: string): void {
  const unfolded = feed.replace(/\r?\n[ \t]/g, '');
  for (const [, quoted, bare] of unfolded.matchAll(/;TZID=(?:"([^"]+)"|([^":;\r\n]+))/gi)) {
    const tzid = (quoted ?? bare)!;
    if (ICAL.TimezoneService.has(tzid)) continue;
    // Some feeds prefix the name, as in "/freeassociation.sourceforge.net/Europe/London".
    const parts = tzid.split('/').filter(Boolean);
    for (const name of [parts.join('/'), parts.slice(-3).join('/'), parts.slice(-2).join('/')]) {
      try {
        ICAL.TimezoneService.register(new IntlTimezone(tzid, name), tzid);
        break;
      } catch {
        // Not a zone the browser knows by that name.
      }
    }
  }
}

function wallClock(t: ICAL.Time): number {
  return Date.UTC(t.year, t.month - 1, t.day, t.hour, t.minute, t.second);
}

function toEpoch(t: ICAL.Time): number {
  if (!t.zone || t.zone === ICAL.Timezone.localTimezone) {
    return new Date(t.year, t.month - 1, t.day, t.hour, t.minute, t.second).getTime();
  }
  return wallClock(t) - t.zone.utcOffset(t) * 1000;
}

/* ---------- Events ---------- */

/** A set of occurrences to leave out, given as exact times or whole dates. */
class Exclusions {
  private times = new Set<number>();
  private dates = new Set<string>();

  add(t: ICAL.Time): void {
    if (t.isDate) this.dates.add(t.toString().slice(0, 10));
    else this.times.add(toEpoch(t));
  }

  has(t: ICAL.Time, epoch: number): boolean {
    return this.times.has(epoch) || this.dates.has(t.toString().slice(0, 10));
  }
}

function timesOf(vevent: ICAL.Component, name: string): ICAL.Time[] {
  return vevent
    .getAllProperties(name)
    .flatMap((prop) => prop.getValues() as unknown[])
    .map((value) => (value instanceof ICAL.Period ? value.start : value))
    .filter((value): value is ICAL.Time => value instanceof ICAL.Time);
}

const textOf = (vevent: ICAL.Component, name: string) => String(vevent.getFirstPropertyValue(name) ?? '').trim();

function isSkipped(vevent: ICAL.Component): boolean {
  const start = vevent.getFirstPropertyValue('dtstart');
  return (
    !(start instanceof ICAL.Time) ||
    start.isDate ||
    textOf(vevent, 'x-microsoft-cdo-alldayevent').toUpperCase() === 'TRUE' ||
    textOf(vevent, 'status').toUpperCase() === 'CANCELLED' ||
    /^cancell?ed:/i.test(textOf(vevent, 'summary'))
  );
}

function lengthOf(vevent: ICAL.Component, start: ICAL.Time): number {
  const end = vevent.getFirstPropertyValue('dtend');
  if (end instanceof ICAL.Time) return Math.max(0, toEpoch(end) - toEpoch(start));
  const length = vevent.getFirstPropertyValue('duration');
  return length instanceof ICAL.Duration ? Math.max(0, length.toSeconds() * 1000) : 0;
}

/** Start times of every occurrence that could fall before `until`, leaving out excluded ones. */
function occurrences(vevent: ICAL.Component, start: ICAL.Time, from: number, until: number, excluded: Exclusions): Set<number> {
  const found = new Set<number>();
  const add = (t: ICAL.Time) => {
    // Working out exact zone offsets is slow, so first drop anything clearly too old.
    if (wallClock(t) < from - 2 * DAY) return;
    const epoch = toEpoch(t);
    if (!excluded.has(t, epoch)) found.add(epoch);
  };
  add(start);
  for (const extra of timesOf(vevent, 'rdate')) if (!extra.isDate) add(extra);
  for (const prop of vevent.getAllProperties('rrule')) {
    const rule = prop.getFirstValue() as unknown as ICAL.Recur;
    if (rule.until?.isDate) {
      // A date-only UNTIL includes occurrences during that day.
      const { year, month, day } = rule.until;
      rule.until = new ICAL.Time({ year, month, day, hour: 23, minute: 59, second: 59, isDate: false }, start.zone);
    }
    const iterator = rule.iterator(start);
    for (let i = 0; i < MAX_OCCURRENCES; i++) {
      const t = iterator.next();
      if (!t || wallClock(t) > until + 2 * DAY) break;
      add(t);
    }
  }
  return found;
}

/** Parse a feed, dropping any event ical.js can't read rather than losing the whole calendar. */
function parseFeed(feed: string): unknown[] {
  try {
    return ICAL.parse(feed);
  } catch {
    const readable = feed.replace(/^BEGIN:VEVENT\r?\n[\s\S]*?^END:VEVENT[ \t]*(?:\r?\n|$)/gim, (block) => {
      try {
        ICAL.parse(block);
        return block;
      } catch (error) {
        console.warn('Skipped a calendar event that could not be read', error);
        return '';
      }
    });
    return ICAL.parse(readable);
  }
}

/** Read one feed. Throws if the text isn't a calendar at all. */
export function parseCalendar(feed: string, source: string, now: number): CalendarEvent[] {
  if (!/BEGIN:VCALENDAR/i.test(feed)) throw new Error('Not an iCalendar feed');
  registerNamedZones(feed);
  const parsed = parseFeed(feed);
  // A file with several calendars parses to a list of them.
  const roots = (typeof parsed[0] === 'string' ? [parsed] : parsed) as unknown[][];
  const from = now - LOOK_BACK;
  const until = now + LOOK_AHEAD;
  const events: CalendarEvent[] = [];

  for (const root of roots) {
    const vevents = new ICAL.Component(root as never).getAllSubcomponents('vevent');

    // Occurrences that were moved or edited have their own VEVENT, so the series must not repeat them.
    const moved = new Map<string, Exclusions>();
    for (const vevent of vevents) {
      const id = vevent.getFirstPropertyValue('recurrence-id');
      if (!(id instanceof ICAL.Time)) continue;
      const uid = textOf(vevent, 'uid');
      if (!moved.has(uid)) moved.set(uid, new Exclusions());
      moved.get(uid)!.add(id);
    }

    for (const vevent of vevents) {
      try {
        if (isSkipped(vevent)) continue;
        const start = vevent.getFirstPropertyValue('dtstart') as unknown as ICAL.Time;
        const uid = textOf(vevent, 'uid');
        const isOverride = vevent.hasProperty('recurrence-id');
        const excluded = (!isOverride && moved.get(uid)) || new Exclusions();
        for (const t of timesOf(vevent, 'exdate')) excluded.add(t);
        const length = lengthOf(vevent, start);
        const starts = isOverride ? [toEpoch(start)] : occurrences(vevent, start, from - length, until, excluded);
        for (const at of starts) {
          if (at + length <= from || at >= until) continue;
          events.push({
            id: `${uid}@${at}`,
            title: textOf(vevent, 'summary') || 'Untitled event',
            start: at,
            end: at + length,
            joinUrl: joinUrlOf(vevent),
            source,
          });
        }
      } catch (error) {
        // One malformed event shouldn't hide the rest of the calendar.
        console.warn('Skipped a calendar event that could not be read', error);
      }
    }
  }
  return events.sort((a, b) => a.start - b.start);
}

/* ---------- Combining feeds ---------- */

export type FeedResult = { url: string; events: CalendarEvent[] } | { url: string; problem: string };

export function loadProblem(url: string): string {
  return `Couldn't load the calendar from ${new URL(url).hostname}. Check the link in settings.`;
}

/** Take fresh events where a feed loaded, and keep the last good ones where it didn't. */
export function mergeFeeds(previous: CalendarEvent[], results: FeedResult[]): { events: CalendarEvent[]; error: string | null } {
  const events = results.flatMap((r) => ('events' in r ? r.events : previous.filter((e) => e.source === r.url)));
  const problems = new Set(results.flatMap((r) => ('problem' in r ? [r.problem] : [])));
  return { events: events.sort((a, b) => a.start - b.start), error: [...problems].join(' ') || null };
}
