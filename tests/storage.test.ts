import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULTS, readCopy, saveCopy, write } from '../src/storage';

let items: Map<string, string>;
beforeEach(() => {
  items = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  });
});

describe('the copy new tabs draw from', () => {
  it('gives back what was saved', () => {
    const store = { ...DEFAULTS, projectId: 'p1', pomodoro: { phase: 'focus', task: null, endsAt: 5 } as const };
    saveCopy(store);
    expect(readCopy()).toEqual(store);
  });

  it('is not used until every part is there', () => {
    expect(readCopy()).toBeNull();
    saveCopy({ projectId: 'p1' });
    expect(readCopy()).toBeNull();
  });

  it('is not used when unreadable', () => {
    saveCopy(DEFAULTS);
    items.set('copy:tasks', '{');
    expect(readCopy()).toBeNull();
  });

  it('fills in settings added by a newer version', () => {
    saveCopy(DEFAULTS);
    items.set('copy:settings', '{"focusMin":50}');
    expect(readCopy()?.settings).toEqual({ ...DEFAULTS.settings, focusMin: 50 });
  });

  it('drops a part that no longer fits, rather than keep an old one', () => {
    saveCopy(DEFAULTS);
    localStorage.setItem = () => {
      throw new Error('Quota exceeded');
    };
    saveCopy({ projectId: 'p2' });
    expect(readCopy()).toBeNull();
  });

  it('follows writes, but only ones that were saved', async () => {
    saveCopy(DEFAULTS);
    const set = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('browser', { storage: { local: { set } } });
    await write({ projectId: 'p1' });
    expect(readCopy()?.projectId).toBe('p1');
    set.mockRejectedValue(new Error('Disk full'));
    await expect(write({ projectId: 'p2' })).rejects.toThrow();
    expect(readCopy()?.projectId).toBe('p1');
  });
});
