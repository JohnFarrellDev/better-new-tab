import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { agendaAt, mergeAgenda } from '../agenda';
import { expandMeetings } from '../meetings';
import { isStale, REFRESH_CALENDARS } from '../messages';
import { isFinished, isPaused, remaining } from '../pomodoro';
import { countdown, MINUTE } from '../time';
import type { Store } from '../types';
import { useSecondTick, useStore, useWhileVisible } from './hooks';
import { NextEvent } from './NextEvent';
import { PomodoroPanel } from './PomodoroPanel';
import { SearchBox } from './SearchBox';
import { SettingsPanel } from './SettingsPanel';
import { TaskList } from './TaskList';
import { takeFocus } from './takeFocus';
import { Timeline } from './Timeline';

export function App() {
  const store = useStore();
  return store && <Page store={store} />;
}

function Page({ store }: { store: Store }) {
  const { settings, pomodoro, calendar } = store;
  const [showSettings, setShowSettings] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  // Only when the page opens: closing settings returns to the settings button.
  useEffect(() => {
    search.current?.focus();
    takeFocus().catch((error: unknown) => console.error(error));
  }, []);
  const endsAt = pomodoro.phase === 'idle' ? undefined : pomodoro.endsAt;
  useSecondTick(endsAt);
  const now = Date.now();

  const { calendarUrls } = settings;
  const { fetchedAt } = calendar;
  const refreshCalendars = useCallback(() => {
    if (calendarUrls.length === 0 || !isStale(fetchedAt, Date.now())) return;
    browser.runtime.sendMessage(REFRESH_CALENDARS).catch((error: unknown) => console.error(error));
  }, [calendarUrls, fetchedAt]);
  useWhileVisible(refreshCalendars, MINUTE / 2);

  let title = 'New tab';
  if (pomodoro.phase !== 'idle' && !isPaused(pomodoro) && !isFinished(pomodoro, now)) {
    const label = pomodoro.phase === 'break' ? 'Break' : (pomodoro.task?.name ?? 'Focus');
    title = `${countdown(remaining(pomodoro, now))} ${label}`;
  }
  useEffect(() => {
    document.title = title;
  }, [title]);

  const today = new Date(now).toDateString();
  const events = useMemo(
    () => mergeAgenda(calendar.events, expandMeetings(settings.meetings, new Date(today).getTime())),
    [calendar.events, settings.meetings, today],
  );
  const agenda = agendaAt(events, now);

  const closeSettings = () => {
    setShowSettings(false);
    toggle.current?.focus();
  };

  return (
    <div className="page">
      <header className="topbar">
        <nav aria-label="Bookmarks">
          <ul className="bookmarks">
            {settings.bookmarks.map((bookmark, i) => (
              <li key={i}>
                <a href={bookmark.url}>{bookmark.name}</a>
              </li>
            ))}
          </ul>
        </nav>
        <button ref={toggle} type="button" className="quiet" aria-expanded={showSettings} onClick={() => setShowSettings(!showSettings)}>
          {showSettings ? 'Close settings' : 'Settings'}
        </button>
      </header>
      <main>
        {showSettings ? (
          <SettingsPanel settings={settings} onClose={closeSettings} />
        ) : (
          <>
            <SearchBox defaultEngine={settings.searchEngine} input={search} />
            <NextEvent
              agenda={agenda}
              now={now}
              hasSource={calendarUrls.length + settings.meetings.length > 0}
              loading={calendarUrls.length > 0 && fetchedAt === 0}
              error={calendar.error}
            />
            <Timeline events={events} pomodoro={pomodoro} breakMin={settings.breakMin} now={now} />
            <PomodoroPanel pomodoro={pomodoro} settings={settings} now={now} />
            <TaskList store={store} now={now} />
          </>
        )}
      </main>
    </div>
  );
}
