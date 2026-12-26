/** What is on now, what is next, and how the next 90 minutes are laid out. */
import { MINUTE } from './time';
import type { CalendarEvent } from './types';

/** All events in start order, showing an event that is in two calendars only once. */
export function mergeAgenda(...lists: CalendarEvent[][]): CalendarEvent[] {
  const byKey = new Map<string, CalendarEvent>();
  for (const event of lists.flat()) {
    const key = JSON.stringify([event.title, event.start, event.end]);
    const seen = byKey.get(key);
    if (!seen || (!seen.joinUrl && event.joinUrl)) byKey.set(key, event);
  }
  return [...byKey.values()].sort((a, b) => a.start - b.start || a.end - b.end);
}

export function overlaps(a: { start: number; end: number }, b: { start: number; end: number }): boolean {
  return a.start < b.end && b.start < a.end;
}

export interface Agenda {
  current: CalendarEvent | null;
  next: CalendarEvent | null;
  /** Another event that overlaps the next one. */
  clash: CalendarEvent | null;
  /** Events worth a Join button now. */
  joinable: CalendarEvent[];
}

/** Expects events in start order, as mergeAgenda returns them. */
export function agendaAt(events: CalendarEvent[], now: number): Agenda {
  // If two are on at once, the one that started last is most likely the one you are in.
  const current = events.findLast((e) => e.start <= now && e.end > now) ?? null;
  const next = events.find((e) => e.start > now) ?? null;
  const clash = next ? (events.find((e) => e !== next && e.end > now && overlaps(e, next)) ?? null) : null;
  const joinable = [current, next && next.start - now <= 15 * MINUTE ? next : null].filter(
    (e): e is CalendarEvent => !!e?.joinUrl,
  );
  return { current, next, clash, joinable };
}

/** Put overlapping items in separate rows, using as few rows as possible. Expects start order. */
export function assignRows<T extends { start: number; end: number }>(items: T[]): { item: T; row: number }[] {
  const rowEnds: number[] = [];
  return items.map((item) => {
    const free = rowEnds.findIndex((end) => end <= item.start);
    const row = free === -1 ? rowEnds.length : free;
    rowEnds[row] = item.end;
    return { item, row };
  });
}

/** Quarter-hour marks on the wall clock between two moments. */
export function ticks(from: number, to: number): { at: number; labelled: boolean }[] {
  const first = new Date(from);
  first.setMinutes(Math.ceil((first.getMinutes() + (first.getSeconds() * 1000 + first.getMilliseconds()) / MINUTE) / 15) * 15, 0, 0);
  const result = [];
  for (let at = first.getTime(); at <= to; at += 15 * MINUTE) {
    result.push({ at, labelled: new Date(at).getMinutes() % 30 === 0 });
  }
  return result;
}
