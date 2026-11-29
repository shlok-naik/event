import { Link } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { useEvents, useMyTasks } from '../lib/queries';
import { useNow } from '../lib/hooks';
import { isUpcoming } from '../lib/lifecycle';
import { plural, relative, when } from '../lib/format';
import { Avatar, DateBox, Empty, ErrorState, Loading, PageHead, SectionTitle, Tag, TopBar } from '../components/ui';
import { CreateMenu, GroupList } from '../components/Shell';
import { EventCard, JoinButton, NextUpTile } from '../components/EventBits';
import { TaskRow } from '../components/TaskRow';
import { Icon } from '../components/Icon';

function greeting(d = new Date()) {
  const h = d.getHours();
  return h < 5 ? 'Good evening' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

/** Mobile-only header actions (desktop has these in the sidebar). */
function MobileActions() {
  const { me } = useAuth();
  return (
    <span className="mobile-only row" style={{ gap: 2 }}>
      <Link to="/map" className="iconbtn" aria-label="Map" title="Map"><Icon name="map" size={18} /></Link>
      <Link to="/me" className="iconbtn" aria-label="Profile"><Avatar name={me?.displayName ?? '?'} size={24} /></Link>
    </span>
  );
}

export function Home() {
  const { me, isGuest, isUser } = useAuth();
  const events = useEvents(); const tasks = useMyTasks();
  const now = useNow();
  const allUpcoming = (events.data ?? []).filter((e) => isUpcoming(e, now));
  const [next, ...rest] = allUpcoming;
  const liveIds = new Set(allUpcoming.map((e) => e.id));
  // tasks of events that have ended disappear with them
  const open = (tasks.data ?? []).filter((t) => (events.data ? liveIds.has(t.event.id) : true) && t.event.status === 'active');
  return (
    <>
      <TopBar back={false} title="Home" right={<><MobileActions /><CreateMenu /></>} />
      <div className="page"><div className="container">
        <PageHead title={`${greeting()}, ${me?.displayName.split(' ')[0]}`} />
        {isGuest && <div className="banner info" style={{ marginBottom: 8 }}><Icon name="user" size={18} /><span className="grow">You're a guest. You can chat, join events and claim tasks in groups you're invited to.</span><Link to="/me" className="link">Create account</Link></div>}

        <section className="section" aria-labelledby="up">
          <SectionTitle id="up" right={allUpcoming.length > 0 && <Link to="/events">View all</Link>}>Upcoming events</SectionTitle>
          {events.isLoading ? <Loading rows={2} /> : events.isError ? <ErrorState error={events.error} onRetry={() => events.refetch()} /> :
            !next ? <p className="muted small">No upcoming events. {isUser ? 'Use New to plan one.' : 'Events from your groups will show up here.'}</p> :
            <>
              <NextUpTile event={next} />
              {rest.length > 0 && <div className="evscroll" style={{ marginTop: 12 }}>{rest.slice(0, 8).map((e) => <EventCard key={e.id} event={e} />)}</div>}
            </>}
        </section>

        <section className="section" aria-labelledby="tk">
          <SectionTitle id="tk" right={open.length > 3 && <Link to="/tasks">See all ({open.length})</Link>}>Your tasks</SectionTitle>
          {tasks.isLoading ? <Loading rows={2} /> : tasks.isError ? <ErrorState error={tasks.error} onRetry={() => tasks.refetch()} /> :
            open.length === 0 ? <p className="muted small">Nothing to do. Claim a task on an event and it shows up here.</p> :
            <div>{open.slice(0, 3).map((t) => <TaskRow key={t.id} task={t} showEvent />)}</div>}
        </section>

        <section className="section mobile-only" aria-labelledby="gr">
          <SectionTitle id="gr" right={<Link to="/chats">All chats</Link>}>Groups</SectionTitle>
          <GroupList />
        </section>
      </div></div>
    </>
  );
}

/** Chats section: the list itself on phones; on desktop the list lives in the sidebar. */
export function Chats() {
  return (
    <>
      <TopBar back={false} title="Chats" right={<CreateMenu />} />
      <div className="page"><div className="container">
        <div className="mobile-only"><PageHead title="Chats" /><GroupList /></div>
        <div className="desktop-only"><Empty icon="chat" title="Pick a chat">Choose a group from the sidebar to read and send messages.</Empty></div>
      </div></div>
    </>
  );
}

/** Events section: every upcoming event you can see, soonest first. */
export function EventsList() {
  const { isUser } = useAuth(); const q = useEvents(); const now = useNow();
  const list = (q.data ?? []).filter((e) => isUpcoming(e, now));
  return (
    <>
      <TopBar back={false} title="Events" right={<CreateMenu />} />
      <div className="page"><div className="container">
        <PageHead title="Events" description="Everything coming up in your groups." actions={isUser ? <Link to="/events/new" className="btn small"><Icon name="plus" size={16} />New event</Link> : undefined} />
        {q.isLoading ? <Loading rows={4} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : list.length === 0 ? (
          <Empty icon="calendar" title="No upcoming events">{isUser ? 'Plan something and send it to your groups.' : 'Events from your groups will appear here.'}</Empty>
        ) : (
          <div className="rows" aria-label="Upcoming events">
            {list.map((e) => (
              <div key={e.id} className="rowlink" style={{ cursor: 'default' }}>
                <DateBox iso={e.startsAt} />
                <Link to={`/events/${e.id}`} className="grow" style={{ minWidth: 0 }}>
                  <div className="row" style={{ gap: 8 }}><span className="strong ellipsis">{e.name}</span>{e.status === 'cancelled' && <Tag tone="danger">Cancelled</Tag>}</div>
                  <div className="small muted ellipsis">{when(e.startsAt)} · {relative(e.startsAt, now)}{e.location?.name ? ` · ${e.location.name}` : ''}</div>
                </Link>
                <span className="small muted desktop-only" style={{ whiteSpace: 'nowrap' }}>{plural(e.goingCount, 'going', 'going')}</span>
                <JoinButton event={e} />
              </div>
            ))}
          </div>
        )}
      </div></div>
    </>
  );
}
