import type { Agenda } from '../agenda';
import { clock, startsWhen } from '../time';

interface Props {
  agenda: Agenda;
  now: number;
  hasSource: boolean;
  loading: boolean;
  error: string | null;
}

export function NextEvent({ agenda: { current, next, clash, joinable }, now, hasSource, loading, error }: Props) {
  let headline;
  let detail;
  if (next) {
    headline = (
      <>
        <strong>{next.title}</strong> {startsWhen(next.start, now)}
      </>
    );
    detail = current
      ? `Now: ${current.title}, until ${clock(current.end)}`
      : `${clock(next.start)} to ${clock(next.end)}`;
  } else if (current) {
    headline = (
      <>
        <strong>{current.title}</strong> until {clock(current.end)}
      </>
    );
    detail = 'Nothing else in the next 7 days';
  } else if (loading) {
    headline = 'Loading your calendar…';
  } else if (hasSource) {
    headline = 'Nothing in the next 7 days';
  } else {
    headline = 'No calendar yet';
    detail = 'Add a calendar link or your regular meetings in settings.';
  }

  return (
    <section className="next" aria-label="Next event">
      <h1>{headline}</h1>
      {detail && <p className="next-detail">{detail}</p>}
      {clash && (
        <p className="warning">
          Clashes with {clash.title} at {clock(clash.start)}
        </p>
      )}
      {joinable.length > 0 && (
        <p className="actions">
          {joinable.map((event) => (
            <a key={event.id} className="button join" href={event.joinUrl!}>
              Join {event.title}
            </a>
          ))}
        </p>
      )}
      {error && <p className="warning">{error}</p>}
    </section>
  );
}
