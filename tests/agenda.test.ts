import { describe, expect, it } from 'vitest';
import { agendaAt, assignRows, mergeAgenda, ticks } from '../src/agenda';
import { expandMeetings } from '../src/meetings';
import { clock, MINUTE, startsWhen } from '../src/time';
import type { CalendarEvent, Meeting } from '../src/types';

const now = new Date(2026, 0, 14, 11, 0).getTime();
const event = (title: string, from: number, to: number, joinUrl: string | null = null): CalendarEvent => ({
  id: title, title, start: now + from * MINUTE, end: now + to * MINUTE, joinUrl, source: 's',
});
const link = 'https://meet.google.com/abc';

describe('now and next', () => {
  it('finds the current and next events', () => {
    const a = agendaAt([event('over', -60, -30), event('on', -10, 20), event('next', 30, 45), event('later', 60, 90)], now);
    expect([a.current?.title, a.next?.title, a.clash]).toEqual(['on', 'next', null]);
  });
  it('reports an event that overlaps the next one, but not one that only touches it', () => {
    expect(agendaAt([event('next', 30, 60), event('x', 45, 75)], now).clash?.title).toBe('x');
    expect(agendaAt([event('next', 30, 60), event('x', 60, 75)], now).clash).toBeNull();
    expect(agendaAt([event('on', -10, 40), event('next', 30, 60)], now).clash?.title).toBe('on');
  });
  it('offers to join the current event, and the next within 15 minutes', () => {
    const titles = (...events: CalendarEvent[]) => agendaAt(events, now).joinable.map((e) => e.title);
    expect(titles(event('on', -10, 20, link), event('soon', 15, 45, link))).toEqual(['on', 'soon']);
    expect(titles(event('later', 16, 45, link))).toEqual([]);
    expect(titles(event('no link', 5, 45))).toEqual([]);
  });
  it('shows an event that is in two calendars once, keeping its link', () => {
    const merged = mergeAgenda([event('b', 30, 60), event('a', 5, 10)], [event('b', 30, 60, link)]);
    expect(merged.map((e) => [e.title, e.joinUrl])).toEqual([['a', null], ['b', link]]);
  });
});

describe('wording', () => {
  const on = (d: number, h: number, m = 0) => startsWhen(new Date(2026, 0, d, h, m).getTime(), now);
  it('says when an event starts', () => {
    expect(startsWhen(now + 12 * MINUTE, now)).toBe('in 12 min');
    expect(startsWhen(now + 1000, now)).toBe('in 1 min');
    expect(on(14, 12)).toBe('in 1 h');
    expect(on(14, 12, 5)).toBe('in 1 h 5 min');
    expect(on(14, 16)).toBe('at 16:00');
    expect(on(15, 9, 30)).toBe('tomorrow at 09:30');
    expect(on(19, 9, 30)).toBe('on Monday at 09:30');
    expect(on(21, 9, 30)).toBe('on Wednesday 21 January at 09:30');
  });
});

describe('timeline', () => {
  it('gives overlapping meetings different rows and reuses free ones', () => {
    const rows = assignRows([event('a', 0, 30), event('b', 15, 45), event('c', 30, 60)]);
    expect(rows.map((r) => r.row)).toEqual([0, 1, 0]);
  });
  it('marks quarter hours and labels half hours', () => {
    const marks = ticks(now + 7 * MINUTE, now + 97 * MINUTE);
    expect(marks.map((t) => clock(t.at))).toEqual(['11:15', '11:30', '11:45', '12:00', '12:15', '12:30']);
    expect(marks.map((t) => t.labelled)).toEqual([false, true, false, true, false, true]);
    expect(ticks(now, now)).toHaveLength(1);
  });
});

describe('regular meetings', () => {
  const meeting: Meeting = { id: 'm', name: 'Stand-up', start: '09:30', minutes: 15, days: [1, 2, 3, 4, 5] };
  it('covers yesterday to 7 days ahead on the chosen days', () => {
    const days = expandMeetings([meeting], now).map((e) => new Date(e.start).getDate());
    expect(days).toEqual([13, 14, 15, 16, 19, 20, 21]);
  });
  it('stays at the same local time when clocks change', () => {
    const friday = new Date(2026, 2, 27, 12, 0).getTime();
    const events = expandMeetings([{ ...meeting, days: [5, 0, 1] }], friday);
    expect(events.map((e) => clock(e.start))).toEqual(['09:30', '09:30', '09:30', '09:30']);
    expect(events.map((e) => new Date(e.start).toISOString().slice(5, 16))).toEqual(['03-27T09:30', '03-29T08:30', '03-30T08:30', '04-03T08:30']);
    expect(events[1]!.end - events[1]!.start).toBe(15 * MINUTE);
  });
});
