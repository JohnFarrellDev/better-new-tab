import type { CSSProperties } from 'react';
import { assignRows, overlaps, ticks } from '../agenda';
import { isPaused, remaining } from '../pomodoro';
import { clock, MINUTE } from '../time';
import type { CalendarEvent, Pomodoro } from '../types';

const SPAN = 90 * MINUTE;

interface Block {
  key: string;
  kind: 'focus' | 'break' | 'meeting';
  label: string;
  start: number;
  end: number;
  dimmed?: boolean;
}

function pomodoroBlocks(pomodoro: Pomodoro, breakMin: number, now: number): Block[] {
  const left = remaining(pomodoro, now);
  if (pomodoro.phase === 'idle' || left === 0) return [];
  const dimmed = isPaused(pomodoro);
  const end = now + left;
  const first: Block = {
    key: 'phase',
    kind: pomodoro.phase,
    label: pomodoro.phase === 'break' ? 'Break' : 'Focus',
    start: now,
    end,
    dimmed,
  };
  if (pomodoro.phase === 'break') return [first];
  return [first, { key: 'break', kind: 'break', label: 'Break', start: end, end: end + breakMin * MINUTE, dimmed }];
}

interface Props {
  events: CalendarEvent[];
  pomodoro: Pomodoro;
  breakMin: number;
  now: number;
}

export function Timeline({ events, pomodoro, breakMin, now }: Props) {
  const until = now + SPAN;
  const inView = { start: now, end: until };
  const left = (at: number) => `${(Math.max(0, at - now) / SPAN) * 100}%`;

  const meetings = assignRows(events.filter((e) => overlaps(e, inView)));
  const blocks = [
    // The timer has the first row to itself, so a meeting never hides it.
    ...pomodoroBlocks(pomodoro, breakMin, now)
      .filter((b) => overlaps(b, inView))
      .map((block) => ({ block, row: 0 })),
    ...meetings.map(({ item, row }) => ({
      block: { key: item.id, kind: 'meeting', label: item.title, start: item.start, end: item.end } as Block,
      row: row + 1,
    })),
  ];
  const rows = Math.max(2, 1 + Math.max(0, ...blocks.map((b) => b.row)));

  return (
    <section className="timeline" aria-label="The next 90 minutes" style={{ '--rows': rows } as CSSProperties}>
      <div aria-hidden="true">
        {ticks(now, until).map(({ at, labelled }) => {
          const share = (at - now) / SPAN;
          return (
            <div key={at} className={labelled ? 'tick tick-major' : 'tick'} style={{ left: left(at) }}>
              {/* Too close to an edge, a label would be cut off. */}
              {labelled && share > 0.03 && share < 0.97 && <span>{clock(at)}</span>}
            </div>
          );
        })}
      </div>
      <ul>
        {blocks.map(({ block, row }) => {
          const times = `${clock(block.start)} to ${clock(block.end)}`;
          return (
            <li
              key={block.key}
              className={`block block-${block.kind}${block.dimmed ? ' block-dimmed' : ''}`}
              title={`${block.label}, ${times}`}
              style={{
                left: left(block.start),
                width: `${((Math.min(block.end, until) - Math.max(block.start, now)) / SPAN) * 100}%`,
                '--row': row,
              } as CSSProperties}
            >
              {block.label}
              <span className="visually-hidden">
                , {times}
                {block.dimmed && ', paused'}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
