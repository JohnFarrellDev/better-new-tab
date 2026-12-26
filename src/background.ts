/** Ends pomodoro phases, fetches calendars and vouches for prompts, once for however many tabs are open. */
import { loadProblem, mergeFeeds, parseCalendar, type FeedResult } from './calendar';
import { originPattern } from './links';
import { isClaimPrompt, isStale, REFRESH_CALENDARS, type ClaimPrompt } from './messages';
import { settle } from './pomodoro';
import { isFreshPrompt, promptKey } from './search';
import { onStoreChange, readAll, write } from './storage';
import { MINUTE } from './time';
import type { Pomodoro } from './types';

/* ---------- Pomodoro ---------- */

const ALARM = 'pomodoro';

async function notify(ended: 'focus' | 'break', before: Pomodoro, after: Pomodoro, breakMin: number): Promise<void> {
  const task = before.phase !== 'idle' ? before.task : null;
  let message = 'Choose a task to focus on next.';
  if (ended === 'focus') {
    const worked = task ? `You were working on "${task.name}".` : '';
    const rest = after.phase === 'break' ? `Take a ${breakMin}-minute break.` : '';
    message = [worked, rest].filter(Boolean).join(' ') || message;
  }
  await browser.notifications.create(ALARM, {
    type: 'basic',
    iconUrl: browser.runtime.getURL('icon.svg'),
    title: ended === 'focus' ? 'Focus session finished' : 'Break over',
    message,
  });
}

async function syncPomodoro(): Promise<void> {
  const { pomodoro, settings } = await readAll();
  const { state, ended } = settle(pomodoro, settings.breakMin * MINUTE, Date.now());
  // Save first: if anything after this fails, the phase still can't end twice.
  if (ended) await write({ pomodoro: state });
  if (state.phase !== 'idle' && state.endsAt !== undefined) {
    browser.alarms.create(ALARM, { when: state.endsAt });
  } else {
    await browser.alarms.clear(ALARM);
  }
  if (ended) await notify(ended, pomodoro, state, settings.breakMin);
}

// One at a time, so two triggers can't both see the same phase as unfinished.
let queue: Promise<void> = Promise.resolve();
function queueSync(): void {
  queue = queue.then(syncPomodoro).catch((error: unknown) => console.error('Pomodoro sync failed', error));
}

browser.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM) queueSync();
});
onStoreChange((changes) => {
  if ('pomodoro' in changes) queueSync();
});
browser.runtime.onStartup.addListener(queueSync);
browser.runtime.onInstalled.addListener(queueSync);
// Turning the add-on off and on again loads this page without either event above.
queueSync();

/* ---------- Calendars ---------- */

async function loadFeed(url: string): Promise<FeedResult> {
  try {
    if (!(await browser.permissions.contains({ origins: [originPattern(url)] }))) {
      const host = new URL(url).hostname;
      return { url, problem: `Firefox hasn't been allowed to read ${host}. Open settings, choose Save, then Allow.` };
    }
    const response = await fetch(url, { credentials: 'omit', cache: 'no-cache', signal: AbortSignal.timeout(20_000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return { url, events: parseCalendar(await response.text(), url, Date.now()) };
  } catch (error) {
    // Name only the host: the full link is a secret.
    console.warn(`Calendar at ${new URL(url).hostname} failed`, error);
    return { url, problem: loadProblem(url) };
  }
}

async function refreshCalendars(): Promise<void> {
  for (;;) {
    const { settings, calendar } = await readAll();
    const urls = settings.calendarUrls;
    if (urls.length === 0 || !isStale(calendar.fetchedAt, Date.now())) return;
    const results = await Promise.all(urls.map(loadFeed));
    const latest = await readAll();
    // The links changed while these were loading, so start again with the new ones.
    if (JSON.stringify(latest.settings.calendarUrls) !== JSON.stringify(urls)) continue;
    await write({ calendar: { ...mergeFeeds(latest.calendar.events, results), fetchedAt: Date.now() } });
    return;
  }
}

let refreshing: Promise<void> | null = null;
browser.runtime.onMessage.addListener((message: unknown) => {
  if (message !== REFRESH_CALENDARS) return;
  refreshing ??= refreshCalendars().finally(() => {
    refreshing = null;
  });
  return refreshing;
});

/* ---------- Search prompts ---------- */

/** True if this prompt was just typed in Focus Tab. Forgets it, so it can only be sent once. */
async function claimPrompt({ host, prompt }: ClaimPrompt): Promise<boolean> {
  const key = promptKey(host, prompt);
  const found = await browser.storage.session.get(key);
  await browser.storage.session.remove(key);
  return isFreshPrompt(found[key], Date.now());
}

browser.runtime.onMessage.addListener((message: unknown) => {
  if (isClaimPrompt(message)) return claimPrompt(message);
});
