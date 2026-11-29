import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { EventSummary } from '../api';
import { useRsvp } from '../lib/queries';
import { useNow } from '../lib/hooks';
import { hasEnded, isLive } from '../lib/lifecycle';
import { plural, relative, when } from '../lib/format';
import { Icon } from './Icon';
import { Button, DateBox, Progress, Tag } from './ui';

/** Join / Going toggle used everywhere an event appears: one tap to join. */
export function JoinButton({ event, small = true }: { event: EventSummary; small?: boolean }) {
  const rsvp = useRsvp();
  const [tapped, setTapped] = useState(false);   // animate only after the user's own tap
  const going = event.myRsvp === 'going';
  const pop = tapped ? 'pop' : '';
  if (event.status === 'cancelled') return <Tag tone="danger">Cancelled</Tag>;
  const busy = rsvp.isPending && rsvp.variables?.id === event.id;
  if (going) return <Button key="going" className={pop} small={small} variant="joined" disabled={busy} onClick={() => { setTapped(true); rsvp.mutate({ id: event.id, join: false }); }} aria-label={`You're going to ${event.name}. Tap to leave`}>{busy ? 'Leaving…' : <><Icon name="check" size={14} />Going</>}</Button>;
  if (event.full) return <Button small={small} variant="secondary" disabled>Full</Button>;
  return <Button key="join" className={pop} small={small} disabled={busy} onClick={() => { setTapped(true); rsvp.mutate({ id: event.id, join: true }); }} aria-label={`Join ${event.name}`}>{busy ? 'Joining…' : 'Join'}</Button>;
}

export function headcountText(e: EventSummary) {
  const { goingCount: n, minParticipants: min, maxParticipants: max } = e;
  return `${plural(n, 'person', 'people')} going · ${e.minimumMet ? 'minimum reached' : `needs ${min - n} more`}${max ? ` · max ${max}` : ''}`;
}

export function Headcount({ event }: { event: EventSummary }) {
  return (
    <div className="stack" style={{ gap: 6 }}>
      <Progress value={event.goingCount} max={Math.max(event.minParticipants, 1)} ok={event.minimumMet} />
      <div className="tiny muted">{headcountText(event)}</div>
    </div>
  );
}

/** Card for the "Upcoming events" row on Home. */
export function EventCard({ event }: { event: EventSummary }) {
  const now = useNow();
  return (
    <div className="evcard">
      <Link to={`/events/${event.id}`} className="head" aria-label={`Open ${event.name}`}>
        <DateBox iso={event.startsAt} />
        <div className="grow" style={{ minWidth: 0 }}>
          <h3 className="ellipsis">{event.name}</h3>
          <div className="small muted ellipsis">{isLive(event, now) ? 'Happening now' : `${when(event.startsAt)} · ${relative(event.startsAt, now)}`}</div>
          {event.location?.name && <div className="small muted ellipsis">{event.location.name}</div>}
        </div>
      </Link>
      <Headcount event={event} />
      <div className="foot">
        {event.taskCounts.total > 0 ? <Tag tone={event.taskCounts.unassigned === 0 ? 'ok' : 'warn'}>{event.taskCounts.unassigned === 0 ? 'All tasks taken' : `${plural(event.taskCounts.unassigned, 'task')} open`}</Tag> : <span />}
        <span className="grow" /><JoinButton event={event} />
      </div>
    </div>
  );
}

/** Compact card for the pinned strip at the top of a group chat. */
export function PinnedCard({ event }: { event: EventSummary }) {
  return (
    <div className="evcard pinned">
      <Link to={`/events/${event.id}`} className="head grow" aria-label={`Open ${event.name}`} style={{ gap: 10, alignItems: 'center', minWidth: 0 }}>
        <DateBox iso={event.startsAt} />
        <div className="grow" style={{ minWidth: 0 }}><div className="strong ellipsis">{event.name}</div><div className="tiny muted ellipsis">{when(event.startsAt)} · {event.goingCount}/{event.minParticipants}+ going</div></div>
      </Link>
      <JoinButton event={event} />
    </div>
  );
}

/** Interactive event block rendered inside the message list. */
export function EventMessage({ event, fresh }: { event: EventSummary; fresh?: boolean }) {
  const now = useNow();
  const ended = hasEnded(event, now);
  return (
    <div className={`evmsg ${ended ? 'ended' : ''} ${event.status} ${fresh ? 'new' : ''}`} data-testid="event-message">
      <div className="kicker"><Icon name="calendar" size={14} /><span className="grow">New event</span>{ended && <Tag>Ended</Tag>}{event.status === 'cancelled' && <Tag tone="danger">Cancelled</Tag>}</div>
      <Link to={`/events/${event.id}`} className="stack" style={{ gap: 4 }}>
        <h3>{event.name}</h3>
        <div className="facts">
          <span><Icon name="clock" size={14} />{when(event.startsAt)}</span>
          {event.location?.name && <span><Icon name="pin" size={14} />{event.location.name}</span>}
        </div>
      </Link>
      <Headcount event={event} />
      {!ended && <div className="row"><JoinButton event={event} /><Link to={`/events/${event.id}`} className="btn ghost small">Details</Link></div>}
    </div>
  );
}
