'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import Logo from '@/components/Logo';

const EXAMPLE_ROWS = [
  { name: 'Flat 2, 18 Cheltenham Road', pc: 'BS6 5RN', when: '14 Nov 2026', status: 'expired', text: 'Expired' },
  { name: '7 Hollybush Lane', pc: 'CR8 3AD', when: '2 Feb 2027', status: 'due', text: 'Due soon' },
  { name: '31 Station Parade', pc: 'SE25 6TB', when: '19 Aug 2028', status: 'valid', text: 'Valid' },
  { name: 'The Old Bakery, Unit 4', pc: 'GU1 3LS', when: '6 Nov 2029', status: 'valid', text: 'Valid' },
] as const;

const STEPS = [
  { when: '60 days', title: 'First reminder', text: 'Enough time to book the visit and arrange access with the tenant.' },
  { when: '30 days', title: 'Second reminder', text: 'A nudge if the inspection is not booked yet.' },
  { when: '7 days', title: 'Final reminder', text: 'Last call before the certificate runs out.' },
  { when: 'On the day', title: 'Expiry notice', text: 'One more email when the certificate reaches its expiry date, so nothing slips past.' },
];

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const supabase = createClient();
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) {
      setError(error.message === 'Invalid login credentials' ? 'That email and password do not match. Please try again.' : error.message);
      setBusy(false);
      return;
    }
    router.replace('/');
    router.refresh();
  }

  return (
    <>
      <header className="site-nav">
        <div className="container">
          <Logo />
          <span className="tag">Safety certificates and tenancy records for rental property</span>
        </div>
      </header>

      <main>
        <section className="hero">
          <div className="container hero-grid">
            <div className="hero-intro">
              <h1>Every certificate and tenancy, in one place.</h1>
              <p className="lede">
                Landlords in England must have the electrics in each rental inspected at least every five years, and
                any gas appliances checked every year. Keep each EICR, gas safety record, EPC and tenancy agreement
                here, and get an email well before the next one is due.
              </p>
            </div>

            <div className="hero-preview" aria-label="Example of the property list">
              <div className="panel preview">
                <div className="preview-bar">
                  <strong>Your properties</strong>
                  <span>Sorted by expiry</span>
                </div>
                {EXAMPLE_ROWS.map((r) => (
                  <div className="preview-row" key={r.name}>
                    <div>
                      <div className="p-name">{r.name}</div>
                      <div className="pc">{r.pc}</div>
                    </div>
                    <span className="date when">{r.when}</span>
                    <span className={`badge ${r.status}`}>{r.text}</span>
                  </div>
                ))}
              </div>
              <p className="preview-caption">Example data. Your own list is private to your account.</p>
            </div>

            <form className="panel signin" onSubmit={onSubmit}>
              <h2>Sign in</h2>
              <p className="sub">Welcome back. Sign in with your email and password.</p>

              {error && <div className="notice error" role="alert">{error}</div>}

              <div className="field">
                <label htmlFor="email">Email address</label>
                <input
                  id="email"
                  type="email"
                  autoComplete="username"
                  inputMode="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="password">Password</label>
                <input
                  id="password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
              <button className="btn primary block" type="submit" disabled={busy}>
                {busy ? 'Signing in…' : 'Sign in'}
              </button>
              <p className="small-print">
                New here? <Link href="/signup">Create an account</Link> with your invite code.
              </p>
              <p className="small-print">
                On an iPhone? After you sign in, tap Share, then Add to Home Screen, to use it like an app and get
                notifications.
              </p>
            </form>
          </div>
        </section>

        <section className="band">
          <div className="container band-grid">
            <div className="intro">
              <h2>How reminders work</h2>
              <p>
                Enter the date on each certificate. The expiry is set five years on for an EICR, one year on for gas and
                ten years on for an EPC, or you can set your own date.
              </p>
            </div>
            <ol className="steps">
              {STEPS.map((s) => (
                <li key={s.when}>
                  <span className="when">{s.when}</span>
                  <div>
                    <h3>{s.title}</h3>
                    <p>{s.text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>
      </main>

      <footer className="site-foot">
        <div className="container">
          <span>EICR Tracker</span>
          <span>Private account. Only you can see your properties.</span>
        </div>
      </footer>
    </>
  );
}
