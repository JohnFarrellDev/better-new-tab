import { useEffect, useRef, useState, type ReactNode } from 'react';
import { checkCalendarLink, defaultBookmarkName, normaliseBookmarkUrl, originPattern } from '../links';
import { ENGINES, findEngine } from '../search';
import { DEFAULTS, write } from '../storage';
import type { SearchEngine, Settings, Store } from '../types';
import { MAX_BREAK_MIN, MAX_FOCUS_MIN } from './PomodoroPanel';

const WEEK = [
  [1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun'],
] as const;

/** Form rows hold text as typed, plus a key so React keeps focus when rows move. */
interface BookmarkRow { key: string; name: string; url: string }
interface MeetingRow { key: string; name: string; start: string; minutes: string; days: number[] }
type Errors = Record<string, string>;

function wholeNumber(text: string, min: number, max: number): number | null {
  const n = Number(text);
  return text.trim() !== '' && Number.isInteger(n) && n >= min && n <= max ? n : null;
}

export function SettingsPanel({ settings, onClose }: { settings: Settings; onClose: () => void }) {
  const [searchEngine, setSearchEngine] = useState(findEngine(settings.searchEngine).id);
  const [token, setToken] = useState(settings.todoistToken);
  const [links, setLinks] = useState(settings.calendarUrls.join('\n'));
  const [bookmarks, setBookmarks] = useState<BookmarkRow[]>(() => settings.bookmarks.map((b) => ({ ...b, key: crypto.randomUUID() })));
  const [meetings, setMeetings] = useState<MeetingRow[]>(() =>
    settings.meetings.map(({ id, minutes, ...m }) => ({ ...m, key: id, minutes: String(minutes) })),
  );
  const [focusMin, setFocusMin] = useState(String(settings.focusMin));
  const [breakMin, setBreakMin] = useState(String(settings.breakMin));
  const [errors, setErrors] = useState<Errors>({});
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    panel.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [errors]);

  /** Check everything and build the new settings, or return what needs fixing. */
  function validate(): { next: Settings } | { errors: Errors } {
    const found: Errors = {};

    const calendarUrls: string[] = [];
    for (const line of links.split('\n').filter((l) => l.trim())) {
      const result = checkCalendarLink(line);
      if ('problem' in result) found.links ??= result.problem;
      else if (!calendarUrls.includes(result.url)) calendarUrls.push(result.url);
    }

    const nextBookmarks = bookmarks.flatMap((row) => {
      if (!row.name.trim() && !row.url.trim()) return [];
      const url = normaliseBookmarkUrl(row.url);
      if (!url) {
        found[row.key] = 'Enter a web address, such as github.com or https://example.com/page.';
        return [];
      }
      return [{ name: row.name.trim() || defaultBookmarkName(url), url }];
    });

    const nextMeetings = meetings.flatMap((row) => {
      const minutes = wholeNumber(row.minutes, 1, 1440);
      if (!row.name.trim()) found[`${row.key}-name`] = 'Give this meeting a name, or remove it.';
      else if (!/^\d{2}:\d{2}/.test(row.start)) found[`${row.key}-start`] = 'Enter a start time.';
      else if (minutes === null) found[`${row.key}-minutes`] = 'Enter a length from 1 to 1440 minutes.';
      else if (row.days.length === 0) found[`${row.key}-days`] = 'Choose at least one day.';
      else return [{ id: row.key, name: row.name.trim(), start: row.start.slice(0, 5), minutes, days: row.days }];
      return [];
    });

    const focus = wholeNumber(focusMin, 1, MAX_FOCUS_MIN);
    const rest = wholeNumber(breakMin, 1, MAX_BREAK_MIN);
    if (focus === null) found.focus = `Enter a whole number from 1 to ${MAX_FOCUS_MIN}.`;
    if (rest === null) found.break = `Enter a whole number from 1 to ${MAX_BREAK_MIN}.`;

    if (Object.keys(found).length > 0 || focus === null || rest === null) return { errors: found };
    return {
      next: { searchEngine, todoistToken: token.trim(), calendarUrls, bookmarks: nextBookmarks, meetings: nextMeetings, focusMin: focus, breakMin: rest },
    };
  }

  async function save(): Promise<void> {
    const result = validate();
    if ('errors' in result) {
      setErrors(result.errors);
      return;
    }
    const { next } = result;
    const origins = [...new Set(next.calendarUrls.map(originPattern))];
    try {
      // Firefox only allows this request straight from a click, so nothing may be awaited before it.
      // It resolves at once, without asking, for hosts that are already allowed.
      if (origins.length > 0 && !(await browser.permissions.request({ origins }))) {
        setErrors({ links: 'Nothing was saved, because Firefox needs your permission to read these calendars. Choose Save again, then Allow.' });
        return;
      }
      const values: Partial<Store> = { settings: next };
      if (next.todoistToken !== settings.todoistToken) {
        Object.assign(values, { tasks: DEFAULTS.tasks, projects: DEFAULTS.projects, projectId: DEFAULTS.projectId });
      }
      if (next.calendarUrls.join('\n') !== settings.calendarUrls.join('\n')) values.calendar = DEFAULTS.calendar;
      await write(values);
      onClose();
    } catch (error) {
      console.error(error);
      setErrors({ form: "Couldn't save your settings. Reload this page, then try again." });
    }
  }

  const editBookmark = (key: string, change: Partial<BookmarkRow>) =>
    setBookmarks((rows) => rows.map((r) => (r.key === key ? { ...r, ...change } : r)));
  const moveBookmark = (from: number, to: number) =>
    setBookmarks((rows) => {
      const next = [...rows];
      next.splice(to, 0, ...next.splice(from, 1));
      return next;
    });
  const editMeeting = (key: string, change: Partial<MeetingRow>) =>
    setMeetings((rows) => rows.map((r) => (r.key === key ? { ...r, ...change } : r)));

  /** Marks a field as invalid and ties its message to it. */
  const invalid = (id: string) => (errors[id] ? { 'aria-invalid': true, 'aria-describedby': `${id}-error` } : {});

  return (
    <div className="settings" ref={panel}>
      <h1>Settings</h1>
      <p className="muted">
        Everything here, including your token and calendar links, is stored unencrypted in this Firefox profile. Anyone who can open your
        profile folder can read it.
      </p>

      <section>
        <h2>Search</h2>
        <Field label="Search with" hint="You can still pick another one for a single search.">
          <select value={searchEngine} onChange={(e) => setSearchEngine(e.target.value as SearchEngine)}>
            {ENGINES.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </Field>
      </section>

      <section>
        <h2>Todoist</h2>
        <Field label="API token" hint="In Todoist, open Settings, Integrations, Developer, then copy the API token.">
          <input type="password" autoComplete="off" spellCheck={false} value={token} onChange={(e) => setToken(e.target.value)} />
        </Field>
      </section>

      <section>
        <h2>Calendars</h2>
        <Field label="Calendar links, one per line">
          <textarea
            rows={3}
            spellCheck={false}
            autoComplete="off"
            value={links}
            onChange={(e) => setLinks(e.target.value)}
            {...invalid('links')}
          />
        </Field>
        <ErrorText id="links" errors={errors} />
        <ul className="hints">
          <li>
            <strong>Google Calendar:</strong> Settings, choose your calendar, Integrate calendar, then copy "Secret address in iCal format".
          </li>
          <li>
            <strong>Outlook:</strong> Settings, Calendar, Shared calendars, Publish a calendar, then copy the ICS link, not the HTML one.
          </li>
        </ul>
        <p className="muted">Anyone with one of these links can read that calendar. Firefox will ask you to allow each new site.</p>
      </section>

      <section>
        <h2>Regular meetings</h2>
        <p className="muted">For calendars you can't link. These repeat every week at the same local time.</p>
        {meetings.map((row, i) => {
          const label = row.name.trim() || `meeting ${i + 1}`;
          return (
            <fieldset key={row.key} className="row">
              <legend className="visually-hidden">{label}</legend>
              <div className="row-fields">
                <Field label="Name" grow>
                  <input value={row.name} onChange={(e) => editMeeting(row.key, { name: e.target.value })} {...invalid(`${row.key}-name`)} />
                </Field>
                <Field label="Starts">
                  <input type="time" value={row.start} onChange={(e) => editMeeting(row.key, { start: e.target.value })} {...invalid(`${row.key}-start`)} />
                </Field>
                <Field label="Minutes">
                  <input
                    type="number"
                    min={1}
                    max={1440}
                    value={row.minutes}
                    onChange={(e) => editMeeting(row.key, { minutes: e.target.value })}
                    {...invalid(`${row.key}-minutes`)}
                  />
                </Field>
              </div>
              <div className="row-fields">
                <div className="days">
                  {WEEK.map(([day, name], d) => (
                    <label key={day}>
                      <input
                        type="checkbox"
                        checked={row.days.includes(day)}
                        onChange={(e) =>
                          editMeeting(row.key, { days: e.target.checked ? [...row.days, day] : row.days.filter((x) => x !== day) })
                        }
                        {...(d === 0 && invalid(`${row.key}-days`))}
                      />
                      <span>{name}</span>
                    </label>
                  ))}
                </div>
                <button type="button" className="link" aria-label={`Remove ${label}`} onClick={() => setMeetings((rows) => rows.filter((r) => r.key !== row.key))}>
                  Remove
                </button>
              </div>
              {['name', 'start', 'minutes', 'days'].map((field) => (
                <ErrorText key={field} id={`${row.key}-${field}`} errors={errors} />
              ))}
            </fieldset>
          );
        })}
        <button
          type="button"
          className="button"
          onClick={() => setMeetings((rows) => [...rows, { key: crypto.randomUUID(), name: '', start: '09:30', minutes: '30', days: [1, 2, 3, 4, 5] }])}
        >
          Add a meeting
        </button>
      </section>

      <section>
        <h2>Bookmarks</h2>
        {bookmarks.map((row, i) => {
          const label = row.name.trim() || row.url.trim() || `bookmark ${i + 1}`;
          return (
            <fieldset key={row.key} className="row">
              <legend className="visually-hidden">{label}</legend>
              <div className="row-fields">
                <Field label="Name (optional)">
                  <input value={row.name} onChange={(e) => editBookmark(row.key, { name: e.target.value })} />
                </Field>
                <Field label="Address" grow>
                  <input
                    inputMode="url"
                    spellCheck={false}
                    placeholder="github.com"
                    value={row.url}
                    onChange={(e) => editBookmark(row.key, { url: e.target.value })}
                    {...invalid(row.key)}
                  />
                </Field>
                <div className="row-buttons">
                  <button type="button" className="button" aria-label={`Move ${label} up`} disabled={i === 0} onClick={() => moveBookmark(i, i - 1)}>
                    ↑
                  </button>
                  <button
                    type="button"
                    className="button"
                    aria-label={`Move ${label} down`}
                    disabled={i === bookmarks.length - 1}
                    onClick={() => moveBookmark(i, i + 1)}
                  >
                    ↓
                  </button>
                  <button type="button" className="link" aria-label={`Remove ${label}`} onClick={() => setBookmarks((rows) => rows.filter((r) => r.key !== row.key))}>
                    Remove
                  </button>
                </div>
              </div>
              <ErrorText id={row.key} errors={errors} />
            </fieldset>
          );
        })}
        <button type="button" className="button" onClick={() => setBookmarks((rows) => [...rows, { key: crypto.randomUUID(), name: '', url: '' }])}>
          Add a bookmark
        </button>
      </section>

      <section>
        <h2>Focus timer</h2>
        <div className="row-fields">
          <Field label="Focus minutes">
            <input type="number" min={1} max={MAX_FOCUS_MIN} value={focusMin} onChange={(e) => setFocusMin(e.target.value)} {...invalid('focus')} />
          </Field>
          <Field label="Break minutes">
            <input type="number" min={1} max={MAX_BREAK_MIN} value={breakMin} onChange={(e) => setBreakMin(e.target.value)} {...invalid('break')} />
          </Field>
        </div>
        <ErrorText id="focus" errors={errors} />
        <ErrorText id="break" errors={errors} />
      </section>

      <div className="save-bar">
        <button type="button" className="button button-main" onClick={() => void save()}>
          Save
        </button>
        <button type="button" className="button" onClick={onClose}>
          Cancel
        </button>
        <div role="alert">
          {errors.form && <p className="warning">{errors.form}</p>}
          {!errors.form && Object.keys(errors).length > 0 && <p className="warning">Not saved. Fix the problem marked above.</p>}
        </div>
      </div>
    </div>
  );
}

function Field({ label, hint, grow, children }: { label: string; hint?: string; grow?: boolean; children: ReactNode }) {
  return (
    <label className={grow ? 'field field-grow' : 'field'}>
      <span>{label}</span>
      {children}
      {hint && <span className="muted">{hint}</span>}
    </label>
  );
}

function ErrorText({ id, errors }: { id: string; errors: Errors }) {
  return errors[id] ? (
    <p id={`${id}-error`} className="warning">
      {errors[id]}
    </p>
  ) : null;
}
