import { calendarDays, clock, longDate } from './time';
import type { Due, Project, Task } from './types';

const isTimed = (due: Due) => due.date.length > 10;

/** The moment a task is due. All-day tasks count as due at the end of their day. */
export function dueAt(due: Due): number {
  if (isTimed(due)) return new Date(due.date).getTime();
  const [y = 0, m = 1, d = 1] = due.date.split('-').map(Number);
  return new Date(y, m - 1, d, 23, 59, 59, 999).getTime();
}

export function sortTasks(tasks: Task[]): Task[] {
  return tasks
    .map((task) => ({ task, at: task.due ? dueAt(task.due) : Number.MAX_SAFE_INTEGER }))
    .sort((a, b) => b.task.priority - a.task.priority || a.at - b.at || a.task.child_order - b.task.child_order)
    .map(({ task }) => task);
}

export function dueLabel(due: Due | null, now: number): { text: string; overdue: boolean } | null {
  if (!due) return null;
  const at = dueAt(due);
  const daysLate = calendarDays(at, now);
  if (daysLate === 1) return { text: 'Yesterday', overdue: true };
  if (daysLate > 1) return { text: `${daysLate} days overdue`, overdue: true };
  if (daysLate < 0) return { text: longDate(at), overdue: false };
  return isTimed(due) ? { text: clock(at), overdue: at < now } : null;
}

export function isDueLater(due: Due | null, now: number): boolean {
  return due !== null && calendarDays(now, dueAt(due)) > 0;
}

/** Todoist task names can hold Markdown; show them as plain text. */
export function stripMarkdown(text: string): string {
  // Most names have none, and new tabs wait for this.
  if (!/[`*_~[#>-]/.test(text)) return text.trim();
  const code: string[] = [];
  return (
    text
      // Set code aside so nothing inside it is treated as formatting.
      .replace(/`([^`]+)`/g, (_, inner: string) => `\u0000${code.push(inner) - 1}\u0000`)
      .replace(/!?\[([^\]]*)\]\(((?:[^()\s]|\([^()\s]*\))+)(?:\s+"[^"]*")?\)/g, (_, label: string, url: string) => label || url)
      .replace(/^\s*(?:#{1,6}|>|\*|-)\s+/, '')
      .replace(/\*\*(?=\S)(.+?)(?<=\S)\*\*/g, '$1')
      .replace(/(?<![\w/])__(?=\S)(.+?)(?<=\S)__(?!\w)/g, '$1')
      .replace(/\*(?=[^\s*])([^*]*?)(?<=\S)\*/g, '$1')
      .replace(/(?<![\w/])_(?=[^\s_])([^_]*?)(?<=\S)_(?!\w)/g, '$1')
      .replace(/~~(?=\S)(.+?)(?<=\S)~~/g, '$1')
      .replace(/\u0000(\d+)\u0000/g, (_, i: string) => code[Number(i)] ?? '')
      .trim()
  );
}

export interface ProjectTab {
  /** null is the "All" tab. */
  id: string | null;
  name: string;
  count: number;
}

/** "All", then projects with something due, plus the chosen project even when it is empty. */
export function projectTabs(projects: Project[], tasks: Task[], chosen: string | null): ProjectTab[] {
  const counts = new Map<string, number>();
  for (const t of tasks) counts.set(t.project_id, (counts.get(t.project_id) ?? 0) + 1);
  return [
    { id: null, name: 'All', count: tasks.length },
    ...projects
      .map((p) => ({ id: p.id, name: p.name, count: counts.get(p.id) ?? 0 }))
      .filter((tab) => tab.count > 0 || tab.id === chosen),
  ];
}

/** Whether quick-add text names a project itself, as in "Buy milk #Home". */
export function namesProject(text: string): boolean {
  return /(^|\s)#[^\s#]/.test(text);
}
