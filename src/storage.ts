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
