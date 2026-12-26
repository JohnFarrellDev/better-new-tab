import { useState, type FormEvent } from 'react';
import { clickTask, isFinished, isPaused } from '../pomodoro';
import { write } from '../storage';
import { dueLabel, projectTabs, sortTasks, stripMarkdown } from '../tasks';
import { MINUTE } from '../time';
import { todoistPage } from '../todoist';
import type { Store, Task } from '../types';
import { useTodoist } from './useTodoist';

const SHOWN = 5;

export function TaskList({ store, now }: { store: Store; now: number }) {
  const { settings, projects, tasks, pomodoro } = store;
  // A remembered project may since have been deleted or archived.
  const project = projects.find((p) => p.id === store.projectId) ?? null;
  const viewing = project?.id ?? null;
  const { loadError, notice, dismiss, refresh, complete, add } = useTodoist(settings.todoistToken, viewing);
  const [draft, setDraft] = useState('');
  const [adding, setAdding] = useState(false);

  if (!settings.todoistToken) {
    return (
      <section className="tasks" aria-labelledby="tasks-title">
        <h2 id="tasks-title">Today</h2>
        <p className="muted">Add your Todoist token in settings to see today's tasks here.</p>
      </section>
    );
  }

  const items = tasks?.items ?? [];
  const inView = sortTasks(project ? items.filter((t) => t.project_id === project.id) : items);
  const hidden = inView.length - SHOWN;
  const focused = pomodoro.phase === 'focus' && !isFinished(pomodoro, now) ? pomodoro.task?.id : undefined;

  const focusOn = (task: Task) => {
    const target = { id: task.id, name: stripMarkdown(task.content) };
    void write({ pomodoro: clickTask(pomodoro, target, settings.focusMin * MINUTE, Date.now()) });
  };

  const tick = (task: Task, button: HTMLButtonElement) => {
    // The ticked row is about to go, so keep keyboard users in the list.
    const row = button.closest('li');
    const neighbour = row?.nextElementSibling ?? row?.previousElementSibling;
    if (document.activeElement === button) neighbour?.querySelector('button')?.focus();
    void complete(task);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const text = draft.trim();
    if (!text || adding) return;
    setAdding(true);
    if (await add(text)) setDraft('');
    setAdding(false);
  };

  return (
    <section className="tasks" aria-labelledby="tasks-title">
      <h2 id="tasks-title">Today</h2>
      <div className="tabs" role="group" aria-label="Project">
        {projectTabs(projects, items, viewing).map((tab) => (
          <button key={tab.id ?? 'all'} type="button" aria-pressed={tab.id === viewing} onClick={() => void write({ projectId: tab.id })}>
            {tab.name} <span className="count">{tab.count}</span>
          </button>
        ))}
      </div>

      <form className="quick-add" onSubmit={(e) => void submit(e)}>
        <input
          aria-label="Add a task"
          placeholder={project ? `Add a task to ${project.name}` : 'Add a task, such as "Call Sam at 3pm #Work"'}
          value={draft}
          readOnly={adding}
          onChange={(e) => setDraft(e.target.value)}
        />
        <button type="submit" className="button" disabled={adding}>
          {adding ? 'Adding…' : 'Add'}
        </button>
      </form>

      <div role="status">
        {notice && (
          <p className={notice.tone === 'error' ? 'notice warning' : 'notice'}>
            <span>{notice.text}</span>
            {notice.action && (
              <button type="button" className="link" onClick={notice.action.run}>
                {notice.action.label}
              </button>
            )}
            <button type="button" className="link" onClick={dismiss}>
              Dismiss
            </button>
          </p>
        )}
        {loadError && (
          <p className="notice warning">
            <span>{loadError}</span>
            <button type="button" className="link" onClick={refresh}>
              Try again
            </button>
          </p>
        )}
      </div>

      {inView.length > 0 && (
        <ul className="task-list">
          {inView.slice(0, SHOWN).map((task) => {
            const name = stripMarkdown(task.content);
            const due = dueLabel(task.due, now);
            const isFocused = task.id === focused;
            return (
              <li key={task.id} className={isFocused ? 'task task-focused' : 'task'}>
                <button type="button" className="tick-button" aria-label={`Complete ${name}`} onClick={(e) => tick(task, e.currentTarget)}>
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <circle cx="12" cy="12" r="10" />
                    <path d="m7.5 12.5 3 3 6-6.5" />
                  </svg>
                </button>
                <button type="button" className="task-name" onClick={() => focusOn(task)}>
                  <span>{name}</span>
                  {isFocused && <span className="task-state">{isPaused(pomodoro) ? 'Paused' : 'Focusing'}</span>}
                </button>
                {due && <span className={due.overdue ? 'due warning' : 'due'}>{due.text}</span>}
              </li>
            );
          })}
        </ul>
      )}
      {inView.length === 0 && tasks && <p className="muted">{project ? `Nothing due today in ${project.name}.` : 'Nothing due today.'}</p>}
      {!tasks && !loadError && <p className="muted">Loading your tasks…</p>}
      {hidden > 0 && (
        <p>
          <a href={todoistPage(project)}>{hidden} more in Todoist</a>
        </p>
      )}
    </section>
  );
}
