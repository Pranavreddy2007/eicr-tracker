import { NextResponse } from 'next/server';
import { createClient, createServiceClient } from '@/lib/supabase/server';
import { pushConfigured, sendPush } from '@/lib/push';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Sends a test notification to every device of the signed-in user. */
export async function POST() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
  if (!pushConfigured()) return NextResponse.json({ error: 'Notifications are not set up on the server.' }, { status: 500 });

  const admin = createServiceClient();
  const { data: subs, error } = await admin
    .from('push_subscriptions')
    .select('endpoint, p256dh, auth')
    .eq('user_id', user.id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!subs?.length) return NextResponse.json({ error: 'No devices are set up for notifications yet.' }, { status: 404 });

  const result = await sendPush(subs, {
    title: 'Notifications are on',
    body: 'You will get a reminder here 60, 30 and 7 days before each certificate expires.',
    url: '/',
    tag: 'eicr-test',
  });
  if (result.gone.length) {
    await admin.from('push_subscriptions').delete().in('endpoint', result.gone);
  }
  return NextResponse.json({ sent: result.sent, removed: result.gone.length, errors: result.errors });
}
