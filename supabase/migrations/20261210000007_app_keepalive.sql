-- Free-tier database keep-alive (Phase 1).
-- Supabase pauses Free projects after ~7 days of LOW database activity. The
-- db-keepalive workflow (GitHub Actions cron, free) reads this one-row table
-- daily so the project never counts as inactive. Field note: pings every few
-- days are NOT enough ("a few user requests per day" is the bar), so the
-- workflow issues several real reads per day.
--
-- Intentionally untenanted (like login_attempts): a single shared row, read-only
-- for anon, writable only by service_role.
create table if not exists public.app_keepalive (
  id int primary key check (id = 1),
  pinged_at timestamptz not null default now()
);

alter table public.app_keepalive enable row level security;

drop policy if exists app_keepalive_anon_read on public.app_keepalive;
create policy app_keepalive_anon_read on public.app_keepalive
  for select to anon, authenticated using (id = 1);  -- row predicate: only the singleton row

-- Migration 0006 revoked the broad default privileges, so this later table
-- needs an explicit read grant for the keep-alive ping to work at all.
grant select on public.app_keepalive to anon, authenticated;

-- no insert/update/delete policies: user roles cannot write; service_role bypasses RLS

insert into public.app_keepalive (id) values (1) on conflict (id) do nothing;
