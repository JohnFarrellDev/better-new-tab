import type { FocusTask, Pomodoro } from './types';

export const MAX_FOCUS_MIN = 180;
export const MAX_BREAK_MIN = 60;

export const IDLE: Pomodoro = { phase: 'idle' };

export function startFocus(task: FocusTask | null, focusMs: number, now: number): Pomodoro {
  return { phase: 'focus', task, endsAt: now + focusMs };
}

export function isPaused(p: Pomodoro): boolean {
  return p.phase !== 'idle' && p.pausedMs !== undefined;
}

export function remaining(p: Pomodoro, now: number): number {
  if (p.phase === 'idle') return 0;
  return p.pausedMs ?? Math.max(0, p.endsAt - now);
}

/** Reached its end, though the background page may not have moved it on yet. */
export function isFinished(p: Pomodoro, now: number): boolean {
  return p.phase !== 'idle' && p.endsAt !== undefined && p.endsAt <= now;
}

export function togglePause(p: Pomodoro, now: number): Pomodoro {
  if (p.phase === 'idle' || isFinished(p, now)) return p;
  const { phase, task } = p;
  return p.pausedMs !== undefined
    ? { phase, task, endsAt: now + p.pausedMs }
    : { phase, task, pausedMs: p.endsAt - now };
}

/** Add or take away time from this session only. Never takes away all that is left. */
export function adjust(p: Pomodoro, deltaMs: number, now: number): Pomodoro {
  if (p.phase === 'idle' || isFinished(p, now) || remaining(p, now) + deltaMs <= 0) return p;
  const { phase, task } = p;
  return p.pausedMs !== undefined
    ? { phase, task, pausedMs: p.pausedMs + deltaMs }
    : { phase, task, endsAt: p.endsAt + deltaMs };
}

/** The next multiple of `step` in that direction, kept from 1 to `max`. */
export function stepMinutes(minutes: number, step: number, direction: 1 | -1, max: number): number {
  const next = direction === 1 ? (Math.floor(minutes / step) + 1) * step : (Math.ceil(minutes / step) - 1) * step;
  return Math.min(max, Math.max(1, next));
}

export function clickTask(p: Pomodoro, task: FocusTask, focusMs: number, now: number): Pomodoro {
  if (p.phase !== 'focus' || isFinished(p, now)) return startFocus(task, focusMs, now);
  if (p.task?.id === task.id) return togglePause(p, now);
  return { ...p, task };
}

export interface Settled {
  state: Pomodoro;
  /** The phase that just ended, if one did. */
  ended: 'focus' | 'break' | null;
}

/** Move on from a phase that has run out. Only the background page calls this. */
export function settle(p: Pomodoro, breakMs: number, now: number): Settled {
  if (p.phase === 'idle' || p.endsAt === undefined || p.endsAt > now) return { state: p, ended: null };
  if (p.phase === 'break') return { state: IDLE, ended: 'break' };
  const breakEnds = p.endsAt + breakMs;
  // If the computer slept through the whole break, there is no break left to take.
  if (breakEnds <= now) return { state: IDLE, ended: 'focus' };
  return { state: { phase: 'break', task: p.task, endsAt: breakEnds }, ended: 'focus' };
}
