/**
 * The new tab page. index.html holds the fixed parts. This runs before anything appears, so it only
 * fills in what changes, then leaves everything else until the page has been drawn.
 */
import './styles.css';
import { agendaAt, assignRows, mergeAgenda, overlaps, ticks } from '../agenda';
import { expandMeetings } from '../meetings';
import { isStale, REFRESH_CALENDARS } from '../messages';
import {
  adjust, clickTask, IDLE, isFinished, isPaused, MAX_BREAK_MIN, MAX_FOCUS_MIN, remaining, startFocus, stepMinutes, togglePause,
} from '../pomodoro';
import { findEngine, promptKey, searchUrl } from '../search';
import { onStoreChange, readAll, readCopy, saveCopy, write } from '../storage';
import { dueLabel, projectTabs, sortTasks, stripMarkdown } from '../tasks';
import { clock, countdown, MINUTE, startsWhen } from '../time';
import { todoistPage } from '../todoist';
import type { CalendarEvent, Pomodoro, Project, SearchEngine, Settings, Store } from '../types';
import { byId, cloneTemplate, drawList, setAttribute, setText, show, showText } from './dom';
import { openSettings } from './settings';
import { takeFocus } from './takeFocus';
import { addTask, completeTask, dismissNotice, onTodoistChange, refreshTasks, todoist } from './todoistActions';

const TIMELINE_SPAN = 90 * MINUTE;
const NUDGE = 5 * MINUTE;
const TASKS_SHOWN = 5;

/** Set before anything uses it: from the copy, or once browser.storage has answered. */
let store: Store;

/* ---------- Search ---------- */

const searchText = byId<HTMLInputElement>('search-text');
const engineChoices = [...document.querySelectorAll<HTMLInputElement>('#engines input')];
/** Only for this search: the next new tab starts from the default again. */
let chosenEngine: SearchEngine | null = null;

const engineNow = () => findEngine(chosenEngine ?? store.settings.searchEngine);

function drawSearch(): void {
  const engine = engineNow();
  const label = `${engine.chat ? 'Ask' : 'Search'} ${engine.name}`;
  setAttribute(searchText, 'aria-label', label);
  setAttribute(searchText, 'placeholder', label);
  setText(byId('search-submit'), engine.chat ? 'Ask' : 'Search');
  for (const choice of engineChoices) choice.checked = choice.value === engine.id;
}

async function search(): Promise<void> {
  const query = searchText.value.trim();
  if (!query) return;
  const engine = engineNow();
  if (engine.chat) {
    try {
      await browser.storage.session.set({ [promptKey(new URL(engine.page).hostname, query)]: Date.now() });
    } catch (error) {
      // The site still opens, with the prompt waiting to be sent by hand.
      console.error(error);
    }
  }
  location.assign(searchUrl(engine, query));
}

/* ---------- Bookmarks and next event ---------- */

function drawBookmarks(): void {
  drawList(
    byId('bookmarks'),
    store.settings.bookmarks.map((bookmark, i) => ({ ...bookmark, key: String(i) })),
    ({ key }) => key,
    () => {
      const item = document.createElement('li');
      item.append(document.createElement('a'));
      return item;
    },
    (item, { name, url }) => {
      const link = item.firstElementChild!;
      setText(link, name);
      setAttribute(link, 'href', url);
    },
  );
}

let events: CalendarEvent[] = [];
let eventsFrom: unknown[] = [];

/** The merged agenda, worked out again only when the calendar, the meetings or the day changes. */
function eventsToday(now: number): CalendarEvent[] {
  const from = [store.calendar.events, store.settings.meetings, new Date(now).setHours(0, 0, 0, 0)];
  if (from.some((value, i) => value !== eventsFrom[i])) {
    eventsFrom = from;
    events = mergeAgenda(store.calendar.events, expandMeetings(store.settings.meetings, now));
  }
  return events;
}

function drawNext(now: number): void {
  const { settings, calendar } = store;
  const { current, next, clash, joinable } = agendaAt(eventsToday(now), now);
  let title = '';
  let when: string;
  let detail: string | null = null;
  if (next) {
    title = next.title;
    when = ` ${startsWhen(next.start, now)}`;
    detail = current ? `Now: ${current.title}, until ${clock(current.end)}` : `${clock(next.start)} to ${clock(next.end)}`;
  } else if (current) {
    title = current.title;
    when = ` until ${clock(current.end)}`;
    detail = 'Nothing else in the next 7 days';
  } else if (settings.calendarUrls.length > 0 && calendar.fetchedAt === 0) {
    when = 'Loading your calendar…';
  } else if (settings.calendarUrls.length + settings.meetings.length > 0) {
    when = 'Nothing in the next 7 days';
  } else {
    when = 'No calendar yet';
    detail = 'Add a calendar link or your regular meetings in settings.';
  }
  setText(byId('next-title'), title);
  setText(byId('next-when'), when);
  showText(byId('next-detail'), detail);
  showText(byId('next-clash'), clash && `Clashes with ${clash.title} at ${clock(clash.start)}`);
  showText(byId('next-error'), calendar.error);
  const join = byId('next-join');
  show(join, joinable.length > 0);
  drawList(
    join,
    joinable,
    ({ id }) => id,
    () => {
      const link = document.createElement('a');
      link.className = 'button join';
      return link;
    },
    (link, event) => {
      setText(link, `Join ${event.title}`);
      setAttribute(link, 'href', event.joinUrl!);
    },
  );
}

/* ---------- Timeline ---------- */

interface Block {
  key: string;
  kind: 'focus' | 'break' | 'meeting';
  label: string;
  start: number;
  end: number;
  row: number;
  dimmed: boolean;
}

function timerBlocks({ pomodoro, settings }: Store, now: number): Block[] {
  const left = remaining(pomodoro, now);
  if (pomodoro.phase === 'idle' || left === 0) return [];
  const dimmed = isPaused(pomodoro);
  const end = now + left;
  const rest: Block = { key: 'break', kind: 'break', label: 'Break', start: end, end: end + settings.breakMin * MINUTE, row: 0, dimmed };
  if (pomodoro.phase === 'break') return [{ ...rest, start: now, end }];
  return [{ key: 'focus', kind: 'focus', label: 'Focus', start: now, end, row: 0, dimmed }, rest];
}

function drawTimeline(now: number): void {
  const until = now + TIMELINE_SPAN;
  const inView = { start: now, end: until };
  const left = (at: number) => `${(Math.max(0, at - now) / TIMELINE_SPAN) * 100}%`;
  const blocks = [
    // The timer has the first row to itself, so a meeting never hides it.
    ...timerBlocks(store, now).filter((block) => overlaps(block, inView)),
    ...assignRows(eventsToday(now).filter((event) => overlaps(event, inView))).map(
      ({ item, row }): Block => ({
        key: `event:${item.id}`, kind: 'meeting', label: item.title, start: item.start, end: item.end, row: row + 1, dimmed: false,
      }),
    ),
  ];
  byId('timeline').style.setProperty('--rows', String(Math.max(2, ...blocks.map((block) => block.row + 1))));

  drawList(
    byId('ticks'),
    ticks(now, until),
    ({ at }) => String(at),
    () => document.createElement('div'),
    (tick, { at, labelled }) => {
      const share = (at - now) / TIMELINE_SPAN;
      tick.className = labelled ? 'tick tick-major' : 'tick';
      tick.style.left = left(at);
      // Too close to an edge, a label would be cut off.
      const label = labelled && share > 0.03 && share < 0.97 ? clock(at) : null;
      if (label === null) tick.replaceChildren();
      else {
        if (!tick.firstChild) tick.append(document.createElement('span'));
        setText(tick.firstChild!, label);
      }
    },
  );

  drawList(
    byId('blocks'),
    blocks,
    ({ key }) => key,
    () => {
      const item = document.createElement('li');
      const times = document.createElement('span');
      times.className = 'visually-hidden';
      item.append('', times);
      return item;
    },
    (item, { kind, label, start, end, row, dimmed }) => {
      const times = `${clock(start)} to ${clock(end)}`;
      item.className = `block block-${kind}${dimmed ? ' block-dimmed' : ''}`;
      setAttribute(item, 'title', `${label}, ${times}`);
      item.style.left = left(start);
      item.style.width = `${((Math.min(end, until) - Math.max(start, now)) / TIMELINE_SPAN) * 100}%`;
      item.style.setProperty('--row', String(row));
      setText(item.firstChild!, label);
      setText(item.lastChild!, `, ${times}${dimmed ? ', paused' : ''}`);
    },
  );
}

/* ---------- Focus timer ---------- */

const saveTimer = (pomodoro: Pomodoro) => void write({ pomodoro });
const saveLength = (change: Partial<Settings>) => void write({ settings: { ...store.settings, ...change } });

function drawTimer(now: number): void {
  const { pomodoro, settings } = store;
  const idle = pomodoro.phase === 'idle';
  const active = byId('timer-active');
  show(byId('timer-idle'), idle);
  show(active, !idle);
  if (pomodoro.phase === 'idle') {
    setText(
      byId('timer-hint'),
      settings.todoistToken ? 'Choose a task below to focus on it' : 'Add your Todoist token in settings to choose a task to focus on',
    );
    setText(byId('focus-length'), `${settings.focusMin} min`);
    setText(byId('break-length'), `${settings.breakMin} min`);
    byId<HTMLButtonElement>('focus-less').disabled = settings.focusMin <= 1;
    byId<HTMLButtonElement>('focus-more').disabled = settings.focusMin >= MAX_FOCUS_MIN;
    byId<HTMLButtonElement>('break-less').disabled = settings.breakMin <= 1;
    byId<HTMLButtonElement>('break-more').disabled = settings.breakMin >= MAX_BREAK_MIN;
    return;
  }
  const paused = isPaused(pomodoro);
  const onBreak = pomodoro.phase === 'break';
  active.className = `pomodoro pomodoro-${pomodoro.phase}${paused ? ' pomodoro-paused' : ''}`;
  setText(byId('timer-digits'), countdown(remaining(pomodoro, now)));
  setText(byId('timer-task'), onBreak ? 'Break' : (pomodoro.task?.name ?? 'Focusing without a task'));
  show(byId('timer-paused'), paused);
  setText(byId('timer-pause'), paused ? 'Resume' : 'Pause');
  setText(byId('timer-stop'), onBreak ? 'Skip break' : 'Stop');
  byId<HTMLButtonElement>('timer-less').disabled = remaining(pomodoro, now) <= NUDGE;
}

function drawTitle(now: number): void {
  const { pomodoro } = store;
  let title = 'New tab';
  if (pomodoro.phase !== 'idle' && !isPaused(pomodoro) && !isFinished(pomodoro, now)) {
    const label = pomodoro.phase === 'break' ? 'Break' : (pomodoro.task?.name ?? 'Focus');
    title = `${countdown(remaining(pomodoro, now))} ${label}`;
  }
  if (document.title !== title) document.title = title;
}

/* ---------- Tasks ---------- */

/** A remembered project may since have been deleted or archived. */
const projectNow = (): Project | null => store.projects.find((p) => p.id === store.projectId) ?? null;

const addText = byId<HTMLInputElement>('add-text');
let adding = false;

function drawTasks(now: number): void {
  const { settings, projects, tasks, pomodoro } = store;
  const connected = settings.todoistToken !== '';
  show(byId('tasks-setup'), !connected);
  show(byId('tasks-body'), connected);
  if (!connected) return;

  const project = projectNow();
  const items = tasks?.items ?? [];
  drawList(
    byId('tabs'),
    projectTabs(projects, items, project?.id ?? null),
    ({ id }) => id ?? '',
    () => {
      const tab = document.createElement('button');
      tab.type = 'button';
      const count = document.createElement('span');
      count.className = 'count';
      tab.append('', count);
      return tab;
    },
    (tab, { id, name, count }) => {
      setAttribute(tab, 'aria-pressed', String(id === (project?.id ?? null)));
      setText(tab.firstChild!, `${name} `);
      setText(tab.lastChild!, String(count));
    },
  );

  setAttribute(addText, 'placeholder', project ? `Add a task to ${project.name}` : 'Add a task, such as "Call Sam at 3pm #Work"');
  addText.readOnly = adding;
  const addSubmit = byId<HTMLButtonElement>('add-submit');
  addSubmit.disabled = adding;
  setText(addSubmit, adding ? 'Adding…' : 'Add');

  const { notice, loadError } = todoist;
  const noticeBox = byId('notice');
  show(noticeBox, notice !== null);
  if (notice) {
    noticeBox.className = notice.tone === 'error' ? 'notice warning' : 'notice';
    setText(byId('notice-text'), notice.text);
    showText(byId('notice-action'), notice.action?.label ?? null);
  }
  show(byId('load-error'), loadError !== null);
  setText(byId('load-error-text'), loadError ?? '');

  const inView = sortTasks(project ? items.filter((t) => t.project_id === project.id) : items);
  const focused = pomodoro.phase === 'focus' && !isFinished(pomodoro, now) ? pomodoro.task?.id : undefined;
  show(byId('tasks'), inView.length > 0);
  drawList(
    byId('tasks'),
    inView.slice(0, TASKS_SHOWN),
    ({ id }) => id,
    () => cloneTemplate<HTMLLIElement>('task-row'),
    (row, task) => {
      const [tick, nameButton, dueText] = row.children as unknown as [HTMLElement, HTMLElement, HTMLElement];
      const [nameText, state] = nameButton.children as unknown as [HTMLElement, HTMLElement];
      const name = stripMarkdown(task.content);
      const due = dueLabel(task.due, now);
      const isFocused = task.id === focused;
      row.className = isFocused ? 'task task-focused' : 'task';
      setAttribute(tick, 'aria-label', `Complete ${name}`);
      setText(nameText, name);
      showText(state, isFocused ? (isPaused(pomodoro) ? 'Paused' : 'Focusing') : null);
      dueText.className = due?.overdue ? 'due warning' : 'due';
      showText(dueText, due && due.text);
    },
  );

  let empty: string | null = null;
  if (!tasks) empty = loadError ? null : 'Loading your tasks…';
  else if (inView.length === 0) empty = project ? `Nothing due today in ${project.name}.` : 'Nothing due today.';
  showText(byId('tasks-empty'), empty);
  const more = inView.length - TASKS_SHOWN;
  show(byId('tasks-more'), more > 0);
  if (more > 0) {
    setText(byId('tasks-more-link'), `${more} more in Todoist`);
    setAttribute(byId('tasks-more-link'), 'href', todoistPage(project));
  }
}

function clickInTasks(target: Element): void {
  const row = target.closest('li');
  const button = target.closest('button');
  const task = store.tasks?.items.find((t) => t.id === row?.dataset.key);
  if (!row || !button || !task) return;
  if (button.classList.contains('tick-button')) {
    // The ticked row is about to go, so keep keyboard users in the list.
    const neighbour = row.nextElementSibling ?? row.previousElementSibling;
    if (document.activeElement === button) neighbour?.querySelector('button')?.focus();
    void completeTask(store.settings.todoistToken, task);
  } else {
    const target = { id: task.id, name: stripMarkdown(task.content) };
    saveTimer(clickTask(store.pomodoro, target, store.settings.focusMin * MINUTE, Date.now()));
  }
}

async function add(): Promise<void> {
  const text = addText.value.trim();
  if (!text || adding) return;
  adding = true;
  draw();
  if (await addTask(store.settings.todoistToken, projectNow()?.id ?? null, text)) addText.value = '';
  adding = false;
  draw();
}

/* ---------- Settings ---------- */

let closePanel: (() => void) | null = null;

function toggleSettings(): void {
  const toggle = byId('settings-toggle');
  if (closePanel) {
    closePanel();
    closePanel = null;
    toggle.focus();
  } else {
    closePanel = openSettings(byId('main'), () => store.settings, toggleSettings);
  }
  const open = closePanel !== null;
  show(byId('today'), !open);
  setAttribute(toggle, 'aria-expanded', String(open));
  setText(toggle, open ? 'Close settings' : 'Settings');
}

/* ---------- Drawing and keeping up to date ---------- */

function draw(): void {
  const now = Date.now();
  drawBookmarks();
  drawSearch();
  drawNext(now);
  drawTimeline(now);
  drawTimer(now);
  drawTasks(now);
  drawTitle(now);
  show(byId('page'), true);
}

let tickTimer: number | undefined;
/** Redraw every second, just after the countdown changes. What it shows is right however late it runs. */
function scheduleTick(): void {
  clearTimeout(tickTimer);
  const { pomodoro } = store;
  const endsAt = (pomodoro.phase !== 'idle' && pomodoro.endsAt) || 0;
  const untilChange = (((endsAt - Date.now()) % 1000) + 1000) % 1000 || 1000;
  tickTimer = window.setTimeout(() => {
    draw();
    scheduleTick();
  }, untilChange + 5);
}

function refreshCalendars(): void {
  if (store.settings.calendarUrls.length === 0 || !isStale(store.calendar.fetchedAt, Date.now())) return;
  browser.runtime.sendMessage(REFRESH_CALENDARS).catch((error: unknown) => console.error(error));
}

/** Run now, whenever the tab becomes visible, and every `ms` while it stays visible. */
function whileVisible(run: () => void, ms: number): void {
  const check = () => {
    if (document.visibilityState === 'visible') run();
  };
  check();
  setInterval(check, ms);
  document.addEventListener('visibilitychange', check);
}

function listen(): void {
  const onClick = (id: string, run: (event: MouseEvent) => void) => byId(id).addEventListener('click', run);
  const onSubmit = (id: string, run: () => Promise<void>) =>
    byId(id).addEventListener('submit', (event) => {
      event.preventDefault();
      void run();
    });

  onSubmit('search', search);
  byId('engines').addEventListener('change', (event) => {
    chosenEngine = (event.target as HTMLInputElement).value as SearchEngine;
    drawSearch();
  });
  // After a mouse click, go back to typing. Arrow keys stay on the choices.
  byId('engines').addEventListener('pointerup', (event) => {
    if ((event.target as Element).closest('label')) setTimeout(() => searchText.focus());
  });

  onClick('timer-start', () => saveTimer(startFocus(null, store.settings.focusMin * MINUTE, Date.now())));
  onClick('timer-pause', () => saveTimer(togglePause(store.pomodoro, Date.now())));
  onClick('timer-stop', () => saveTimer(IDLE));
  onClick('timer-less', () => saveTimer(adjust(store.pomodoro, -NUDGE, Date.now())));
  onClick('timer-more', () => saveTimer(adjust(store.pomodoro, NUDGE, Date.now())));
  const stepFocus = (direction: 1 | -1) => saveLength({ focusMin: stepMinutes(store.settings.focusMin, 5, direction, MAX_FOCUS_MIN) });
  const stepBreak = (direction: 1 | -1) => saveLength({ breakMin: stepMinutes(store.settings.breakMin, 1, direction, MAX_BREAK_MIN) });
  onClick('focus-less', () => stepFocus(-1));
  onClick('focus-more', () => stepFocus(1));
  onClick('break-less', () => stepBreak(-1));
  onClick('break-more', () => stepBreak(1));

  onClick('tabs', (event) => {
    const tab = (event.target as Element).closest('button');
    if (tab) void write({ projectId: tab.dataset.key || null });
  });
  onClick('tasks', (event) => clickInTasks(event.target as Element));
  onSubmit('add', add);
  onClick('notice-action', () => todoist.notice?.action?.run());
  onClick('notice-dismiss', dismissNotice);
  onClick('load-retry', () => refreshTasks(store.settings.todoistToken));
  onTodoistChange(draw);

  onClick('settings-toggle', toggleSettings);
}

/** Read the real data, then follow it. */
async function follow(): Promise<void> {
  let ready = false;
  let early: Partial<Store> = {};
  const apply = (changes: Partial<Store>) => {
    const { settings } = store;
    store = { ...store, ...changes };
    draw();
    scheduleTick();
    if (changes.settings || changes.calendar) refreshCalendars();
    if (store.settings.todoistToken !== settings.todoistToken) refreshTasks(store.settings.todoistToken);
  };
  onStoreChange((changes) => {
    if (ready) apply(changes);
    else early = { ...early, ...changes };
  });
  const all = await readAll();
  // A change that arrived during that read is newer than it.
  store = { ...all, ...early };
  ready = true;
  saveCopy(store);
  draw();
  scheduleTick();
  document.addEventListener('visibilitychange', draw);
  whileVisible(refreshCalendars, MINUTE / 2);
  whileVisible(() => refreshTasks(store.settings.todoistToken), 2 * MINUTE);
}

const swapTab = () => takeFocus(() => searchText.focus()).catch((error: unknown) => console.error(error));

const copy = readCopy();
if (copy) {
  store = copy;
  draw();
  listen();
  const start = () => {
    void swapTab();
    void follow();
  };
  // Focusing forces a layout, and the first use of each browser API is slow, so draw before either.
  // A hidden tab isn't drawn until it is shown, so there is nothing to wait for.
  if (document.hidden) start();
  else requestAnimationFrame(() => setTimeout(start));
} else {
  // Only the first time, or if the copy was too big to keep.
  void follow().then(() => {
    listen();
    return swapTab();
  });
}
