import { NextResponse, type NextRequest } from 'next/server';
import { createClient, createServiceClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type Body = { endpoint?: string; keys?: { p256dh?: string; auth?: string } };

async function currentUser() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user;
}

/** Saves this device's push subscription for the signed-in user. */
export async function POST(request: NextRequest) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  const body = (await request.json().catch(() => ({}))) as Body;
  const endpoint = body.endpoint ?? '';
  const p256dh = body.keys?.p256dh ?? '';
  const auth = body.keys?.auth ?? '';
  if (!/^https:\/\//.test(endpoint) || !p256dh || !auth || endpoint.length > 2000) {
    return NextResponse.json({ error: 'Invalid subscription' }, { status: 400 });
  }

  // Service client: one device can move between accounts, so the row may belong to another user.
  const admin = createServiceClient();
  const { error } = await admin.from('push_subscriptions').upsert(
    {
      endpoint,
      p256dh,
      auth,
      user_id: user.id,
      user_agent: request.headers.get('user-agent')?.slice(0, 300) ?? null,
    },
    { onConflict: 'endpoint' },
  );
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}

/** Removes this device's push subscription. */
export async function DELETE(request: NextRequest) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  const body = (await request.json().catch(() => ({}))) as Body;
  if (!body.endpoint) return NextResponse.json({ error: 'Missing endpoint' }, { status: 400 });

  const admin = createServiceClient();
  await admin.from('push_subscriptions').delete().eq('endpoint', body.endpoint).eq('user_id', user.id);
  return NextResponse.json({ ok: true });
}
