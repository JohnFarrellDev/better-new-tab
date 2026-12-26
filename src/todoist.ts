/** Todoist API v1. This is the only place the token is sent, and only to api.todoist.com. */
import { dueAt, isDueLater, stripMarkdown } from './tasks';
import { longDate } from './time';
import type { Project, Task } from './types';

const API = 'https://api.todoist.com/api/v1/';
const TODAY_QUERY = '(today | overdue) & !assigned to: others';

/** Its message is written for the person using the page. */
export class TodoistError extends Error {}

export function messageForStatus(status: number): string {
  if (status === 401 || status === 403) return "Todoist didn't accept your token. Check it in settings.";
  if (status === 429) return 'Todoist is limiting requests for now. Wait a minute, then try again.';
  if (status === 404) return 'Todoist no longer has that task or project.';
  return `Todoist had a problem (error ${status}). Try again in a few minutes.`;
}

async function call<T>(token: string, path: string, body?: object): Promise<T> {
  const post = body !== undefined;
  let response: Response;
  let text: string;
  try {
    response = await fetch(API + path, {
      method: post ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${token}`, ...(post && { 'Content-Type': 'application/json' }) },
      body: post ? JSON.stringify(body) : undefined,
      credentials: 'omit',
      cache: 'no-store',
      signal: AbortSignal.timeout(20_000),
    });
    text = await response.text();
  } catch {
    throw new TodoistError("Couldn't reach Todoist. Check your connection, then try again.");
  }
  if (!response.ok) throw new TodoistError(messageForStatus(response.status));
  return (text ? JSON.parse(text) : undefined) as T;
}

async function getAll<T>(token: string, path: string, params: Record<string, string>): Promise<T[]> {
  const results: T[] = [];
  let cursor: string | null = null;
  do {
    const query = new URLSearchParams({ ...params, limit: '200', ...(cursor && { cursor }) });
    const page: { results: T[]; next_cursor: string | null } = await call(token, `${path}?${query}`);
    results.push(...page.results);
    cursor = page.next_cursor;
  } while (cursor);
  return results;
}

/** Keep only the fields the page uses. */
function toTask(raw: Task): Task {
  const { id, content, priority, due, child_order, project_id } = raw;
  return { id, content, priority, child_order, project_id, due: due && { date: due.date, is_recurring: due.is_recurring } };
}

export async function fetchTasks(token: string): Promise<Task[]> {
  return (await getAll<Task>(token, 'tasks/filter', { query: TODAY_QUERY })).map(toTask);
}

export async function fetchProjects(token: string): Promise<Project[]> {
  const raw = await getAll<{ id: string; name: string; inbox_project?: boolean }>(token, 'projects', {});
  return raw.map(({ id, name, inbox_project }) => ({ id, name, inbox: inbox_project === true }));
}

const taskPath = (id: string, action = '') => `tasks/${encodeURIComponent(id)}${action}`;

export const closeTask = (token: string, id: string) => call<void>(token, taskPath(id, '/close'), {});
export const reopenTask = (token: string, id: string) => call<void>(token, taskPath(id, '/reopen'), {});
export const quickAdd = async (token: string, text: string) => toTask(await call<Task>(token, 'tasks/quick', { text }));
export const setDueToday = async (token: string, id: string) =>
  toTask(await call<Task>(token, taskPath(id), { due_string: 'today' }));
export const moveTask = (token: string, id: string, project_id: string) =>
  call<unknown>(token, taskPath(id, '/move'), { project_id });

export function todoistPage(project: Project | null): string {
  const base = 'https://app.todoist.com/app/';
  if (!project) return `${base}today`;
  return project.inbox ? `${base}inbox` : `${base}project/${encodeURIComponent(project.id)}`;
}

/** What to say after a quick add, including when the task won't show in the current list. */
export function addedMessage(task: Task, viewing: string | null, projects: Project[], now: number): string {
  let message = `Added "${stripMarkdown(task.content)}"`;
  if (viewing !== null && task.project_id !== viewing) {
    message += ` to ${projects.find((p) => p.id === task.project_id)?.name ?? 'another project'}`;
  }
  if (task.due && isDueLater(task.due, now)) message += `, due ${longDate(dueAt(task.due))}`;
  return `${message}.`;
}
