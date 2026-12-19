'use client';

import { useCallback, useEffect, useState } from 'react';

type PushState = 'checking' | 'unsupported' | 'needs-install' | 'blocked' | 'off' | 'on';

const VAPID_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? '';

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function isIOS(): boolean {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function isStandalone(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function pushSupported(): boolean {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

async function getRegistration(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration('/');
  if (existing) return existing;
  await navigator.serviceWorker.register('/sw.js');
  return navigator.serviceWorker.ready;
}

async function saveSubscription(sub: PushSubscription) {
  const res = await fetch('/api/push/subscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(sub.toJSON()),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || 'We could not save this device.');
  }
}

export default function RemindersPanel({ email }: { email: string }) {
  const [state, setState] = useState<PushState>('checking');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const check = useCallback(async () => {
    if (!VAPID_KEY) return setState('unsupported');
    if (isIOS() && !isStandalone()) return setState('needs-install');
    if (!pushSupported()) return setState('unsupported');
    if (Notification.permission === 'denied') return setState('blocked');
    try {
      const reg = await navigator.serviceWorker.getRegistration('/');
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      if (sub && Notification.permission === 'granted') {
        setState('on');
        saveSubscription(sub).catch(() => {}); // keep the server copy up to date
      } else {
        setState('off');
      }
    } catch {
      setState('off');
    }
  }, []);

  useEffect(() => {
    check();
  }, [check]);

  async function turnOn() {
    setBusy(true);
    setMessage(null);
    try {
      // iPhone needs the permission request to come straight from the tap.
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setState(permission === 'denied' ? 'blocked' : 'off');
        return;
      }
      const reg = await getRegistration();
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(VAPID_KEY) }));
      await saveSubscription(sub);
      setState('on');
      setMessage('Notifications are on for this device.');
    } catch (e) {
      setMessage((e as Error).message || 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function turnOff() {
    setBusy(true);
    setMessage(null);
    try {
      const reg = await navigator.serviceWorker.getRegistration('/');
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      if (sub) {
        await fetch('/api/push/subscribe', {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ endpoint: sub.endpoint }),
        });
        await sub.unsubscribe();
      }
      setState('off');
      setMessage('Notifications are off for this device.');
    } finally {
      setBusy(false);
    }
  }

  async function sendTest() {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch('/api/push/test', { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'The test did not send.');
      setMessage(
        data.sent > 0
          ? `Test sent to ${data.sent} ${data.sent === 1 ? 'device' : 'devices'}. It should arrive in a few seconds.`
          : 'The test did not reach any device. Turn notifications off and on again.',
      );
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="reminders" aria-label="Reminders">
      <div>
        <h3>Email reminders</h3>
        <p>
          Sent to <strong style={{ color: 'var(--text)' }}>{email}</strong> 60, 30 and 7 days before each EICR, gas
          safety certificate or EPC expires, and on the day. Also before a tenancy end date, if you set one.
        </p>
      </div>

      <div>
        <h3>Notifications on this device</h3>

        {state === 'checking' && <p>Checking…</p>}

        {state === 'on' && (
          <>
            <p>
              <span className="state on">On</span> You will get the same reminders here.
            </p>
            <div className="actions">
              <button className="btn small" onClick={sendTest} disabled={busy}>
                Send a test
              </button>
              <button className="btn ghost small" onClick={turnOff} disabled={busy}>
                Turn off
              </button>
            </div>
          </>
        )}

        {state === 'off' && (
          <>
            <p>
              <span className="state">Off</span> Get a notification on this device as well as an email.
            </p>
            <div className="actions">
              <button className="btn brand small" onClick={turnOn} disabled={busy}>
                {busy ? 'Turning on…' : 'Turn on notifications'}
              </button>
            </div>
          </>
        )}

        {state === 'needs-install' && (
          <>
            <p>On iPhone, notifications work only from the Home Screen app:</p>
            <ol>
              <li>Tap the Share button in Safari.</li>
              <li>Tap Add to Home Screen, then Add.</li>
              <li>Open EICR Tracker from the new icon and come back here.</li>
            </ol>
          </>
        )}

        {state === 'blocked' && (
          <p>
            Notifications are blocked for this app. To allow them, open your phone&apos;s Settings, find EICR
            Tracker (or your browser) under Notifications, and turn them on.
          </p>
        )}

        {state === 'unsupported' && (
          <p>This browser cannot show notifications. On iPhone, use iOS 16.4 or later and open the app from the Home Screen.</p>
        )}

        {message && (
          <p style={{ marginTop: 10, color: 'var(--text)' }} role="status">
            {message}
          </p>
        )}
      </div>
    </section>
  );
}
