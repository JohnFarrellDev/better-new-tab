/** What the task list does with Todoist, and what to tell the person about it. */
import { readAll, read, write } from '../storage';
import { isDueLater, namesProject, stripMarkdown } from '../tasks';
import * as api from '../todoist';
import type { Task } from '../types';

export interface Notice {
  text: string;
  tone: 'info' | 'error';
  action?: { label: string; run: () => void };
}

/* ---------- Shared by the whole tab ---------- */

let writes: Promise<unknown> = Promise.resolve();
/** Run storage read-then-write steps one at a time, so none overwrites another. */
function inTurn<T>(step: () => Promise<T>): Promise<T> {
  const result = writes.then(step);
  writes = result.catch(() => undefined);
  return result;
}

const editTasks = (change: (items: Task[]) => Task[]) =>
  inTurn(async () => {
    const cache = await read('tasks');
    if (!cache) return;
    const editedAt = Math.max(Date.now(), (cache.editedAt ?? 0) + 1);
    await write({ tasks: { ...cache, items: change(cache.items), editedAt } });
  });

const without = (id: string) => (items: Task[]) => items.filter((t) => t.id !== id);
const including = (task: Task) => (items: Task[]) => [...without(task.id)(items), task];

/** Changes sent to Todoist that it hasn't confirmed. A list fetched meanwhile may be wrong. */
let pending = 0;
let refreshing: Promise<void> | null = null;

async function loadLists(): Promise<void> {
  // If the list keeps changing under us, leave it for the next scheduled refresh.
  for (let attempt = 0; attempt < 3; attempt++) {
    if (pending > 0) return;
    const before = await readAll();
    const token = before.settings.todoistToken;
    if (!token) return;
    const [items, projects] = await Promise.all([api.fetchTasks(token), api.fetchProjects(token)]);
    const saved = await inTurn(async () => {
      const after = await readAll();
      const outOfDate =
        pending > 0 ||
        after.settings.todoistToken !== token ||
        after.tasks?.editedAt !== before.tasks?.editedAt;
      if (outOfDate) return false;
      await write({ tasks: { items, fetchedAt: Date.now(), editedAt: after.tasks?.editedAt }, projects });
      return true;
    });
    if (saved) return;
  }
}

const refreshLists = () =>
  (refreshing ??= loadLists().finally(() => {
    refreshing = null;
  }));

async function whilePending<T>(work: () => Promise<T>): Promise<T> {
  pending++;
  try {
    return await work();
  } finally {
    pending--;
  }
}

const messageOf = (error: unknown) =>
  error instanceof api.TodoistError ? error.message : 'Something went wrong. Reload this page, then try again.';

/* ---------- What the page shows and does ---------- */

export const todoist: { loadError: string | null; notice: Notice | null } = { loadError: null, notice: null };

let changed: () => void = () => {};
export function onTodoistChange(listener: () => void): void {
  changed = listener;
}

function setLoadError(loadError: string | null): void {
  todoist.loadError = loadError;
  changed();
}

function setNotice(notice: Notice | null): void {
  todoist.notice = notice;
  changed();
}

export const dismissNotice = () => setNotice(null);

export function refreshTasks(token: string): void {
  if (!token) return;
  refreshLists().then(
    () => setLoadError(null),
    (error: unknown) => setLoadError(messageOf(error)),
  );
}

export async function completeTask(token: string, task: Task): Promise<void> {
  const name = stripMarkdown(task.content);
  setNotice(null);
  try {
    await whilePending(async () => {
      await editTasks(without(task.id));
      try {
        await api.closeTask(token, task.id);
        // Another tab may have refreshed before Todoist knew, and put it back.
        await editTasks(without(task.id));
      } catch (error) {
        await editTasks(including(task));
        throw error;
      }
    });
    setNotice(
      task.due?.is_recurring
        ? { tone: 'info', text: `Completed "${name}". It repeats, so it will be back on its next date.` }
        : { tone: 'info', text: `Completed "${name}".`, action: { label: 'Undo', run: () => void reopen(token, task) } },
    );
  } catch (error) {
    setNotice({
      tone: 'error',
      text: `Couldn't complete "${name}". ${messageOf(error)}`,
      action: { label: 'Try again', run: () => void completeTask(token, task) },
    });
  }
}

async function reopen(token: string, task: Task): Promise<void> {
  const name = stripMarkdown(task.content);
  setNotice(null);
  try {
    await whilePending(async () => {
      await api.reopenTask(token, task.id);
      await editTasks(including(task));
    });
    setNotice({ tone: 'info', text: `"${name}" is back on your list.` });
  } catch (error) {
    setNotice({
      tone: 'error',
      text: `Couldn't reopen "${name}". ${messageOf(error)}`,
      action: { label: 'Try again', run: () => void reopen(token, task) },
    });
  }
}

/** Returns whether the task was created, so the box can keep its text if not. */
export async function addTask(token: string, viewing: string | null, text: string): Promise<boolean> {
  setNotice(null);
  try {
    await whilePending(async () => {
      let task = await api.quickAdd(token, text);
      // From here the task exists. Report later failures as such, so nobody adds it twice.
      const problems: string[] = [];
      if (!task.due) {
        try {
          task = await api.setDueToday(token, task.id);
        } catch (error) {
          problems.push(`Couldn't set its date to today. ${messageOf(error)}`);
        }
      }
      if (viewing !== null && task.project_id !== viewing && !namesProject(text)) {
        try {
          await api.moveTask(token, task.id, viewing);
          task = { ...task, project_id: viewing };
        } catch (error) {
          problems.push(`Couldn't move it to this project. ${messageOf(error)}`);
        }
      }
      if (task.due && !isDueLater(task.due, Date.now())) await editTasks(including(task));
      const added = api.addedMessage(task, viewing, await read('projects'), Date.now());
      setNotice({ tone: problems.length ? 'error' : 'info', text: [added, ...problems].join(' ') });
    });
    return true;
  } catch (error) {
    setNotice({ tone: 'error', text: `Couldn't add the task. ${messageOf(error)}` });
    return false;
  }
}
