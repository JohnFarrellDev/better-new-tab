import { IDLE, isPaused, remaining, startFocus, togglePause } from '../pomodoro';
import { write } from '../storage';
import { countdown, MINUTE } from '../time';
import type { Pomodoro, Settings } from '../types';

export function PomodoroPanel({ pomodoro, settings, now }: { pomodoro: Pomodoro; settings: Settings; now: number }) {
  const save = (next: Pomodoro) => void write({ pomodoro: next });

  if (pomodoro.phase === 'idle') {
    return (
      <section className="pomodoro" aria-label="Focus timer">
        <p className="pomodoro-idle">
          {settings.todoistToken ? 'Choose a task below to focus on it' : 'Add your Todoist token in settings to choose a task to focus on'}
        </p>
        <button type="button" className="button" onClick={() => save(startFocus(null, settings.focusMin * MINUTE, Date.now()))}>
          Start without a task
        </button>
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
      </div>
    </section>
  );
}
