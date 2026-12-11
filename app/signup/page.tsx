'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import Logo from '@/components/Logo';

export default function SignupPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (password.length < 8) return setError('Your password must be at least 8 characters long.');
    if (password !== confirm) return setError('The two passwords do not match.');

    setBusy(true);
    try {
      const res = await fetch('/api/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), password, code: code.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'We could not create your account. Please try again.');

      const supabase = createClient();
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
      if (error) throw new Error('Your account is ready, but we could not sign you in. Please sign in on the next page.');

      router.replace('/');
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <>
      <header className="site-nav">
        <div className="container">
          <Link href="/login" style={{ textDecoration: 'none' }}>
            <Logo />
          </Link>
          <span className="tag">Electrical safety records for rental property</span>
        </div>
      </header>

      <main className="auth-single">
        <div className="container">
          <form className="panel signin auth-card" onSubmit={onSubmit}>
            <h2>Create your account</h2>
            <p className="sub">
              Your reminders will go to this email address. Only you will see your properties.
            </p>

            {error && <div className="notice error" role="alert">{error}</div>}

            <div className="field">
              <label htmlFor="email">Email address</label>
              <input
                id="email"
                type="email"
                autoComplete="email"
                inputMode="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="password">Choose a password</label>
              <input
                id="password"
                type="password"
                autoComplete="new-password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <p className="hint">At least 8 characters.</p>
            </div>
            <div className="field">
              <label htmlFor="confirm">Type the password again</label>
              <input
                id="confirm"
                type="password"
                autoComplete="new-password"
                required
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="code">Invite code</label>
              <input
                id="code"
                type="text"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
              <p className="hint">Ask the person who set up EICR Tracker for you.</p>
            </div>

            <button className="btn primary block" type="submit" disabled={busy}>
              {busy ? 'Creating your account…' : 'Create account'}
            </button>
            <p className="small-print">
              Already have an account? <Link href="/login">Sign in</Link>
            </p>
          </form>
        </div>
      </main>
    </>
  );
}
