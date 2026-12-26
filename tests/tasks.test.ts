import { describe, expect, it } from 'vitest';
import { dueLabel, isDueLater, namesProject, projectTabs, sortTasks, stripMarkdown } from '../src/tasks';
import type { Project, Task } from '../src/types';

const now = new Date(2026, 0, 14, 12, 0).getTime();
const task = (id: string, over: Partial<Task> = {}): Task => ({
  id, content: id, priority: 1, due: { date: '2026-01-14', is_recurring: false }, child_order: 0, project_id: 'p', ...over,
});
const due = (date: string) => ({ date, is_recurring: false });

describe('sorting', () => {
  it('goes by priority, then due time, then order in the project', () => {
    const sorted = sortTasks([
      task('low', { priority: 1, due: due('2026-01-10') }),
      task('allday-2', { priority: 4, child_order: 2 }),
      task('allday-1', { priority: 4, child_order: 1 }),
      task('15:00', { priority: 4, due: due('2026-01-14T15:00:00') }),
      task('09:00', { priority: 4, due: due('2026-01-14T09:00:00') }),
      task('undated', { priority: 4, due: null }),
      task('yesterday', { priority: 4, due: due('2026-01-13') }),
    ]);
    expect(sorted.map((t) => t.id)).toEqual(['yesterday', '09:00', '15:00', 'allday-1', 'allday-2', 'undated', 'low']);
  });
  it('does not change its input', () => {
    const items = [task('a'), task('b', { priority: 4 })];
    sortTasks(items);
    expect(items.map((t) => t.id)).toEqual(['a', 'b']);
  });
});

describe('due labels', () => {
  it('says nothing for all-day tasks due today', () => {
    expect(dueLabel(due('2026-01-14'), now)).toBeNull();
    expect(dueLabel(null, now)).toBeNull();
  });
  it('shows the time for timed tasks and flags a time that has passed', () => {
    expect(dueLabel(due('2026-01-14T15:30:00'), now)).toEqual({ text: '15:30', overdue: false });
    expect(dueLabel(due('2026-01-14T09:30:00'), now)).toEqual({ text: '09:30', overdue: true });
  });
  it('converts fixed-zone times to local time', () => {
    const summer = new Date(2026, 6, 1, 8, 0).getTime();
    expect(dueLabel(due('2026-07-01T14:00:00Z'), summer)?.text).toBe('15:00');
  });
  it('counts overdue days by calendar day', () => {
    expect(dueLabel(due('2026-01-13'), now)).toEqual({ text: 'Yesterday', overdue: true });
    expect(dueLabel(due('2026-01-13T23:59:00'), now)).toEqual({ text: 'Yesterday', overdue: true });
    expect(dueLabel(due('2026-01-11'), now)).toEqual({ text: '3 days overdue', overdue: true });
  });
  it('is not thrown by the 23-hour day when clocks change', () => {
    const monday = new Date(2026, 2, 30, 0, 5).getTime();
    expect(dueLabel(due('2026-03-29'), monday)?.text).toBe('Yesterday');
    expect(dueLabel(due('2026-03-28'), monday)?.text).toBe('2 days overdue');
  });
  it('knows when a task is after today', () => {
    expect(isDueLater(due('2026-01-15'), now)).toBe(true);
    expect(isDueLater(due('2026-01-14T23:00:00'), now)).toBe(false);
    expect(isDueLater(null, now)).toBe(false);
  });
});

describe('stripping Markdown', () => {
  it.each([
    ['**Call** the *bank*', 'Call the bank'],
    ['__Call__ the _bank_', 'Call the bank'],
    ['***Very*** important', 'Very important'],
    ['Read [the brief](https://example.com/a_(b)) today', 'Read the brief today'],
    ['[**Bold link**](https://example.com)', 'Bold link'],
    ['Run `npm_run_*all*` now', 'Run npm_run_*all* now'],
    ['~~Old~~ new', 'Old new'],
    ['# Heading', 'Heading'],
    ['* Not completable', 'Not completable'],
    ['rename my_file_name.txt', 'rename my_file_name.txt'],
    ['2 * 3 * 4', '2 * 3 * 4'],
    ['Fix #42 and C# code', 'Fix #42 and C# code'],
    ['https://example.com/_x_/y', 'https://example.com/_x_/y'],
  ])('%s', (input, output) => expect(stripMarkdown(input)).toBe(output));
});

describe('project tabs', () => {
  const projects: Project[] = ['home', 'work', 'garden'].map((id) => ({ id, name: id, inbox: false }));
  const items = [task('1', { project_id: 'work' }), task('2', { project_id: 'work' }), task('3', { project_id: 'home' })];
  it('shows All and projects with something due, with counts', () => {
    expect(projectTabs(projects, items, null)).toEqual([
      { id: null, name: 'All', count: 3 },
      { id: 'home', name: 'home', count: 1 },
      { id: 'work', name: 'work', count: 2 },
    ]);
  });
  it('keeps the chosen project even when it is empty', () => {
    expect(projectTabs(projects, items, 'garden').at(-1)).toEqual({ id: 'garden', name: 'garden', count: 0 });
  });
  it('spots a project named in quick-add text', () => {
    expect(namesProject('Buy milk #Home')).toBe(true);
    expect(namesProject('#Home buy milk')).toBe(true);
    expect(namesProject('Learn C# today')).toBe(false);
    expect(namesProject('Buy # milk')).toBe(false);
  });
});
