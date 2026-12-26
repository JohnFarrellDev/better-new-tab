import { useEffect, useReducer, useState } from 'react';
import { onStoreChange, readAll } from '../storage';
import type { Store } from '../types';

/** Everything in storage, kept up to date with other tabs. Null until first loaded. */
export function useStore(): Store | null {
  const [store, setStore] = useState<Store | null>(null);
  useEffect(() => {
    let live = true;
    let early: Partial<Store> = {};
    const stop = onStoreChange((changes) => {
      early = { ...early, ...changes };
      setStore((current) => current && { ...current, ...changes });
    });
    // A change that arrives while the first read is under way is newer than that read.
    void readAll().then((all) => live && setStore({ ...all, ...early }));
    return () => {
      live = false;
      stop();
    };
  }, []);
  return store;
}

/**
 * Re-render every second, just after the countdown to `endsAt` changes. Components read
 * Date.now() themselves, so what they show is right however late a tick arrives.
 */
export function useSecondTick(endsAt: number | undefined): void {
  const [, tick] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    let timer: number;
    const next = () => {
      const untilChange = (((endsAt ?? 0) - Date.now()) % 1000 + 1000) % 1000 || 1000;
      timer = window.setTimeout(() => {
        tick();
        next();
      }, untilChange + 5);
    };
    next();
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [endsAt]);
}

/** Run now, whenever the tab becomes visible, and every `ms` while it stays visible. */
export function useWhileVisible(run: () => void, ms: number): void {
  useEffect(() => {
    const check = () => {
      if (document.visibilityState === 'visible') run();
    };
    check();
    const timer = setInterval(check, ms);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [run, ms]);
}
