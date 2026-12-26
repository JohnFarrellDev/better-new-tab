import { adjust, IDLE, isPaused, remaining, startFocus, stepMinutes, togglePause } from '../pomodoro';
import { write } from '../storage';
import { countdown, MINUTE } from '../time';
import type { Pomodoro, Settings } from '../types';

export const MAX_FOCUS_MIN = 180;
export const MAX_BREAK_MIN = 60;
const NUDGE = 5 * MINUTE;

export function PomodoroPanel({ pomodoro, settings, now }: { pomodoro: Pomodoro; settings: Settings; now: number }) {
  const save = (next: Pomodoro) => void write({ pomodoro: next });
  const saveLength = (change: Partial<Settings>) => void write({ settings: { ...settings, ...change } });

  if (pomodoro.phase === 'idle') {
    return (
      <section className="pomodoro" aria-label="Focus timer">
        <p className="pomodoro-idle">
          {settings.todoistToken ? 'Choose a task below to focus on it' : 'Add your Todoist token in settings to choose a task to focus on'}
        </p>
        <button type="button" className="button" onClick={() => save(startFocus(null, settings.focusMin * MINUTE, Date.now()))}>
          Start without a task
        </button>
        <div className="steppers">
          <Stepper label="Focus" minutes={settings.focusMin} step={5} max={MAX_FOCUS_MIN} onChange={(focusMin) => saveLength({ focusMin })} />
          <Stepper label="Break" minutes={settings.breakMin} step={1} max={MAX_BREAK_MIN} onChange={(breakMin) => saveLength({ breakMin })} />
        </div>
      </section>
    );
  }

  const paused = isPaused(pomodoro);
  const onBreak = pomodoro.phase === 'break';
  return (
    <section className={`pomodoro pomodoro-${pomodoro.phase}${paused ? ' pomodoro-paused' : ''}`} aria-label="Focus timer">
      <p className="digits" role="timer">
        {countdown(remaining(pomodoro, now))}
      </p>
      <div className="pomodoro-side">
        <p className="pomodoro-task">
          {onBreak ? 'Break' : (pomodoro.task?.name ?? 'Focusing without a task')}
          {paused && <span className="muted"> (paused)</span>}
        </p>
        <p className="actions">
          <button type="button" className="button button-main" onClick={() => save(togglePause(pomodoro, Date.now()))}>
            {paused ? 'Resume' : 'Pause'}
          </button>
          <button type="button" className="button" onClick={() => save(IDLE)}>
            {onBreak ? 'Skip break' : 'Stop'}
          </button>
        </p>
        <p className="actions">
          <button
            type="button"
            className="button"
            aria-label="Take away 5 minutes"
            disabled={remaining(pomodoro, now) <= NUDGE}
            onClick={() => save(adjust(pomodoro, -NUDGE, Date.now()))}
          >
            −5 min
          </button>
          <button type="button" className="button" aria-label="Add 5 minutes" onClick={() => save(adjust(pomodoro, NUDGE, Date.now()))}>
            +5 min
          </button>
        </p>
      </div>
    </section>
  );
}

interface StepperProps { label: string; minutes: number; step: number; max: number; onChange: (minutes: number) => void }

function Stepper({ label, minutes, step, max, onChange }: StepperProps) {
  return (
    <div className="stepper" role="group" aria-label={`${label} length`}>
      <span className="muted">{label}</span>
      <button type="button" className="button" aria-label={`Shorter ${label.toLowerCase()}`} disabled={minutes <= 1} onClick={() => onChange(stepMinutes(minutes, step, -1, max))}>
        −
      </button>
      <span className="stepper-value" aria-live="polite">
        {minutes} min
      </span>
      <button type="button" className="button" aria-label={`Longer ${label.toLowerCase()}`} disabled={minutes >= max} onClick={() => onChange(stepMinutes(minutes, step, 1, max))}>
        +
      </button>
    </div>
  );
}
