-- =============================================================================
-- Cloud State Sync Table & Realtime Publication (`public.gym_state`)
-- =============================================================================
-- Guarantees `public.gym_state` exists with `id`, `data`, and `updated_at`,
-- backfills `updated_at` if the table was originally created with 2 columns,
-- indexes `updated_at` for fast timestamped conflict resolution, and configures
-- Row-Level Security + Realtime publication.
-- =============================================================================

create table if not exists public.gym_state (
  id text primary key,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.gym_state
  add column if not exists updated_at timestamptz not null default now();

create index if not exists idx_gym_state_updated_at
  on public.gym_state (updated_at desc);

alter table public.gym_state enable row level security;

-- Allow authenticated users to read/write their own `user_<email>` row (and shared `default` row in single-owner setups)
drop policy if exists "Service and authenticated gym_state access" on public.gym_state;
create policy "Service and authenticated gym_state access"
  on public.gym_state
  for all
  using (
    auth.role() = 'service_role'
    or id = 'default'
    or (auth.jwt() ->> 'email' is not null and lower('user_' || (auth.jwt() ->> 'email')) = lower(id))
  )
  with check (
    auth.role() = 'service_role'
    or id = 'default'
    or (auth.jwt() ->> 'email' is not null and lower('user_' || (auth.jwt() ->> 'email')) = lower(id))
  );

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'gym_state'
    ) then
      alter publication supabase_realtime add table public.gym_state;
    end if;
  end if;
end $$;
