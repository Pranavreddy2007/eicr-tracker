import * as webpush from 'web-push';

export type StoredSubscription = { endpoint: string; p256dh: string; auth: string };
export type PushPayload = { title: string; body: string; url?: string; tag?: string };

let configured = false;

export function pushConfigured(): boolean {
  return !!(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
}

function configure() {
  if (configured) return;
  if (!pushConfigured()) throw new Error('VAPID keys are not set');
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT || 'mailto:admin@example.com',
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!,
    process.env.VAPID_PRIVATE_KEY!,
  );
  configured = true;
}

/**
 * Sends one notification to each subscription.
 * Returns how many were delivered, and the endpoints that no longer exist
 * (the phone removed the app or turned notifications off), so they can be deleted.
 */
export async function sendPush(
  subs: StoredSubscription[],
  payload: PushPayload,
): Promise<{ sent: number; gone: string[]; errors: string[] }> {
  configure();
  const body = JSON.stringify(payload);
  let sent = 0;
  const gone: string[] = [];
  const errors: string[] = [];

  await Promise.all(
    subs.map(async (s) => {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          body,
          { TTL: 60 * 60 * 24, urgency: 'normal' },
        );
        sent++;
      } catch (e) {
        const status = (e as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) gone.push(s.endpoint);
        else errors.push(`${status ?? ''} ${(e as Error).message}`.trim());
      }
    }),
  );

  return { sent, gone, errors };
}
