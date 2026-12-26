import { describe, expect, it } from 'vitest';
import { adjust, clickTask, IDLE, isFinished, remaining, settle, startFocus, stepMinutes, togglePause } from '../src/pomodoro';
import { countdown, MINUTE } from '../src/time';
import type { Pomodoro } from '../src/types';

const T0 = 1_800_000_000_000;
const FOCUS = 25 * MINUTE;
const BREAK = 5 * MINUTE;
const write = { id: '1', name: 'Write report' };
const email = { id: '2', name: 'Email Sam' };
const focusing = startFocus(write, FOCUS, T0);

describe('clicking a task', () => {
  it('starts a fresh session when idle', () => {
    expect(clickTask(IDLE, write, FOCUS, T0)).toEqual({ phase: 'focus', task: write, endsAt: T0 + FOCUS });
  });
  it('starts a fresh session during a break, even on the same task', () => {
    const onBreak: Pomodoro = { phase: 'break', task: write, endsAt: T0 + BREAK };
    expect(clickTask(onBreak, write, FOCUS, T0)).toEqual(focusing);
  });
  it('starts a fresh session when the last one has run out', () => {
    const later = T0 + FOCUS;
    expect(clickTask(focusing, write, FOCUS, later)).toEqual(startFocus(write, FOCUS, later));
  });
  it('switches task and keeps the clock', () => {
    expect(clickTask(focusing, email, FOCUS, T0 + MINUTE)).toEqual({ ...focusing, task: email });
  });
  it('switches task without resuming a paused clock', () => {
    const paused = togglePause(focusing, T0 + MINUTE);
    expect(clickTask(paused, email, FOCUS, T0 + 9 * MINUTE)).toEqual({ phase: 'focus', task: email, pausedMs: 24 * MINUTE });
  });
  it('gives a session started without a task its task', () => {
    expect(clickTask(startFocus(null, FOCUS, T0), write, FOCUS, T0 + 1)).toEqual(focusing);
  });
  it('pauses and resumes the same task', () => {
    const paused = clickTask(focusing, write, FOCUS, T0 + 10 * MINUTE);
    expect(paused).toEqual({ phase: 'focus', task: write, pausedMs: 15 * MINUTE });
    const resumed = clickTask(paused, write, FOCUS, T0 + 60 * MINUTE);
    expect(resumed).toEqual({ phase: 'focus', task: write, endsAt: T0 + 75 * MINUTE });
  });
});

describe('adjusting', () => {
  it('moves the end of a running session', () => {
    expect(adjust(focusing, 5 * MINUTE, T0)).toEqual({ ...focusing, endsAt: T0 + 30 * MINUTE });
    expect(adjust(focusing, -5 * MINUTE, T0)).toEqual({ ...focusing, endsAt: T0 + 20 * MINUTE });
  });
  it('changes what is left of a paused session without resuming it', () => {
    const paused = togglePause(focusing, T0 + 10 * MINUTE);
    expect(adjust(paused, 5 * MINUTE, T0 + FOCUS * 9)).toEqual({ phase: 'focus', task: write, pausedMs: 20 * MINUTE });
  });
  it('leaves an idle or finished timer alone, and never removes all the time left', () => {
    expect(adjust(IDLE, 5 * MINUTE, T0)).toEqual(IDLE);
    expect(adjust(focusing, 5 * MINUTE, T0 + FOCUS)).toEqual(focusing);
    expect(adjust(focusing, -5 * MINUTE, T0 + 20 * MINUTE)).toEqual(focusing);
  });
  it('steps lengths to round numbers within limits', () => {
    expect(stepMinutes(25, 5, 1, 180)).toBe(30);
    expect(stepMinutes(25, 5, -1, 180)).toBe(20);
    expect(stepMinutes(23, 5, 1, 180)).toBe(25);
    expect(stepMinutes(23, 5, -1, 180)).toBe(20);
    expect(stepMinutes(5, 5, -1, 180)).toBe(1);
    expect(stepMinutes(1, 5, 1, 180)).toBe(5);
    expect(stepMinutes(180, 5, 1, 180)).toBe(180);
  });
});

describe('settling', () => {
  it('leaves a running, paused or idle timer alone', () => {
    const paused = togglePause(focusing, T0 + MINUTE);
    for (const p of [IDLE, focusing, paused]) {
      expect(settle(p, BREAK, T0 + 2 * MINUTE)).toEqual({ state: p, ended: null });
    }
    expect(settle(paused, BREAK, T0 + 1000 * FOCUS)).toEqual({ state: paused, ended: null });
  });
  it('counts the break from when focus ended, not from when it was noticed', () => {
    const { state, ended } = settle(focusing, BREAK, T0 + FOCUS + 2 * MINUTE);
    expect(ended).toBe('focus');
    expect(state).toEqual({ phase: 'break', task: write, endsAt: T0 + FOCUS + BREAK });
  });
  it('goes idle if the computer slept through the break', () => {
    expect(settle(focusing, BREAK, T0 + FOCUS + BREAK)).toEqual({ state: IDLE, ended: 'focus' });
  });
  it('goes idle after a break', () => {
    const onBreak: Pomodoro = { phase: 'break', task: write, endsAt: T0 };
    expect(settle(onBreak, BREAK, T0)).toEqual({ state: IDLE, ended: 'break' });
  });
});

describe('time left', () => {
  it('comes from the end time, or what was left when paused', () => {
    expect(remaining(focusing, T0 + 2000)).toBe(FOCUS - 2000);
    expect(remaining(togglePause(focusing, T0 + 2000), T0 + FOCUS)).toBe(FOCUS - 2000);
    expect(remaining(focusing, T0 + 2 * FOCUS)).toBe(0);
    expect(isFinished(focusing, T0 + FOCUS)).toBe(true);
  });
  it('shows whole seconds', () => {
    expect(countdown(FOCUS)).toBe('25:00');
    expect(countdown(FOCUS - 2000)).toBe('24:58');
    expect(countdown(0)).toBe('00:00');
    expect(countdown(120 * MINUTE)).toBe('120:00');
  });
});
