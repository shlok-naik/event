import { useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, type Location } from '../api';
import { useAuth } from '../lib/auth';
import { useGroup, useLocations, useMembers } from '../lib/queries';
import { errorText, useToast } from '../lib/toast';
import { Icon } from '../components/Icon';
import { Avatar, Button, Empty, ErrorState, Field, GroupAvatar, Loading, PageHead, SectionTitle, Sheet, Tag, TextInput, TopBar } from '../components/ui';
import { LocationPicker } from '../components/LocationPicker';
import { EmailChips } from '../components/EmailChips';
import { MapView, mapsLink } from '../components/MapView';

/** Shown instead of a form when a guest opens a registered-only screen. */
export function RegisteredOnly({ what }: { what: string }) {
  return (<><TopBar title={what} /><div className="page"><Empty icon="user" title="Registered accounts only" action={<Link className="btn" to="/me">Create an account</Link>}>Guests can chat, join events and claim tasks. Create an account to {what.toLowerCase()}. You'll keep everything you've joined.</Empty></div></>);
}

export function GroupNew() {
  const { isUser } = useAuth(); const nav = useNavigate(); const qc = useQueryClient(); const toast = useToast();
  const [name, setName] = useState(''); const [loc, setLoc] = useState<Location | null>(null); const [emails, setEmails] = useState<string[]>([]);
  const [image, setImage] = useState<File | null>(null); const [err, setErr] = useState<string | null>(null);
  const preview = useMemo(() => (image ? URL.createObjectURL(image) : null), [image]);
  const m = useMutation({
    mutationFn: () => api.groups.create({ name: name.trim(), location: loc, image, emails }),
    onSuccess: (g) => { qc.invalidateQueries({ queryKey: ['groups'] }); qc.invalidateQueries({ queryKey: ['locations'] }); toast(emails.length ? `Group created. ${emails.length} invitation${emails.length > 1 ? 's' : ''} sent` : 'Group created', 'success'); nav(`/groups/${g.id}`, { replace: true }); },
    onError: (e) => toast(errorText(e), 'error'),
  });
  if (!isUser) return <RegisteredOnly what="Create a group" />;
  const pick = (f?: File) => { if (!f) return; if (!/^image\/(png|jpe?g|webp)$/.test(f.type)) return setErr('Please choose a PNG, JPEG or WebP image'); if (f.size > 2 * 1024 * 1024) return setErr('Images must be under 2 MB'); setErr(null); setImage(f); };
  const submit = (e: FormEvent) => { e.preventDefault(); if (!name.trim()) return setErr('Give your group a name'); setErr(null); m.mutate(); };
  return (
    <>
      <TopBar title="New group" />
      <div className="page"><form className="container formpage" onSubmit={submit} noValidate>
        <PageHead title="New group" description="A group is a shared chat with its own events and tasks." />
        <div className="stack">
          <div className="row" style={{ gap: 16 }}>
            <label style={{ cursor: 'pointer', position: 'relative' }} aria-label="Choose group image">
              <GroupAvatar name={name || 'G'} src={preview} size={64} />
              <span className="avatar" style={{ position: 'absolute', right: -6, bottom: -6, width: 26, height: 26, background: 'var(--bg)', color: 'var(--text-2)', boxShadow: '0 0 0 1px var(--line-strong)' }}><Icon name="camera" size={14} /></span>
              <input type="file" accept="image/png,image/jpeg,image/webp" className="sr" onChange={(e) => pick(e.target.files?.[0])} />
            </label>
            <div className="grow"><Field label="Group name" error={err}>{(id, bad) => <TextInput id={id} value={name} onChange={(e) => setName(e.target.value)} maxLength={100} invalid={bad} autoFocus placeholder="e.g. Climbing crew" />}</Field></div>
          </div>
          <Field label="Where is the group based?" hint="Optional. Only members can see it on the map.">{(id) => <LocationPicker id={id} value={loc} onChange={setLoc} />}</Field>
          <Field label="Invite people by email" hint="Add several addresses. Each person gets a link and can join without signing up.">{(id) => <EmailChips id={id} value={emails} onChange={setEmails} />}</Field>
          <div className="form-actions"><Button type="button" variant="ghost" onClick={() => nav(-1)}>Cancel</Button><Button type="submit" disabled={m.isPending}>{m.isPending ? 'Creating…' : emails.length ? `Create group and invite ${emails.length}` : 'Create group'}</Button></div>
        </div>
      </form></div>
    </>
  );
}

export function GroupInfo() {
  const { id = '' } = useParams(); const nav = useNavigate(); const { me } = useAuth(); const qc = useQueryClient(); const toast = useToast();
  const g = useGroup(id); const members = useMembers(id);
  const [emails, setEmails] = useState<string[]>([]); const [leave, setLeave] = useState(false);
  const invite = useMutation({
    mutationFn: () => api.groups.invite(id, emails),
    onSuccess: (r) => { toast(`Invitation${r.length > 1 ? 's' : ''} sent to ${r.filter((x) => x.result === 'sent').length || r.length}`, 'success'); setEmails([]); qc.invalidateQueries({ queryKey: ['members', id] }); },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const leaveM = useMutation({
    mutationFn: () => api.groups.leave(id, me!.id),
    onSuccess: () => { qc.invalidateQueries(); toast('You left the group'); nav('/', { replace: true }); },
    onError: (e) => toast(errorText(e), 'error'),
  });
  if (g.isLoading) return <><TopBar title="Group info" /><Loading /></>;
  if (g.isError) return <><TopBar title="Group info" /><ErrorState error={g.error} onRetry={() => g.refetch()} /></>;
  const grp = g.data!; const admin = grp.myRole !== 'member';
  return (
    <>
      <TopBar title={grp.name} subtitle="Group info" back={`/groups/${id}`} />
      <div className="page"><div className="container">
        <div className="row" style={{ gap: 16, paddingTop: 32 }}><GroupAvatar name={grp.name} src={grp.imageUrl} size={56} />
          <div className="grow"><h1 style={{ fontSize: 30, fontWeight: 700, letterSpacing: '-.02em', lineHeight: 1.2 }}>{grp.name}</h1><p className="muted">{grp.memberCount === 1 ? '1 member' : `${grp.memberCount} members`}</p></div>
          <Link className="btn secondary" to={`/groups/${id}`}><Icon name="chat" size={16} />Open chat</Link>
        </div>
        {grp.location && (
          <section className="section" aria-label="Group location">
            <SectionTitle>Location</SectionTitle>
            <p style={{ marginBottom: 8 }}>{grp.location.name ?? 'Location'}{grp.location.address && <span className="muted"> · {grp.location.address}</span>}</p>
            <MapView height={180} markers={[{ id: grp.id, lat: grp.location.lat, lng: grp.location.lng, label: grp.name }]} label="Group map" />
            <a className="small link" style={{ display: 'inline-block', marginTop: 6 }} href={mapsLink(grp.location.lat, grp.location.lng)} target="_blank" rel="noreferrer">Open in Google Maps</a>
          </section>
        )}
        <section className="section" aria-labelledby="mem">
          <SectionTitle id="mem">Members</SectionTitle>
          {members.isLoading ? <Loading rows={3} /> : members.isError ? <ErrorState error={members.error} onRetry={() => members.refetch()} /> : (
            <div className="box list">
              {members.data!.map((m) => (
                <div className="item" key={m.id} data-testid="member">
                  <Avatar name={m.displayName} size={28} />
                  <div className="grow"><div className="ellipsis">{m.displayName}{m.id === me?.id && <span className="muted"> (you)</span>}</div>{m.email && <div className="small muted ellipsis">{m.email}</div>}</div>
                  {m.kind === 'guest' && <Tag>Guest</Tag>}{m.role !== 'member' && <Tag tone="brand">{m.role}</Tag>}
                </div>
              ))}
            </div>
          )}
        </section>
        {admin && (
          <section className="section stack" aria-label="Invite people">
            <Field label="Invite more people" hint="Enter email addresses. Each person gets a personal join link.">{(i) => <EmailChips id={i} value={emails} onChange={setEmails} />}</Field>
            <div><Button disabled={!emails.length || invite.isPending} onClick={() => invite.mutate()}>{invite.isPending ? 'Sending…' : `Send ${emails.length || ''} invitation${emails.length === 1 ? '' : 's'}`}</Button></div>
          </section>
        )}
        {grp.myRole !== 'owner' && <><hr className="divider" /><Button variant="danger" onClick={() => setLeave(true)}>Leave group</Button></>}
      </div></div>
      {leave && <Sheet title="Leave this group?" onClose={() => setLeave(false)}><p className="muted" style={{ marginBottom: 16 }}>You'll stop seeing its chat and events, and your RSVPs and task claims for its events are released.</p>
        <div className="row" style={{ justifyContent: 'flex-end' }}><Button variant="secondary" onClick={() => setLeave(false)}>Stay</Button><Button variant="danger" className="solid" disabled={leaveM.isPending} onClick={() => leaveM.mutate()}>Leave group</Button></div></Sheet>}
    </>
  );
}

export function MapPage() {
  const nav = useNavigate(); const q = useLocations();
  const markers = (q.data ?? []).map((l) => ({ id: l.groupId, lat: l.location.lat, lng: l.location.lng, label: l.name }));
  return (
    <>
      <TopBar back={false} title="Map" />
      <div className="page"><div className="container">
        <PageHead title="Map" description="Where your groups are based. Only members can see a group's location." />
        {q.isLoading ? <Loading rows={3} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : markers.length === 0 ? (
          <Empty icon="map" title="No group locations yet">Groups you belong to appear here once a location is set.</Empty>
        ) : (
          <div className="stack">
            <MapView markers={markers} height={360} onSelect={(id) => nav(`/groups/${id}`)} label="Map of your groups" />
            <div className="rows">
              {q.data!.map((l) => (
                <Link key={l.groupId} to={`/groups/${l.groupId}`} className="rowlink"><GroupAvatar name={l.name} src={l.imageUrl} size={28} />
                  <div className="grow"><div className="ellipsis">{l.name}</div><div className="small muted ellipsis">{l.location.name ?? l.location.address}</div></div><Icon name="chevron" size={16} /></Link>
              ))}
            </div>
          </div>
        )}
      </div></div>
    </>
  );
}
