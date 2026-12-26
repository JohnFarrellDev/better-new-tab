import type { Settings, Store } from './types';

export const DEFAULT_SETTINGS: Settings = {
  searchEngine: 'google',
  todoistToken: '',
  calendarUrls: [],
  meetings: [],
  bookmarks: [],
  focusMin: 25,
  breakMin: 5,
};

export const DEFAULTS: Store = {
  settings: DEFAULT_SETTINGS,
  pomodoro: { phase: 'idle' },
  tasks: null,
  projects: [],
  projectId: null,
  calendar: { events: [], fetchedAt: 0, error: null },
};

const KEYS = Object.keys(DEFAULTS) as (keyof Store)[];

/** Fill in anything missing, so settings saved by an older version still work. */
export function withDefaults<K extends keyof Store>(key: K, value: unknown): Store[K] {
  if (key === 'settings') {
    return { ...DEFAULT_SETTINGS, ...(value as Partial<Settings> | undefined) } as Store[K];
  }
  return value === undefined ? DEFAULTS[key] : (value as Store[K]);
}

export async function read<K extends keyof Store>(key: K): Promise<Store[K]> {
  const found = await browser.storage.local.get(key);
  return withDefaults(key, found[key]);
}

export async function readAll(): Promise<Store> {
  const found = await browser.storage.local.get(KEYS);
  return Object.fromEntries(KEYS.map((key) => [key, withDefaults(key, found[key])])) as unknown as Store;
}

export async function write(values: Partial<Store>): Promise<void> {
  await browser.storage.local.set(values);
  saveCopy(values);
}

/* ---------- Copy for drawing at once ---------- */

/**
 * browser.storage can only be read asynchronously, which would leave a new tab blank meanwhile. So
 * a copy is kept in localStorage for the first draw. browser.storage is still the truth: every
 * page reads it straight after drawing, which also puts right a copy that has fallen behind.
 */
const copyKey = (key: keyof Store) => `copy:${key}`;

/** Null if any part is missing or unreadable. */
export function readCopy(): Store | null {
  try {
    const entries = KEYS.map((key) => {
      const text = localStorage.getItem(copyKey(key));
      if (text === null) throw new Error('No copy yet');
      return [key, withDefaults(key, JSON.parse(text))];
    });
    return Object.fromEntries(entries) as unknown as Store;
  } catch {
    return null;
  }
}

export function saveCopy(values: Partial<Store>): void {
  for (const key of KEYS) {
    if (!(key in values)) continue;
    try {
      const text = JSON.stringify(values[key]);
      if (localStorage.getItem(copyKey(key)) !== text) localStorage.setItem(copyKey(key), text);
    } catch {
      // Too big to copy. Without one, new tabs wait for browser.storage.
      localStorage.removeItem(copyKey(key));
    }
  }
}

/** Calls back with just the keys that changed. Returns a function that stops listening. */
export function onStoreChange(listener: (changes: Partial<Store>) => void): () => void {
  const handler = (changes: Record<string, browser.storage.StorageChange>, area: string) => {
    if (area !== 'local') return;
    const known = KEYS.filter((key) => key in changes);
    if (known.length === 0) return;
    listener(Object.fromEntries(known.map((key) => [key, withDefaults(key, changes[key]?.newValue)])));
  };
  browser.storage.onChanged.addListener(handler);
  return () => browser.storage.onChanged.removeListener(handler);
}
