export interface Meeting {
  id: string;
  name: string;
  /** Local wall-clock start, "HH:MM". */
  start: string;
  minutes: number;
  /** Days of the week, 0 = Sunday to 6 = Saturday, as in Date.getDay(). */
  days: number[];
}

export interface Bookmark {
  name: string;
  url: string;
}

export type SearchEngine = 'claude' | 'chatgpt' | 'gemini' | 'google';

export interface Settings {
  /** What the search box starts on. */
  searchEngine: SearchEngine;
  todoistToken: string;
  calendarUrls: string[];
  meetings: Meeting[];
  bookmarks: Bookmark[];
  focusMin: number;
  breakMin: number;
}

export interface FocusTask {
  id: string;
  name: string;
}

/** A running phase stores when it ends; a paused one stores how much was left. */
export type Pomodoro =
  | { phase: 'idle' }
  | { phase: 'focus' | 'break'; task: FocusTask | null; endsAt: number; pausedMs?: undefined }
  | { phase: 'focus' | 'break'; task: FocusTask | null; pausedMs: number; endsAt?: undefined };

export interface Due {
  /** "2026-01-31", "2026-01-31T09:00:00" (floating) or "2026-01-31T09:00:00Z". */
  date: string;
  is_recurring: boolean;
}

export interface Task {
  id: string;
  content: string;
  /** 4 is p1, the most urgent. */
  priority: number;
  due: Due | null;
  child_order: number;
  project_id: string;
}

export interface TaskCache {
  items: Task[];
  fetchedAt: number;
  /** When a tick or quick add last changed the list, so a slower refresh can tell it is out of date. */
  editedAt?: number;
}

export interface Project {
  id: string;
  name: string;
  inbox: boolean;
}

export interface CalendarEvent {
  id: string;
  title: string;
  start: number;
  end: number;
  joinUrl: string | null;
  /** The calendar link this came from, or "meeting" for regular meetings. */
  source: string;
}

export interface CalendarCache {
  events: CalendarEvent[];
  /** When a refresh was last attempted, whether or not every calendar loaded. */
  fetchedAt: number;
  error: string | null;
}

export interface Store {
  settings: Settings;
  pomodoro: Pomodoro;
  tasks: TaskCache | null;
  projects: Project[];
  /** null shows all projects. */
  projectId: string | null;
  calendar: CalendarCache;
}
