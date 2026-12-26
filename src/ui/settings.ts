/** The settings form. Its fields hold what is typed, and nothing is saved until Save. */
import { checkCalendarLink, defaultBookmarkName, normaliseBookmarkUrl, originPattern } from '../links';
import { MAX_BREAK_MIN, MAX_FOCUS_MIN } from '../pomodoro';
import { findEngine } from '../search';
import { DEFAULTS, write } from '../storage';
import type { Bookmark, Meeting, SearchEngine, Settings, Store } from '../types';
import { cloneTemplate } from './dom';

type FormField = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

const field = <T extends FormField = HTMLInputElement>(root: Element, name: string) => root.querySelector<T>(`[name="${name}"]`)!;
const button = (root: Element, name: string) => root.querySelector<HTMLButtonElement>(`button[name="${name}"]`)!;

function wholeNumber(text: string, min: number, max: number): number | null {
  const n = Number(text);
  return text.trim() !== '' && Number.isInteger(n) && n >= min && n <= max ? n : null;
}

/** Show the form inside `parent`. Returns a function that takes it away. */
export function openSettings(parent: HTMLElement, current: () => Settings, onClose: () => void): () => void {
  const panel = cloneTemplate<HTMLDivElement>('settings-panel');
  const alert = panel.querySelector('[role="alert"]')!;
  const links = field<HTMLTextAreaElement>(panel, 'links');
  const focusMin = field(panel, 'focusMin');
  const breakMin = field(panel, 'breakMin');
  const rows = (kind: 'meeting' | 'bookmark') => [...panel.querySelectorAll<HTMLElement>(`.${kind}-row`)];

  /* ---------- Rows ---------- */

  /** Names each row after what is typed in it, for screen readers. */
  function labelRows(): void {
    const label = (row: HTMLElement, text: string) => {
      row.querySelector('legend')!.textContent = text;
      button(row, 'remove').setAttribute('aria-label', `Remove ${text}`);
    };
    rows('meeting').forEach((row, i) => label(row, field(row, 'name').value.trim() || `meeting ${i + 1}`));
    rows('bookmark').forEach((row, i, all) => {
      const text = field(row, 'name').value.trim() || field(row, 'url').value.trim() || `bookmark ${i + 1}`;
      label(row, text);
      button(row, 'up').setAttribute('aria-label', `Move ${text} up`);
      button(row, 'down').setAttribute('aria-label', `Move ${text} down`);
      button(row, 'up').disabled = i === 0;
      button(row, 'down').disabled = i === all.length - 1;
    });
  }

  function addRow(kind: 'meeting' | 'bookmark', values: Record<string, string>): HTMLElement {
    const row = cloneTemplate<HTMLElement>(`${kind}-row`);
    for (const [name, value] of Object.entries(values)) field(row, name).value = value;
    button(row, 'remove').addEventListener('click', () => {
      row.remove();
      labelRows();
    });
    button(panel, kind === 'meeting' ? 'addMeeting' : 'addBookmark').before(row);
    return row;
  }

  function addMeeting({ id, name, start, minutes, days }: Meeting): void {
    const row = addRow('meeting', { name, start, minutes: String(minutes) });
    row.dataset.id = id;
    for (const box of row.querySelectorAll<HTMLInputElement>('[name="day"]')) box.checked = days.includes(Number(box.value));
  }

  function addBookmark({ name, url }: Bookmark): void {
    const row = addRow('bookmark', { name, url });
    // Move the neighbour, not this row, so the button just pressed keeps focus.
    button(row, 'up').addEventListener('click', () => {
      row.after(rows('bookmark')[rows('bookmark').indexOf(row) - 1]!);
      labelRows();
    });
    button(row, 'down').addEventListener('click', () => {
      row.before(rows('bookmark')[rows('bookmark').indexOf(row) + 1]!);
      labelRows();
    });
  }

  /* ---------- Problems ---------- */

  let problems = 0;

  function clearProblems(): void {
    problems = 0;
    alert.replaceChildren();
    for (const text of panel.querySelectorAll('.problem')) text.remove();
    for (const input of panel.querySelectorAll('[aria-invalid]')) {
      input.removeAttribute('aria-invalid');
      input.removeAttribute('aria-describedby');
    }
  }

  function warning(text: string): HTMLParagraphElement {
    const element = document.createElement('p');
    element.className = 'warning';
    element.textContent = text;
    return element;
  }

  /** Mark a field as invalid and tie its message to it. */
  function problem(input: Element, text: string, place: (message: Element) => void): void {
    const message = warning(text);
    message.classList.add('problem');
    message.id = `problem-${++problems}`;
    input.setAttribute('aria-invalid', 'true');
    input.setAttribute('aria-describedby', message.id);
    place(message);
  }

  function showProblems(): void {
    alert.replaceChildren(warning('Not saved. Fix the problem marked above.'));
    panel.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }

  const linksProblem = (text: string) => problem(links, text, (message) => links.closest('.field')!.after(message));

  /* ---------- Saving ---------- */

  /** Check everything and build the new settings, or mark what needs fixing and return null. */
  function validate(): Settings | null {
    const calendarUrls: string[] = [];
    let badLink: string | null = null;
    for (const line of links.value.split('\n').filter((l) => l.trim())) {
      const result = checkCalendarLink(line);
      if ('problem' in result) badLink ??= result.problem;
      else if (!calendarUrls.includes(result.url)) calendarUrls.push(result.url);
    }
    if (badLink !== null) linksProblem(badLink);

    const meetings = rows('meeting').flatMap((row): Meeting[] => {
      const name = field(row, 'name');
      const start = field(row, 'start');
      const minutes = field(row, 'minutes');
      const length = wholeNumber(minutes.value, 1, 1440);
      const days = [...row.querySelectorAll<HTMLInputElement>('[name="day"]:checked')].map((box) => Number(box.value));
      const bad = (input: Element, text: string) => problem(input, text, (message) => row.append(message));
      if (!name.value.trim()) bad(name, 'Give this meeting a name, or remove it.');
      else if (!/^\d{2}:\d{2}/.test(start.value)) bad(start, 'Enter a start time.');
      else if (length === null) bad(minutes, 'Enter a length from 1 to 1440 minutes.');
      else if (days.length === 0) bad(field(row, 'day'), 'Choose at least one day.');
      else return [{ id: row.dataset.id!, name: name.value.trim(), start: start.value.slice(0, 5), minutes: length, days }];
      return [];
    });

    const bookmarks = rows('bookmark').flatMap((row): Bookmark[] => {
      const name = field(row, 'name').value.trim();
      const address = field(row, 'url');
      if (!name && !address.value.trim()) return [];
      const url = normaliseBookmarkUrl(address.value);
      if (url) return [{ name: name || defaultBookmarkName(url), url }];
      problem(address, 'Enter a web address, such as github.com or https://example.com/page.', (message) => row.append(message));
      return [];
    });

    const focus = wholeNumber(focusMin.value, 1, MAX_FOCUS_MIN);
    const rest = wholeNumber(breakMin.value, 1, MAX_BREAK_MIN);
    const lengths = focusMin.closest('section')!;
    if (focus === null) problem(focusMin, `Enter a whole number from 1 to ${MAX_FOCUS_MIN}.`, (message) => lengths.append(message));
    if (rest === null) problem(breakMin, `Enter a whole number from 1 to ${MAX_BREAK_MIN}.`, (message) => lengths.append(message));

    if (problems > 0 || focus === null || rest === null) return null;
    return {
      searchEngine: field<HTMLSelectElement>(panel, 'searchEngine').value as SearchEngine,
      todoistToken: field(panel, 'token').value.trim(),
      calendarUrls,
      meetings,
      bookmarks,
      focusMin: focus,
      breakMin: rest,
    };
  }

  async function save(): Promise<void> {
    clearProblems();
    const next = validate();
    if (!next) {
      showProblems();
      return;
    }
    const origins = [...new Set(next.calendarUrls.map(originPattern))];
    try {
      // Firefox only allows this request straight from a click, so nothing may be awaited before it.
      // It resolves at once, without asking, for hosts that are already allowed.
      if (origins.length > 0 && !(await browser.permissions.request({ origins }))) {
        linksProblem('Nothing was saved, because Firefox needs your permission to read these calendars. Choose Save again, then Allow.');
        showProblems();
        return;
      }
      const settings = current();
      const values: Partial<Store> = { settings: next };
      if (next.todoistToken !== settings.todoistToken) {
        Object.assign(values, { tasks: DEFAULTS.tasks, projects: DEFAULTS.projects, projectId: DEFAULTS.projectId });
      }
      if (next.calendarUrls.join('\n') !== settings.calendarUrls.join('\n')) values.calendar = DEFAULTS.calendar;
      await write(values);
      // It may have been closed while saving.
      if (panel.isConnected) onClose();
    } catch (error) {
      console.error(error);
      alert.replaceChildren(warning("Couldn't save your settings. Reload this page, then try again."));
    }
  }

  /* ---------- Opening ---------- */

  const settings = current();
  field<HTMLSelectElement>(panel, 'searchEngine').value = findEngine(settings.searchEngine).id;
  field(panel, 'token').value = settings.todoistToken;
  links.value = settings.calendarUrls.join('\n');
  settings.meetings.forEach(addMeeting);
  settings.bookmarks.forEach(addBookmark);
  focusMin.value = String(settings.focusMin);
  focusMin.max = String(MAX_FOCUS_MIN);
  breakMin.value = String(settings.breakMin);
  breakMin.max = String(MAX_BREAK_MIN);
  labelRows();

  panel.addEventListener('input', labelRows);
  button(panel, 'addMeeting').addEventListener('click', () => {
    addMeeting({ id: crypto.randomUUID(), name: '', start: '09:30', minutes: 30, days: [1, 2, 3, 4, 5] });
    labelRows();
  });
  button(panel, 'addBookmark').addEventListener('click', () => {
    addBookmark({ name: '', url: '' });
    labelRows();
  });
  button(panel, 'save').addEventListener('click', () => void save());
  button(panel, 'cancel').addEventListener('click', onClose);
  parent.append(panel);
  return () => panel.remove();
}
