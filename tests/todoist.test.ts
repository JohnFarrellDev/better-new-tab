import { afterEach, describe, expect, it, vi } from 'vitest';
import { addedMessage, fetchTasks, messageForStatus, setDueToday, todoistPage } from '../src/todoist';
import { withDefaults } from '../src/storage';
import type { Task } from '../src/types';

const task: Task = { id: '1', content: '**Buy** milk', priority: 1, due: { date: '2026-01-14', is_recurring: false }, child_order: 0, project_id: 'home' };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
afterEach(() => vi.unstubAllGlobals());

describe('Todoist API', () => {
  it('follows every page and sends the token only to Todoist', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(reply({ results: [task], next_cursor: 'abc' }))
      .mockResolvedValueOnce(reply({ results: [{ ...task, id: '2', extra: 'x' }], next_cursor: null }));
    vi.stubGlobal('fetch', fetch);
    expect((await fetchTasks('secret')).map((t) => t.id)).toEqual(['1', '2']);
    const urls = fetch.mock.calls.map(([url]) => new URL(url as string));
    expect(urls.every((u) => u.origin === 'https://api.todoist.com')).toBe(true);
    expect(urls[0]!.searchParams.get('query')).toBe('(today | overdue) & !assigned to: others');
    expect(urls[0]!.searchParams.get('limit')).toBe('200');
    expect(urls[1]!.searchParams.get('cursor')).toBe('abc');
  });
  it('explains failures', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('NetworkError')));
    await expect(fetchTasks('t')).rejects.toThrow("Couldn't reach Todoist");
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply({}, 401)));
    await expect(setDueToday('t', '1')).rejects.toThrow('token');
    expect(messageForStatus(403)).toContain('token');
    expect(messageForStatus(429)).toContain('Wait a minute');
  });
  it('says where and when a task landed if it will not be in view', () => {
    const now = new Date(2026, 0, 14, 12).getTime();
    const projects = [{ id: 'home', name: 'Home', inbox: false }];
    expect(addedMessage(task, null, projects, now)).toBe('Added "Buy milk".');
    expect(addedMessage(task, 'home', projects, now)).toBe('Added "Buy milk".');
    expect(addedMessage(task, 'work', projects, now)).toBe('Added "Buy milk" to Home.');
    const later = { ...task, due: { date: '2026-01-19', is_recurring: false } };
    expect(addedMessage(later, 'work', projects, now)).toBe('Added "Buy milk" to Home, due Monday 19 January.');
  });
  it('links to the right Todoist page', () => {
    expect(todoistPage(null)).toBe('https://app.todoist.com/app/today');
    expect(todoistPage({ id: '7', name: 'x', inbox: false })).toBe('https://app.todoist.com/app/project/7');
  });
});

it('fills in settings missing from an older version', () => {
  expect(withDefaults('settings', { todoistToken: 't', focusMin: 50 })).toEqual({
    searchEngine: 'google', todoistToken: 't', calendarUrls: [], meetings: [], bookmarks: [], focusMin: 50, breakMin: 5,
  });
  expect(withDefaults('settings', undefined).focusMin).toBe(25);
});
