import { useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, type Notification, type NotificationPreferences } from '../api';
import { useAuth } from '../lib/auth';
import { useMyTasks, useNotifications, usePrefs } from '../lib/queries';
import { useNow } from '../lib/hooks';
import { errorText, useToast } from '../lib/toast';
import { listStamp, relative, when } from '../lib/format';
import { Icon } from '../components/Icon';
import { TaskRow } from '../components/TaskRow';
import { Avatar, Button, Empty, ErrorState, Field, Loading, PageHead, SectionTitle, Tag, TextInput, Toggle, TopBar } from '../components/ui';
import { useNavigate } from 'react-router-dom';
import { ApiError } from '../api';

export function Tasks() {
  const q = useMyTasks(); const now = useNow();
  const byEvent = useMemo(() => {
    const m = new Map<string, { event: NonNullable<typeof q.data>[number]['event']; tasks: NonNullable<typeof q.data> }>();
    for (const t of q.data ?? []) { const g = m.get(t.event.id) ?? { event: t.event, tasks: [] }; g.tasks.push(t); m.set(t.event.id, g); }
    return [...m.values()].sort((a, b) => a.event.startsAt.localeCompare(b.event.startsAt));
  }, [q.data, now]);
  return (
    <>
      <TopBar back={false} title="My tasks" />
      <div className="page"><div className="container">
        <PageHead title="My tasks" description={q.data ? (q.data.length ? `${q.data.length} to do, grouped by event.` : undefined) : undefined} />
        {q.isLoading ? <Loading rows={4} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : byEvent.length === 0 ? (
          <Empty icon="tasks" title="You're all caught up">Tasks you claim for upcoming events show up here with their deadlines.</Empty>
        ) : byEvent.map(({ event, tasks }) => {
          const soon = Date.parse(event.startsAt) - now < 24 * 3_600_000;
          return (
            <section key={event.id} className="section" aria-label={event.name}>
              <Link to={`/events/${event.id}`} className="row" style={{ marginBottom: 4 }}>
                <div className="grow"><div className="strong">{event.name}</div><div className="small muted">Due before {when(event.startsAt)}</div></div>
                <Tag tone={soon ? 'warn' : undefined}>{Date.parse(event.startsAt) > now ? relative(event.startsAt, now) : 'Happening now'}</Tag>
              </Link>
              {tasks.map((t) => <TaskRow key={t.id} task={t} />)}
            </section>
          );
        })}
      </div></div>
    </>
  );
}

const ICON: Record<Notification['type'], string> = { group_invite: 'users', new_event: 'calendar', event_reminder: 'clock', task_reminder: 'tasks', event_updated: 'sync', event_cancelled: 'close', event_min_met: 'check', smart_reminder: 'bell' };

export function Notifications() {
  const nav = useNavigate(); const qc = useQueryClient();
  const q = useNotifications();
  const read = useMutation({ mutationFn: (id: string) => api.notifications.markRead(id), onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }) });
  const all = useMutation({ mutationFn: api.notifications.markAllRead, onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }) });
  const open = (n: Notification) => { if (!n.readAt) read.mutate(n.id); if (n.eventId) nav(`/events/${n.eventId}`); else if (n.groupId) nav(`/groups/${n.groupId}`); };
  return (
    <>
      <TopBar back={false} title="Alerts" />
      <div className="page">
        <div className="container">
          <PageHead title="Alerts" actions={<>{(q.data?.unreadCount ?? 0) > 0 && <Button small variant="secondary" onClick={() => all.mutate()}>Mark all read</Button>}<Link to="/settings" className="btn small ghost"><Icon name="settings" size={16} />Reminder settings</Link></>} />
          {(q.isLoading ? <Loading rows={4} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.data!.notifications.length === 0 ? (
            <Empty icon="bell" title="No notifications yet">Reminders, event updates and invitations will appear here.</Empty>
          ) : (
            <div className="rows">
              {q.data!.notifications.map((n) => (
                <button key={n.id} className={`rowlink ${n.readAt ? '' : 'unread'}`} onClick={() => open(n)} style={{ alignItems: 'flex-start' }}>
                  <span className="muted" style={{ marginTop: 1 }}><Icon name={ICON[n.type] ?? 'bell'} size={18} /></span>
                  <div className="grow"><div className="ttl">{n.title}</div><div className="small muted">{n.body}</div></div>
                  <span className="tiny faint" style={{ whiteSpace: 'nowrap' }}>{listStamp(n.createdAt)}</span>
                  {!n.readAt && <span className="unread-dot" aria-label="Unread" style={{ marginTop: 6 }} />}
                </button>
              ))}
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

const ROWS: { key: Exclude<keyof NotificationPreferences, 'reminderLeadHours'>; title: string; desc: string; beta?: boolean }[] = [
  { key: 'eventReminders', title: 'Event reminders', desc: 'A nudge before events you joined (choose how early below)' },
  { key: 'taskReminders', title: 'Task reminders', desc: 'Reminders for tasks you claimed but haven’t finished' },
  { key: 'smartReminders', title: 'Smart reminders', beta: true, desc: 'Reminders that adapt: more frequent as the event gets closer while you still have unfinished tasks, and a nudge when tasks still need a volunteer. Silent once you’re done.' },
  { key: 'newEvents', title: 'New events', desc: 'When someone sends an event to your group' },
  { key: 'eventChanges', title: 'Event changes', desc: 'Time or place changes, cancellations and "enough people joined"' },
  { key: 'groupInvites', title: 'Group invitations', desc: 'When you’re invited to a group' },
];

function Settings() {
  const q = usePrefs(); const qc = useQueryClient(); const toast = useToast();
  const m = useMutation({
    mutationFn: (p: Partial<NotificationPreferences>) => api.notifications.setPrefs(p),
    onMutate: (p) => { void qc.cancelQueries({ queryKey: ['prefs'] }); const prev = qc.getQueryData<NotificationPreferences>(['prefs']); qc.setQueryData<NotificationPreferences>(['prefs'], (d) => d && { ...d, ...p }); return { prev }; },
    onError: (e, _p, ctx) => { qc.setQueryData(['prefs'], ctx?.prev); toast(errorText(e), 'error'); },
    onSettled: () => qc.invalidateQueries({ queryKey: ['prefs'] }),
  });
  if (q.isLoading) return <Loading rows={5} />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const p = q.data!;
  return (
    <div className="stack">
      <div className="box">
        <div className="pref"><Icon name="bell" size={18} /><div className="grow"><div className="strong">Push notifications</div><div className="small muted">On your phone or browser</div></div><Toggle label="Push notifications" checked={p.pushEnabled} onChange={(v) => m.mutate({ pushEnabled: v })} /></div>
        <div className="pref" style={{ borderTop: '1px solid var(--line)' }}><Icon name="mail" size={18} /><div className="grow"><div className="strong">Email reminders</div><div className="small muted">Reminders and changes by email</div></div><Toggle label="Email reminders" checked={p.emailEnabled} onChange={(v) => m.mutate({ emailEnabled: v })} /></div>
      </div>
      <div className="box">
        {ROWS.map((r, i) => (
          <div key={r.key} className="pref" style={i ? { borderTop: '1px solid var(--line)' } : undefined}>
            <div className="grow"><div className="strong">{r.title} {r.beta && <Tag tone="brand">Beta</Tag>}</div><div className="small muted">{r.desc}</div></div>
            <Toggle label={r.title} checked={p[r.key]} onChange={(v) => m.mutate({ [r.key]: v })} />
          </div>
        ))}
      </div>
      <div className="box pref">
        <div className="grow"><label htmlFor="lead" className="strong">Remind me before events</label><div className="small muted">How early the "coming up" reminder arrives</div></div>
        <select id="lead" className="select" style={{ width: 'auto' }} value={p.reminderLeadHours} onChange={(e) => m.mutate({ reminderLeadHours: Number(e.target.value) })}>
          {[1, 3, 6, 12, 24, 48, 72].concat(p.reminderLeadHours && ![1, 3, 6, 12, 24, 48, 72].includes(p.reminderLeadHours) ? [p.reminderLeadHours] : []).sort((a, b) => a - b).map((h) => <option key={h} value={h}>{h < 24 ? `${h} hour${h > 1 ? 's' : ''}` : `${h / 24 >= 1 && h % 24 === 0 ? `${h / 24} day${h > 24 ? 's' : ''}` : `${h} hours`}`}</option>)}
        </select>
      </div>
      <p className="hint">Smart reminders are in beta. Tell us if they feel too chatty or not helpful enough.</p>
    </div>
  );
}

export function Profile() {
  const { me, isGuest, signIn, signOut } = useAuth(); const toast = useToast(); const qc = useQueryClient();
  const [f, setF] = useState({ displayName: me?.displayName ?? '', email: me?.email ?? '', password: '' }); const [errs, setErrs] = useState<Record<string, string>>({}); const [busy, setBusy] = useState(false);
  if (!me) return null;
  const upgrade = async (e: FormEvent) => {
    e.preventDefault(); const er: Record<string, string> = {};
    if (!f.displayName.trim()) er.displayName = 'Tell us your name';
    if (f.password.length < 8) er.password = 'Use at least 8 characters';
    if (!me.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) er.email = 'Enter a valid email address';
    setErrs(er); if (Object.keys(er).length) return; setBusy(true);
    try { const r = await api.auth.upgrade({ password: f.password, displayName: f.displayName.trim(), ...(me.email ? {} : { email: f.email.trim() }) }); signIn(r); qc.invalidateQueries(); toast('Account created – all your groups and tasks are still here', 'success'); }
    catch (x) { setErrs({ form: errorText(x) }); } finally { setBusy(false); }
  };
  return (
    <>
      <TopBar back={false} title="Profile" />
      <div className="page"><div className="container stack" style={{ gap: 24 }}>
        <div className="row" style={{ gap: 16, paddingTop: 32 }}><Avatar name={me.displayName} size={56} /><div className="grow"><h1 style={{ fontSize: 30, fontWeight: 700, letterSpacing: '-.02em', lineHeight: 1.2 }}>{me.displayName}</h1><div className="muted">{me.email ?? ''}</div></div><Tag tone={isGuest ? 'warn' : 'brand'}>{isGuest ? 'Guest' : 'Member'}</Tag></div>
        {isGuest && (
          <form className="box pad stack" onSubmit={upgrade} noValidate aria-label="Create an account">
            <div><h2 style={{ fontSize: 16 }}>Create an account</h2><p className="small muted">Keep your groups, RSVPs and tasks, and start creating groups and events. Nothing you've done as a guest is lost.</p></div>
            {errs.form && <div className="banner" role="alert">{errs.form}</div>}
            <Field label="Your name" error={errs.displayName}>{(id, bad) => <TextInput id={id} value={f.displayName} invalid={bad} onChange={(e) => setF({ ...f, displayName: e.target.value })} />}</Field>
            {me.email
              ? <Field label="Email" hint="The address you were invited with">{(id) => <TextInput id={id} type="email" value={f.email} readOnly disabled />}</Field>
              : <Field label="Email" error={errs.email} hint="You'll use this to log in">{(id, bad) => <TextInput id={id} type="email" autoComplete="email" value={f.email} invalid={bad} onChange={(e) => setF({ ...f, email: e.target.value })} />}</Field>}
            <Field label="Choose a password" error={errs.password} hint="At least 8 characters">{(id, bad) => <TextInput id={id} type="password" autoComplete="new-password" value={f.password} invalid={bad} onChange={(e) => setF({ ...f, password: e.target.value })} />}</Field>
            <Button type="submit" disabled={busy}>{busy ? 'Creating…' : 'Create account'}</Button>
          </form>
        )}
        <div className="box list mobile-only">
          <Link className="item" to="/settings"><Icon name="settings" size={18} /><span className="grow">Settings</span><Icon name="chevron" size={16} /></Link>
        </div>
        <div><Button variant="secondary" onClick={() => signOut()}><Icon name="logout" size={16} />Sign out</Button></div>
      </div></div>
    </>
  );
}

/** Optional extras: interface previews only – the connections themselves are not wired to a backend yet. */
export function Integrations() {
  const [on, setOn] = useState<Record<string, boolean>>({});
  const toast = useToast();
  const items = [
    { k: 'cal', icon: 'calendar', title: 'Calendar sync', desc: 'Add events you join to Google, Apple or Outlook calendar.' },
    { k: 'todo', icon: 'tasks', title: 'To-do list sync', desc: 'Send your claimed tasks to Google Tasks, Microsoft To Do or Reminders.' },
    { k: 'wa', icon: 'chat', title: 'WhatsApp', desc: 'Share events to WhatsApp and get reminders there.' },
    { k: 'msg', icon: 'mail', title: 'Messages', desc: 'Share events by text message and get reminders by SMS.' },
  ];
  return (
    <>
      <TopBar title="Connections" />
      <div className="page"><div className="container stack">
        <PageHead title="Connections" description="Previews of upcoming integrations. Nothing is connected yet." />
        <div className="box list">
        {items.map((i) => (
          <div key={i.k} className="pref"><Icon name={i.icon} size={18} />
            <div className="grow"><div className="strong">{i.title}</div><div className="small muted">{i.desc}</div></div>
            <Toggle label={i.title} checked={!!on[i.k]} onChange={(v) => { setOn({ ...on, [i.k]: v }); toast(v ? `${i.title} is coming soon. We'll let you know.` : `${i.title} off`); }} /></div>
        ))}
        </div>
      </div></div>
    </>
  );
}

/** Everything configurable in one place: notifications, reminders and connections. */
export function SettingsPage() {
  return (
    <>
      <TopBar back={false} title="Settings" />
      <div className="page"><div className="container">
        <PageHead title="Settings" />
        <section aria-labelledby="st-n">
          <SectionTitle id="st-n">Notifications & reminders</SectionTitle>
          <Settings />
        </section>
        <section className="section" aria-labelledby="st-c">
          <SectionTitle id="st-c">Connections</SectionTitle>
          <div className="box list">
            <Link className="item" to="/integrations"><Icon name="sync" size={18} /><span className="grow">Calendar, to-dos & messaging</span><Tag>Preview</Tag><Icon name="chevron" size={16} /></Link>
          </div>
        </section>
      </div></div>
    </>
  );
}
