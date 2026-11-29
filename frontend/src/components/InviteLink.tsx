import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { errorText, useToast } from '../lib/toast';
import { Icon } from './Icon';
import { Button, Sheet } from './ui';

export const inviteUrl = (code: string) => `${window.location.origin}/g/${code}`;

/** Shareable group link: copy it, share it with any app, and (owners/admins) reset it. */
export function InviteLinkBox({ groupId, groupName, canReset }: { groupId: string; groupName: string; canReset: boolean }) {
  const qc = useQueryClient(); const toast = useToast();
  const q = useQuery({ queryKey: ['invite-link', groupId], queryFn: () => api.groups.inviteLink(groupId) });
  const [confirm, setConfirm] = useState(false); const [copied, setCopied] = useState(false);
  const reset = useMutation({
    mutationFn: () => api.groups.resetInviteLink(groupId),
    onSuccess: (code) => { qc.setQueryData(['invite-link', groupId], code); setConfirm(false); toast('New invite link created. The old one no longer works.'); },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const url = q.data ? inviteUrl(q.data) : '';
  const copy = async () => {
    const done = () => { setCopied(true); toast('Invite link copied'); setTimeout(() => setCopied(false), 1800); };
    try { await navigator.clipboard.writeText(url); return done(); } catch { /* blocked: fall back to selecting the field */ }
    const field = document.querySelector<HTMLInputElement>('input[aria-label="Invite link"]');
    field?.select();
    if (field && document.execCommand('copy')) return done();
    toast('Copy failed. The link is selected; copy it manually.', 'error');
  };
  const share = async () => {
    try { await navigator.share({ title: `Join ${groupName} on Gather`, text: `Join "${groupName}" on Gather`, url }); } catch { /* cancelled */ }
  };
  const canShare = typeof navigator !== 'undefined' && 'share' in navigator;
  return (
    <div className="invite-box" aria-label="Invite link">
      <div className="row" style={{ gap: 8 }}>
        <input className="input" readOnly value={q.isLoading ? 'Creating link…' : q.isError ? 'Could not load the link' : url} aria-label="Invite link" onFocus={(e) => e.currentTarget.select()} />
        <Button type="button" onClick={copy} disabled={!url} aria-label="Copy invite link">{copied ? <><Icon name="check" size={16} />Copied</> : <><Icon name="link" size={16} />Copy</>}</Button>
        {canShare && <Button type="button" variant="secondary" onClick={share} disabled={!url} aria-label="Share invite link"><Icon name="send" size={16} />Share</Button>}
      </div>
      <div className="row hint" style={{ marginTop: 6 }}>
        <span className="grow">Anyone with this link can join with just their name. No account needed.</span>
        {canReset && <button type="button" className="btn ghost small" onClick={() => setConfirm(true)}>Reset link</button>}
      </div>
      {confirm && (
        <Sheet title="Reset the invite link?" onClose={() => setConfirm(false)}>
          <p className="muted" style={{ marginBottom: 20 }}>The current link stops working straight away. People who already joined stay in the group.</p>
          <div className="row" style={{ justifyContent: 'flex-end' }}><Button variant="secondary" onClick={() => setConfirm(false)}>Keep link</Button><Button disabled={reset.isPending} onClick={() => reset.mutate()}>Reset link</Button></div>
        </Sheet>
      )}
    </div>
  );
}
