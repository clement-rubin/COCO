-- =====================================================================
-- Push et réglages de notifications
-- À lancer dans Supabase > SQL Editor. Idempotent.
--
-- push_subscriptions : écrite UNIQUEMENT par l'API (/api/push/subscription,
--   rôle service) ; chacun peut seulement lire ses propres appareils.
-- notification_prefs : chacun lit et modifie sa ligne depuis l'app.
-- =====================================================================

begin;

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now()
);

create index if not exists push_subscriptions_user
  on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;

drop policy if exists "Users read own subscriptions" on public.push_subscriptions;
create policy "Users read own subscriptions"
  on public.push_subscriptions for select using (user_id = auth.uid());

create table if not exists public.notification_prefs (
  user_id uuid primary key references auth.users(id) on delete cascade,
  likes boolean not null default true,
  comments boolean not null default true,
  friends boolean not null default true,
  friend_posts boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table public.notification_prefs enable row level security;

drop policy if exists "Users read own prefs" on public.notification_prefs;
create policy "Users read own prefs"
  on public.notification_prefs for select using (user_id = auth.uid());

drop policy if exists "Users insert own prefs" on public.notification_prefs;
create policy "Users insert own prefs"
  on public.notification_prefs for insert with check (user_id = auth.uid());

drop policy if exists "Users update own prefs" on public.notification_prefs;
create policy "Users update own prefs"
  on public.notification_prefs for update
  using (user_id = auth.uid()) with check (user_id = auth.uid());

commit;
