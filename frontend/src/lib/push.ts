import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';

/** Web Push (browser notifications). The service worker lives at /sw.js; the server side is notification-service. */
const VAPID = (import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined) || '';

export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
/** iOS only allows web push for apps added to the Home Screen. */
export const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
export const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;

const keyBytes = (b64: string) => { const p = '='.repeat((4 - (b64.length % 4)) % 4); const raw = atob((b64 + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(raw, (c) => c.charCodeAt(0)); };

async function registration() {
  const existing = await navigator.serviceWorker.getRegistration('/sw.js');
  return existing ?? navigator.serviceWorker.register('/sw.js');
}

/** Permissions API first (most reliable), falling back to Notification.permission. */
async function permission(): Promise<NotificationPermission> {
  try { const s = (await navigator.permissions.query({ name: 'notifications' as PermissionName })).state; return s === 'prompt' ? 'default' : s; } catch { return Notification.permission; }
}

export type PushState = 'unsupported' | 'needs-install' | 'denied' | 'off' | 'on';

export function usePush() {
  const [state, setState] = useState<PushState>('off');
  const [busy, setBusy] = useState(false);
  const refresh = useCallback(async () => {
    if (!pushSupported()) { setState(isIOS() && !isStandalone() ? 'needs-install' : 'unsupported'); return; }
    const perm = await permission();
    if (perm === 'denied') return setState('denied');
    if (perm !== 'granted') return setState('off');
    const reg = await navigator.serviceWorker.getRegistration('/sw.js');
    const sub = await reg?.pushManager.getSubscription();
    setState(sub || !VAPID ? 'on' : 'off');
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  /** Ask permission, subscribe this browser and register it with the backend. Returns a user-facing note about partial success. */
  const enable = async (): Promise<string | null> => {
    setBusy(true);
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') { await refresh(); return null; }
      const reg = await registration(); await navigator.serviceWorker.ready;
      if (!VAPID) return 'Browser notifications are allowed on this device. Server push needs VITE_VAPID_PUBLIC_KEY to be set.';
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID) }));
      try { await api.devices?.register(sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } }); }
      catch { return "Allowed on this device, but the server couldn't register it yet (the backend's /devices endpoint is not available)."; }
      return null;
    } finally { setBusy(false); await refresh(); }
  };

  const disable = async () => {
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration('/sw.js'); const sub = await reg?.pushManager.getSubscription();
      if (sub) { try { await api.devices?.unregister(sub.endpoint); } catch { /* server may not know it */ } await sub.unsubscribe(); }
    } finally { setBusy(false); await refresh(); }
  };

  /** Local test: shows a notification through the service worker without involving any server. */
  const test = async () => {
    const reg = await registration(); await navigator.serviceWorker.ready;
    await reg.showNotification('Coming up: Bouldering night', { body: 'Starts in 24 hours at Mile End Climbing Wall', tag: 'test', icon: '/icon.svg', data: { url: '/' } });
  };
  return { state, busy, enable, disable, test, serverReady: !!VAPID };
}
