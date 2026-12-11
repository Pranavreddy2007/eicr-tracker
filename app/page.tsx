import { redirect } from 'next/navigation';
import Dashboard from '@/components/Dashboard';
import { createClient } from '@/lib/supabase/server';
import type { Property } from '@/lib/types';

export const dynamic = 'force-dynamic';

export default async function Home() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const { data, error } = await supabase
    .from('properties')
    .select('*')
    .order('expiry_date', { ascending: true, nullsFirst: false });

  return (
    <Dashboard
      userId={user.id}
      email={user.email ?? ''}
      initial={(data ?? []) as Property[]}
      loadError={error ? error.message : null}
    />
  );
}
