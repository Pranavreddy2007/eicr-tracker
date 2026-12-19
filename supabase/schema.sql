-- =====================================================================
-- EICR Tracker - database schema
-- Run this whole file in Supabase: SQL Editor -> New query -> Run.
-- It is safe to run again (it uses "if not exists" / "or replace").
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- 1. Properties table (one row = one property, with its EICR, gas certificate,
--    tenancy agreement and EPC)
-- ---------------------------------------------------------------------
create table if not exists public.properties (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null default auth.uid()
                     references auth.users (id) on delete cascade,
  name             text not null check (char_length(name) between 1 and 200),
  address          text,
  notes            text,
  issue_date       date,
  expiry_date      date,
  certificate_url  text,          -- Google Drive / Dropbox link
  certificate_path text,          -- path of an uploaded PDF in Storage
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

-- Gas safety certificate (added in version 3). The columns above hold the EICR.
alter table public.properties add column if not exists gas_issue_date       date;
alter table public.properties add column if not exists gas_expiry_date      date;
alter table public.properties add column if not exists gas_certificate_url  text;
alter table public.properties add column if not exists gas_certificate_path text;

-- Tenancy agreement and EPC (added in version 4).
-- A tenancy has no automatic end date: since 1 May 2026 tenancies in England roll on.
alter table public.properties add column if not exists tenancy_start_date    date;
alter table public.properties add column if not exists tenancy_end_date      date;
alter table public.properties add column if not exists tenancy_document_url  text;
alter table public.properties add column if not exists tenancy_document_path text;
alter table public.properties add column if not exists epc_issue_date        date;
alter table public.properties add column if not exists epc_expiry_date       date;
alter table public.properties add column if not exists epc_certificate_url   text;
alter table public.properties add column if not exists epc_certificate_path  text;
alter table public.properties add column if not exists epc_rating            text;

alter table public.properties drop constraint if exists properties_epc_rating_check;
alter table public.properties add constraint properties_epc_rating_check
  check (epc_rating is null or epc_rating in ('A', 'B', 'C', 'D', 'E', 'F', 'G'));

create index if not exists properties_user_expiry_idx
  on public.properties (user_id, expiry_date);

-- EICR expiry = issue date + 5 years when no expiry date is given.
-- Gas expiry  = issue date + 1 year when no expiry date is given.
-- EPC expiry  = issue date + 10 years when no expiry date is given.
-- A tenancy gets no automatic end date.
-- Also keeps updated_at current.
create or replace function public.properties_before_write()
returns trigger
language plpgsql
as $$
begin
  if new.issue_date is not null and new.expiry_date is null then
    new.expiry_date := (new.issue_date + interval '5 years')::date;
  end if;
  if new.gas_issue_date is not null and new.gas_expiry_date is null then
    new.gas_expiry_date := (new.gas_issue_date + interval '1 year')::date;
  end if;
  if new.epc_issue_date is not null and new.epc_expiry_date is null then
    new.epc_expiry_date := (new.epc_issue_date + interval '10 years')::date;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists properties_before_write on public.properties;
create trigger properties_before_write
  before insert or update on public.properties
  for each row execute function public.properties_before_write();

-- Row Level Security: a signed-in user sees and changes only their own rows.
alter table public.properties enable row level security;

drop policy if exists "properties_select_own" on public.properties;
create policy "properties_select_own" on public.properties
  for select to authenticated using (auth.uid() = user_id);

drop policy if exists "properties_insert_own" on public.properties;
create policy "properties_insert_own" on public.properties
  for insert to authenticated with check (auth.uid() = user_id);

drop policy if exists "properties_update_own" on public.properties;
create policy "properties_update_own" on public.properties
  for update to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "properties_delete_own" on public.properties;
create policy "properties_delete_own" on public.properties
  for delete to authenticated using (auth.uid() = user_id);

-- ---------------------------------------------------------------------
-- 2. Reminder log (stops the same reminder from being sent twice)
--    Only the server (service role key) uses this table, so it has
--    RLS on and no policies.
-- ---------------------------------------------------------------------
create table if not exists public.reminder_log (
  id          bigint generated always as identity primary key,
  property_id uuid not null references public.properties (id) on delete cascade,
  expiry_date date not null,
  threshold   int  not null,   -- 60, 30, 7, or 0 (= expired)
  sent_at     timestamptz not null default now(),
  unique (property_id, expiry_date, threshold)
);

alter table public.reminder_log enable row level security;

-- The same log for gas safety certificates (added in version 3). It is a separate
-- table because a property can have both certificates with the same expiry date.
create table if not exists public.gas_reminder_log (
  id          bigint generated always as identity primary key,
  property_id uuid not null references public.properties (id) on delete cascade,
  expiry_date date not null,
  threshold   int  not null,   -- 60, 30, 7, or 0 (= expired)
  sent_at     timestamptz not null default now(),
  unique (property_id, expiry_date, threshold)
);

alter table public.gas_reminder_log enable row level security;

-- The same logs for tenancy end dates and EPCs (added in version 4).
create table if not exists public.tenancy_reminder_log (
  id          bigint generated always as identity primary key,
  property_id uuid not null references public.properties (id) on delete cascade,
  expiry_date date not null,   -- the tenancy end date
  threshold   int  not null,
  sent_at     timestamptz not null default now(),
  unique (property_id, expiry_date, threshold)
);
alter table public.tenancy_reminder_log enable row level security;

create table if not exists public.epc_reminder_log (
  id          bigint generated always as identity primary key,
  property_id uuid not null references public.properties (id) on delete cascade,
  expiry_date date not null,
  threshold   int  not null,
  sent_at     timestamptz not null default now(),
  unique (property_id, expiry_date, threshold)
);
alter table public.epc_reminder_log enable row level security;

-- ---------------------------------------------------------------------
-- 3. Private storage bucket for certificate PDFs (max 10 MB, PDF only)
--    Files are stored as  <user_id>/<property_id>/<file>.pdf
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('certificates', 'certificates', false, 10485760, array['application/pdf'])
on conflict (id) do nothing;

drop policy if exists "certs_select_own" on storage.objects;
create policy "certs_select_own" on storage.objects
  for select to authenticated
  using (bucket_id = 'certificates' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "certs_insert_own" on storage.objects;
create policy "certs_insert_own" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'certificates' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "certs_update_own" on storage.objects;
create policy "certs_update_own" on storage.objects
  for update to authenticated
  using (bucket_id = 'certificates' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "certs_delete_own" on storage.objects;
create policy "certs_delete_own" on storage.objects
  for delete to authenticated
  using (bucket_id = 'certificates' and (storage.foldername(name))[1] = auth.uid()::text);

-- ---------------------------------------------------------------------
-- 4. Push notification devices (added in version 2)
--    One row per phone or browser that turned on notifications.
--    The server saves rows with the service key; a user can only see
--    and delete their own rows.
-- ---------------------------------------------------------------------
create table if not exists public.push_subscriptions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  endpoint   text not null unique,
  p256dh     text not null,
  auth       text not null,
  user_agent text,
  created_at timestamptz not null default now()
);

create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;

drop policy if exists "push_select_own" on public.push_subscriptions;
create policy "push_select_own" on public.push_subscriptions
  for select to authenticated using (auth.uid() = user_id);

drop policy if exists "push_delete_own" on public.push_subscriptions;
create policy "push_delete_own" on public.push_subscriptions
  for delete to authenticated using (auth.uid() = user_id);
