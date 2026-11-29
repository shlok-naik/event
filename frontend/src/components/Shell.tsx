import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useMatch, useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { useEvents, useGroups, useMyTasks, useNotifications } from '../lib/queries';
import { useNow } from '../lib/hooks';
import { isUpcoming } from '../lib/lifecycle';
import { listStamp, when } from '../lib/format';
import type { Group } from '../api';
import { Icon } from './Icon';
import { Logo } from './Logo';
import { Avatar, Badge, Empty, ErrorState, GroupAvatar, IconButton, Loading, Sheet } from './ui';

/** Routes that show the mobile tab bar (top level of each section). */
const TOP = ['/', '/chats', '/events', '/map', '/tasks', '/notifications', '/me', '/settings', '/integrations'];

type Section = 'home' | 'chats' | 'events';
const sectionOf = (path: string): Section => (path.startsWith('/chats') || path.startsWith('/groups') ? 'chats' : path.startsWith('/events') ? 'events' : 'home');

const TABS: { key: Section; to: string; icon: string; label: string }[] = [
  { key: 'home', to: '/', icon: 'home', label: 'Home' },
  { key: 'chats', to: '/chats', icon: 'chat', label: 'Chats' },
  { key: 'events', to: '/events', icon: 'calendar', label: 'Events' },
];

export function preview(g: Group, myId?: string) {
  const m = g.lastMessage;
  if (!m) return 'No messages yet';
  if (m.type === 'event') return `Event: ${m.event?.name ?? m.body}`;
  if (m.type === 'system') return m.body;
  return `${m.sender?.id === myId ? 'You' : m.sender?.displayName.split(' ')[0]}: ${m.body}`;
}

/** Full chat list (Chats page on phones). */
export function GroupList() {
  const { me } = useAuth();
  const q = useGroups();
  const active = useMatch('/groups/:id/*')?.params.id;
  if (q.isLoading) return <Loading rows={5} />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data!.length)
    return <Empty icon="users" title="No groups yet" action={me?.kind === 'user' ? <Link className="btn" to="/groups/new">New group</Link> : undefined}>
      {me?.kind === 'user' ? 'Groups are where your chats and events live.' : 'Ask a friend to invite you to a group by email.'}
    </Empty>;
  return (
    <div className="rows" aria-label="Your groups">
      {q.data!.map((g) => (
        <Link key={g.id} to={`/groups/${g.id}`} className={`rowlink ${g.unreadCount ? 'unread' : ''} ${active === g.id ? 'active' : ''}`} aria-label={`${g.name}${g.unreadCount ? `, ${g.unreadCount} unread` : ''}`}>
          <GroupAvatar name={g.name} src={g.imageUrl} size={36} ring={g.unreadCount > 0} />
          <div className="grow">
            <div className="row" style={{ gap: 8 }}><span className="ttl grow ellipsis">{g.name}</span><span className="tiny faint">{g.lastMessage ? listStamp(g.lastMessage.createdAt) : ''}</span></div>
            <div className="row" style={{ gap: 8 }}><span className={`small grow ellipsis ${g.unreadCount ? '' : 'muted'}`}>{preview(g, me?.id)}</span><Badge n={g.unreadCount} /></div>
          </div>
        </Link>
      ))}
    </div>
  );
}

/** "+" menu: new event / new group. Registered users only. */
export function CreateMenu({ variant = 'icon' }: { variant?: 'icon' | 'button' }) {
  const [open, setOpen] = useState(false);
  const nav = useNavigate();
  const { isUser } = useAuth();
  if (!isUser) return null;
  const go = (to: string) => { setOpen(false); nav(to); };
  return (
    <>
      {variant === 'button'
        ? <button className="btn small" aria-label="Create" onClick={() => setOpen(true)}><Icon name="plus" size={16} />New</button>
        : <IconButton icon="plus" label="Create" onClick={() => setOpen(true)} />}
      {open && (
        <Sheet title="Create" onClose={() => setOpen(false)}>
          <button className="menu-item" onClick={() => go('/events/new')}><Icon name="calendar" size={20} /><div className="grow"><div className="strong">New event</div><div className="small muted">Send it to one or more groups</div></div></button>
          <button className="menu-item" onClick={() => go('/groups/new')}><Icon name="users" size={20} /><div className="grow"><div className="strong">New group</div><div className="small muted">Invite people by email</div></div></button>
        </Sheet>
      )}
    </>
  );
}

function useCounts() {
  const g = useGroups(); const n = useNotifications(); const t = useMyTasks();
  return { chats: (g.data ?? []).reduce((a, x) => a + x.unreadCount, 0), alerts: n.data?.unreadCount ?? 0, tasks: t.data?.length ?? 0 };
}

/** Icons only; the active tab also shows its name. */
function Tabs({ section, counts, all }: { section: Section | string; counts: ReturnType<typeof useCounts>; all?: boolean }) {
  const items = all ? [...TABS, { key: 'tasks', to: '/tasks', icon: 'tasks', label: 'Tasks' }, { key: 'alerts', to: '/notifications', icon: 'bell', label: 'Alerts' }] : TABS;
  const dot = (k: string) => (k === 'chats' ? counts.chats > 0 : k === 'alerts' ? counts.alerts > 0 : false);
  return (
    <>
      {items.map((t) => (
        <Link key={t.key} to={t.to} className={`tab ${section === t.key ? 'active' : ''}`} aria-label={t.label} aria-current={section === t.key ? 'page' : undefined} title={t.label}>
          <Icon name={t.icon} size={18} /><span className="tab-label">{t.label}</span>{dot(t.key) && section !== t.key && <span className="dot" />}
        </Link>
      ))}
    </>
  );
}

function SideNavItem({ to, icon, label, count, end }: { to: string; icon: string; label: string; count?: number; end?: boolean }) {
  return (
    <NavLink to={to} end={end} className={({ isActive }) => `side-item ${isActive ? 'active' : ''}`}>
      <Icon name={icon} size={18} /><span className="grow ellipsis">{label}</span>{!!count && <span className="count">{count}</span>}
    </NavLink>
  );
}

function SideGroups({ filter, rich }: { filter: string; rich: boolean }) {
  const { me, isUser } = useAuth(); const q = useGroups();
  const active = useMatch('/groups/:id/*')?.params.id;
  const list = (q.data ?? []).filter((g) => g.name.toLowerCase().includes(filter));
  return (
    <>
      <div className="side-label"><span className="grow">{rich ? 'Chats' : 'Groups'}</span></div>
      {q.isLoading && <div className="side-empty">Loading…</div>}
      {q.data && list.length === 0 && <div className="side-empty">{filter ? 'No groups match your search' : 'No groups yet'}</div>}
      {list.map((g) => (
        <Link key={g.id} to={`/groups/${g.id}`} className={`side-item ${rich ? 'rich' : ''} ${g.unreadCount ? 'unread' : ''} ${active === g.id ? 'active' : ''}`} aria-label={`${g.name}${g.unreadCount ? `, ${g.unreadCount} unread` : ''}`}>
          <GroupAvatar name={g.name} src={g.imageUrl} size={rich ? 28 : 20} ring={rich && g.unreadCount > 0} />
          <span className="grow" style={{ minWidth: 0 }}>
            <span className="name ellipsis" style={{ display: 'block' }}>{g.name}</span>
            {rich && <span className="sub ellipsis" style={{ display: 'block' }}>{preview(g, me?.id)}</span>}
          </span>
          {rich && !g.unreadCount && g.lastMessage && <span className="sub">{listStamp(g.lastMessage.createdAt)}</span>}
          <Badge n={g.unreadCount} />
        </Link>
      ))}
      {isUser && <Link to="/groups/new" className="side-item"><Icon name="plus" size={18} /><span>New group</span></Link>}
    </>
  );
}

function SideEvents({ filter }: { filter: string }) {
  const { isUser } = useAuth(); const q = useEvents(); const now = useNow();
  const active = useMatch('/events/:id')?.params.id;
  const list = (q.data ?? []).filter((e) => isUpcoming(e, now) && e.name.toLowerCase().includes(filter));
  return (
    <>
      <div className="side-label"><span className="grow">Upcoming</span></div>
      {q.isLoading && <div className="side-empty">Loading…</div>}
      {q.data && list.length === 0 && <div className="side-empty">{filter ? 'No events match your search' : 'No upcoming events'}</div>}
      {list.map((e) => (
        <Link key={e.id} to={`/events/${e.id}`} className={`side-item rich ${active === e.id ? 'active' : ''}`}>
          <Icon name={e.myRsvp === 'going' ? 'check' : 'calendar'} size={18} />
          <span className="grow" style={{ minWidth: 0 }}>
            <span className="name ellipsis" style={{ display: 'block' }}>{e.name}</span>
            <span className="sub ellipsis" style={{ display: 'block' }}>{when(e.startsAt)}</span>
          </span>
        </Link>
      ))}
      {isUser && <Link to="/events/new" className="side-item"><Icon name="plus" size={18} /><span>New event</span></Link>}
    </>
  );
}

function Sidebar({ section, counts }: { section: Section; counts: ReturnType<typeof useCounts> }) {
  const { me } = useAuth();
  const [q, setQ] = useState('');
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); search.current?.focus(); } };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, []);
  const filter = q.trim().toLowerCase();
  return (
    <aside className="sidebar" aria-label="Sidebar">
      <div className="side-top">
        <div className="workspace">
          <Link to="/" className="who"><Logo small /><span className="ellipsis">Gather</span></Link>
          <CreateMenu />
        </div>
        <label className="search">
          <Icon name="search" size={16} />
          <input ref={search} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setQ('')} placeholder={section === 'events' ? 'Search events' : 'Search groups'} aria-label="Search" />
          <span className="kbd">Ctrl K</span>
        </label>
        <nav className="tabs side-tabs" aria-label="Sections"><Tabs section={section} counts={counts} /></nav>
      </div>
      <div className="side-scroll"><div className="side-swap" key={section}>
        {section === 'home' && (
          <>
            <div style={{ height: 8 }} />
            <SideNavItem to="/tasks" icon="tasks" label="My tasks" count={counts.tasks} />
            <SideNavItem to="/notifications" icon="bell" label="Alerts" count={counts.alerts} />
            <SideNavItem to="/map" icon="map" label="Map" />
            <SideGroups filter={filter} rich={false} />
          </>
        )}
        {section === 'chats' && <SideGroups filter={filter} rich />}
        {section === 'events' && <SideEvents filter={filter} />}
      </div></div>
      <div className="side-foot">
        <NavLink to="/me" className={({ isActive }) => `side-item ${isActive ? 'active' : ''}`} aria-label="Profile">
          <Avatar name={me?.displayName ?? '?'} size={22} /><span className="grow ellipsis">{me?.displayName}</span>
        </NavLink>
        <NavLink to="/settings" className={({ isActive }) => `iconbtn ${isActive ? 'active' : ''}`} aria-label="Settings" title="Settings"><Icon name="settings" size={18} /></NavLink>
      </div>
    </aside>
  );
}

export function Shell() {
  const loc = useLocation();
  const top = TOP.includes(loc.pathname);
  const counts = useCounts();
  const section = sectionOf(loc.pathname);
  const mobileSection = loc.pathname === '/tasks' ? 'tasks' : loc.pathname === '/notifications' ? 'alerts' : section;
  return (
    <div className={`shell ${top ? 'top' : 'detail'}`}>
      <Sidebar section={section} counts={counts} />
      <main className="main"><Outlet /></main>
      {top && <nav className="tabbar" aria-label="Main"><Tabs section={mobileSection} counts={counts} all /></nav>}
    </div>
  );
}
