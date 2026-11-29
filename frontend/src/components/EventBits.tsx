import { Link } from 'react-router-dom';
import type { EventSummary } from '../api';
import { useRsvp } from '../lib/queries';
import { useNow } from '../lib/hooks';
import { hasEnded, isLive } from '../lib/lifecycle';
import { dayParts, gradVars } from '../lib/format';
import { plural, relative, when } from '../lib/format';
import { Icon } from './Icon';
import { Button, Progress, Ring, Tag } from './ui';

/** Join / Going toggle used everywhere an event appears – one tap to join. */
export function JoinButton({ event, small = true }: { event: EventSummary; small?: boolean }) {
  const rsvp = useRsvp();
  const going = event.myRsvp === 'going';
  if (event.status === 'cancelled') return <Tag tone="danger">Cancelled</Tag>;
  const busy = rsvp.isPending && rsvp.variables?.id === event.id;
  if (going) return <Button small={small} variant="joined" disabled={busy} onClick={() => rsvp.mutate({ id: event.id, join: false })} aria-label={`You're going to ${event.name}. Tap to leave`}>{busy ? '…' : '✓ Going'}</Button>;
  if (event.full) return <Button small={small} variant="secondary" disabled>Full</Button>;
  return <Button small={small} disabled={busy} onClick={() => rsvp.mutate({ id: event.id, join: true })} aria-label={`Join ${event.name}`}>{busy ? 'Joining…' : 'Join'}</Button>;
}

export function Headcount({ event }: { event: EventSummary }) {
  const { goingCount: n, minParticipants: min, maxParticipants: max } = event;
  return (
    <div className="stack" style={{ gap: 6 }}>
      <Progress value={n} max={Math.max(min, 1)} ok={event.minimumMet} />
      <div className="tiny muted">
        {plural(n, 'person', 'people')} going · {event.minimumMet ? 'minimum reached ✓' : `needs ${min - n} more`}{max ? ` · max ${max}` : ''}
      </div>
    </div>
  );
}

export const DateBadge = ({ iso }: { iso: string }) => { const d = dayParts(iso); return <div className="datebadge" aria-hidden="true"><b>{d.day}</b><span>{d.mon}</span></div>; };

/** Ring + text: used on gradient tiles. */
export function RingCount({ event, size = 64 }: { event: EventSummary; size?: number }) {
  const { goingCount: n, minParticipants: min, maxParticipants: max } = event;
  return (
    <div className="row" style={{ gap: 12 }}>
      <Ring value={n} max={Math.max(min, 1)} size={size} ok={event.minimumMet} tone="light">{n}<small>{event.minimumMet ? 'on!' : `/${min}`}</small></Ring>
      <div className="small"><b>{plural(n, 'person', 'people')} going</b><br /><span style={{ whiteSpace: 'nowrap' }}>{event.minimumMet ? 'minimum reached ✓' : `needs ${min - n} more`}</span>{max ? ` · max ${max}` : ''}</div>
    </div>
  );
}

const WhenLine = ({ event, now }: { event: EventSummary; now: number }) => (
  <div className="small"><Icon name="clock" size={14} /> {when(event.startsAt)} {isLive(event, now) ? <Tag tone="live">Happening now</Tag> : <span className="muted">· {relative(event.startsAt, now)}</span>}</div>
);

/** Hero tile for the very next event on Home. */
export function NextUpTile({ event }: { event: EventSummary }) {
  const now = useNow();
  return (
    <div className="tile nextup" style={gradVars(event.id)}>
      <Link to={`/events/${event.id}`} className="stack" style={{ gap: 12 }} aria-label={`Open ${event.name}`}>
        <div className="row"><DateBadge iso={event.startsAt} /><div className="grow"><div className="tiny strong" style={{ letterSpacing: '.1em' }}>{isLive(event, now) ? 'HAPPENING NOW' : 'UP NEXT'}</div><div className="small">{when(event.startsAt)} · {isLive(event, now) ? 'on now' : relative(event.startsAt, now)}</div></div>{event.status === 'cancelled' && <Tag tone="danger">Cancelled</Tag>}</div>
        <h3>{event.name}</h3>
        {event.location?.name && <div className="small"><Icon name="pin" size={14} /> {event.location.name}</div>}
      </Link>
      <div className="row" style={{ justifyContent: 'space-between' }}><RingCount event={event} /><JoinButton event={event} small={false} /></div>
      {event.taskCounts.total > 0 && <div><Tag tone={event.taskCounts.unassigned === 0 ? 'ok' : undefined}>{event.taskCounts.unassigned === 0 ? 'All tasks taken' : `${plural(event.taskCounts.unassigned, 'task')} open`}</Tag></div>}
    </div>
  );
}

/** Card for horizontal "coming up" lists and grids. */
export function EventCard({ event }: { event: EventSummary }) {
  const now = useNow();
  return (
    <div className="evcard" style={gradVars(event.id)}>
      <Link to={`/events/${event.id}`} className="stack" style={{ gap: 10 }} aria-label={`Open ${event.name}`}>
        <div className="row"><DateBadge iso={event.startsAt} /><div className="grow" style={{ minWidth: 0 }}><h3 className="ellipsis">{event.name}</h3>{event.status === 'cancelled' && <Tag tone="danger">Cancelled</Tag>}</div></div>
        <WhenLine event={event} now={now} />
        {event.location?.name && <div className="small muted ellipsis"><Icon name="pin" size={14} /> {event.location.name}</div>}
        <Headcount event={event} />
      </Link>
      <div className="row">
        {event.taskCounts.total > 0 && <Tag tone={event.taskCounts.unassigned === 0 ? 'ok' : 'warn'}>{event.taskCounts.unassigned === 0 ? 'All tasks taken' : `${plural(event.taskCounts.unassigned, 'task')} open`}</Tag>}
        <span className="grow" /><JoinButton event={event} />
      </div>
    </div>
  );
}

/** Tile for the pinned strip at the top of a group chat. */
export function PinnedCard({ event }: { event: EventSummary }) {
  return (
    <div className="tile pin-card" style={gradVars(event.id)}>
      <Link to={`/events/${event.id}`} className="row" aria-label={`Open ${event.name}`}>
        <DateBadge iso={event.startsAt} />
        <div className="grow"><h3 className="ellipsis">{event.name}</h3><div className="small ellipsis">{when(event.startsAt)}</div></div>
      </Link>
      <div className="row"><span className="tiny grow">{event.goingCount}/{event.minParticipants}+ going{event.minimumMet ? ' ✓' : ''}</span><JoinButton event={event} /></div>
    </div>
  );
}

/** Interactive event card rendered inside the message feed. */
export function EventMessage({ event }: { event: EventSummary }) {
  const now = useNow();
  const ended = hasEnded(event, now);
  return (
    <div className={`tile evmsg ${ended ? 'ended' : ''} ${event.status}`} style={gradVars(event.id)} data-testid="event-message">
      <div className="row"><Icon name="calendar" size={18} /><span className="tiny strong grow" style={{ letterSpacing: '.1em' }}>NEW EVENT</span>{ended && <Tag>Ended</Tag>}{event.status === 'cancelled' && <Tag tone="danger">Cancelled</Tag>}</div>
      <Link to={`/events/${event.id}`} className="stack" style={{ gap: 6 }}>
        <h3>{event.name}</h3>
        <div className="small"><Icon name="clock" size={14} /> {when(event.startsAt)}{isLive(event, now) && <> <Tag tone="live">Now</Tag></>}</div>
        {event.location?.name && <div className="small"><Icon name="pin" size={14} /> {event.location.name}</div>}
      </Link>
      <RingCount event={event} size={58} />
      {!ended && <div className="row"><JoinButton event={event} small={false} /><Link to={`/events/${event.id}`} className="btn secondary small">Details</Link></div>}
    </div>
  );
}
