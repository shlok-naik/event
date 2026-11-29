import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type Message } from '../api';
import { useAuth } from '../lib/auth';
import { useGroup, usePinned } from '../lib/queries';
import { useNow } from '../lib/hooks';
import { isGone } from '../lib/lifecycle';
import { dayLabel, plural, timeOf } from '../lib/format';
import { errorText, useToast } from '../lib/toast';
import { Icon } from '../components/Icon';
import { Avatar, Button, Empty, ErrorState, IconButton, Loading, TopBar } from '../components/ui';
import { EventMessage, PinnedCard } from '../components/EventBits';

type MsgData = { messages: Message[]; hasMore: boolean };
const GROUP_GAP = 5 * 60_000;   // consecutive messages from one sender within 5 min share a header

export function Chat() {
  const { id = '' } = useParams();
  const nav = useNavigate(); const qc = useQueryClient(); const toast = useToast(); const { me, isUser } = useAuth();
  const group = useGroup(id);
  const msgs = useQuery({ queryKey: ['messages', id], queryFn: () => api.groups.messages(id) });
  const pinned = usePinned(id);
  const now = useNow();
  const [text, setText] = useState(''); const [older, setOlder] = useState(false);
  const scroller = useRef<HTMLDivElement>(null); const stick = useRef(true); const ta = useRef<HTMLTextAreaElement>(null);
  const seen = useRef<{ group: string; ids: Set<string> } | null>(null);   // ids on screen when this chat opened (or loaded as older pages)

  const send = useMutation({
    mutationFn: (body: string) => api.groups.send(id, body),
    onSuccess: (m) => { qc.setQueryData<MsgData>(['messages', id], (d) => d && (d.messages.some((x) => x.id === m.id) ? d : { ...d, messages: [...d.messages, m] })); qc.invalidateQueries({ queryKey: ['groups'] }); stick.current = true; },
    onError: (e, body) => { toast(errorText(e), 'error'); setText(body); },
  });
  const submit = () => { const b = text.trim(); if (!b || send.isPending) return; setText(''); send.mutate(b); ta.current?.focus(); };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } };
  useEffect(() => { if (ta.current) { ta.current.style.height = 'auto'; ta.current.style.height = Math.min(ta.current.scrollHeight, 140) + 'px'; } }, [text]);

  // read receipts: mark the group read whenever new messages arrive while open
  const lastId = msgs.data?.messages.at(-1)?.id;
  useEffect(() => { if (lastId) api.groups.markRead(id, lastId).then(() => qc.invalidateQueries({ queryKey: ['groups'] })).catch(() => {}); }, [id, lastId, qc]);

  const list = useMemo(() => (msgs.data?.messages ?? []).filter((m) => !(m.type === 'event' && (!m.event || isGone(m.event, now)))), [msgs.data, now]);
  if (msgs.data && seen.current?.group !== id) seen.current = { group: id, ids: new Set(msgs.data.messages.map((m) => String(m.id))) };
  const isNew = (m: Message) => seen.current?.group === id && !seen.current.ids.has(String(m.id));
  useLayoutEffect(() => { const el = scroller.current; if (el && stick.current) el.scrollTop = el.scrollHeight; }, [list.length, pinned.data?.length]);
  const onScroll = () => { const el = scroller.current!; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120; };

  const loadOlder = async () => {
    const first = msgs.data?.messages[0]; if (!first) return; setOlder(true);
    try { const r = await api.groups.messages(id, first.id); r.messages.forEach((m) => seen.current?.ids.add(String(m.id))); qc.setQueryData<MsgData>(['messages', id], (d) => d && { hasMore: r.hasMore, messages: [...r.messages, ...d.messages] }); stick.current = false; }
    catch (e) { toast(errorText(e), 'error'); } finally { setOlder(false); }
  };

  if (group.isError) return <><TopBar title="Group" /><ErrorState error={group.error} onRetry={() => group.refetch()} /><div className="center"><Button variant="secondary" onClick={() => nav('/chats')}>Back to chats</Button></div></>;
  const g = group.data;
  const pins = (pinned.data ?? []).filter((e) => !isGone(e, now) && Date.parse(e.endsAt ?? e.startsAt) + (e.endsAt ? 0 : 3 * 3_600_000) > now);

  return (
    <>
      <TopBar
        back="/chats" title={g?.name ?? '…'} subtitle={g ? plural(g.memberCount, 'member') : undefined} onTitleClick={() => nav(`/groups/${id}/info`)}
        right={<>{isUser && <Link className="iconbtn" to={`/events/new?groupId=${id}`} aria-label="New event in this group" title="New event"><Icon name="calendar" size={18} /></Link>}<IconButton icon="users" label="Group info" onClick={() => nav(`/groups/${id}/info`)} /></>}
      />
      <div className="chat">
        {pins.length > 0 && (
          <section className="pinned-strip" aria-label="Pinned upcoming events" data-testid="pinned">
            <div className="inner">
              <div className="lbl"><Icon name="pin" size={13} /> Pinned events</div>
              <div className="evscroll">{pins.map((e) => <PinnedCard key={e.id} event={e} />)}</div>
            </div>
          </section>
        )}
        <div className="chat-scroll" ref={scroller} onScroll={onScroll} role="log" aria-live="polite" aria-label="Messages">
          <div className="chat-inner">
            {msgs.isLoading && <Loading rows={5} />}
            {msgs.isError && <ErrorState error={msgs.error} onRetry={() => msgs.refetch()} />}
            {msgs.data?.hasMore && <Button small variant="secondary" style={{ alignSelf: 'center' }} onClick={loadOlder} disabled={older}>{older ? 'Loading…' : 'Load earlier messages'}</Button>}
            {msgs.data && list.length === 0 && <Empty icon="chat" title="No messages yet">This is the start of the conversation. Messages and events appear here.</Empty>}
            {list.map((m, i) => {
              const prev = list[i - 1];
              const newDay = !prev || new Date(prev.createdAt).toDateString() !== new Date(m.createdAt).toDateString();
              const mine = m.sender?.id === me?.id;
              const first = m.type === 'text' && (newDay || prev?.type !== 'text' || prev?.sender?.id !== m.sender?.id || Date.parse(m.createdAt) - Date.parse(prev.createdAt) > GROUP_GAP);
              return (
                <Fragment key={m.id}>
                  {newDay && <div className="day-sep">{dayLabel(m.createdAt)}</div>}
                  {m.type === 'system' ? <div className={`sys ${isNew(m) ? 'new' : ''}`}>{m.body}</div>
                    : m.type === 'event' && m.event ? <EventMessage event={m.event} fresh={isNew(m)} />
                    : (
                      <div className={`msg ${first ? 'first' : ''} ${isNew(m) ? 'new' : ''}`}>
                        <div className="gutter">{first ? <Avatar name={m.sender?.displayName ?? '?'} size={32} /> : <span className="ts">{timeOf(m.createdAt)}</span>}</div>
                        <div style={{ minWidth: 0 }}>
                          {first && <div className="who"><b>{mine ? 'You' : m.sender?.displayName}</b>{m.sender?.kind === 'guest' && <span className="tiny">Guest</span>}<span className="tiny">{timeOf(m.createdAt)}</span></div>}
                          <div className="txt">{m.body}</div>
                        </div>
                      </div>
                    )}
                </Fragment>
              );
            })}
          </div>
        </div>
        <form className="composer" onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <div className="composer-box">
            <textarea ref={ta} rows={1} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKey} placeholder={g ? `Message ${g.name}` : 'Message'} aria-label="Message" maxLength={4000} />
            <button className="sendbtn" type="submit" aria-label="Send" disabled={!text.trim() || send.isPending}><Icon name="send" size={16} /></button>
          </div>
        </form>
      </div>
    </>
  );
}
