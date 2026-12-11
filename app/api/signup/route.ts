import { NextResponse, type NextRequest } from 'next/server';
import { timingSafeEqual } from 'crypto';
import { createServiceClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Creates an account. Needs the invite code in SIGNUP_CODE.
 * Public sign-up stays OFF in Supabase: only this route (with the secret
 * service key) can make users, and only when the invite code is correct.
 */

function sameCode(a: string, b: string): boolean {
  const x = Buffer.from(a.trim().toLowerCase());
  const y = Buffer.from(b.trim().toLowerCase());
  return x.length === y.length && timingSafeEqual(x, y);
}

export async function POST(request: NextRequest) {
  const expected = process.env.SIGNUP_CODE;
  if (!expected) {
    return NextResponse.json({ error: 'New accounts are not open at the moment.' }, { status: 403 });
  }

  let body: { email?: string; password?: string; code?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  }

  const email = (body.email ?? '').trim().toLowerCase();
  const password = body.password ?? '';
  const code = body.code ?? '';

  if (!sameCode(code, expected)) {
    // Small delay to slow down guessing.
    await new Promise((r) => setTimeout(r, 800));
    return NextResponse.json({ error: 'That invite code is not right. Please check it and try again.' }, { status: 403 });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    return NextResponse.json({ error: 'Please enter a valid email address.' }, { status: 400 });
  }
  if (password.length < 8 || password.length > 72) {
    return NextResponse.json({ error: 'Your password must be 8 to 72 characters long.' }, { status: 400 });
  }

  const admin = createServiceClient();
  const { error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) {
    const exists = /already|registered|exists/i.test(error.message);
    return NextResponse.json(
      { error: exists ? 'There is already an account with that email. Please sign in instead.' : error.message },
      { status: exists ? 409 : 400 },
    );
  }

  return NextResponse.json({ ok: true });
}
