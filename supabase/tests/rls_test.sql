-- pgTAP RLS acceptance suite (Test A-G) for Growzenix SalesOS
-- Run via `supabase test db` (local stack) or execute directly on any Supabase
-- project (psql). Self-contained: seeds its own fixtures inside a rolled-back
-- transaction, so it leaves no data behind.
--
-- Pattern per instruction: SET LOCAL role + SET LOCAL request.jwt.claim.sub,
-- the whole suite inside begin ... rollback. TAP lines are collected in a temp
-- table (data-modifying CTEs must run at top level) and dumped at the end.
begin;

create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions, pg_temp;

-- collector for TAP lines (owned by session user, granted so the role switches
-- below can write to it)
create temporary table tap (ord int, line text);
grant all on tap to public;

-- ---- fixtures (rolled back at the end) -------------------------------------
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, is_super_admin, is_sso_user, created_at, updated_at) values
 ('11111111-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'user-a@rls-test.invalid', 'rls-test-fixture-not-a-real-hash', now(), '{"provider":"email","providers":["email"]}', '{"name":"User A"}', false, false, now(), now()),
 ('22222222-2222-4222-8222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'user-b@rls-test.invalid', 'rls-test-fixture-not-a-real-hash', now(), '{"provider":"email","providers":["email"]}', '{"name":"User B"}', false, false, now(), now())
on conflict (id) do nothing;

insert into public.workspaces (id, agency_name, slug, plan, status, timezone, currency_default) values
 ('33333333-3333-4333-8333-333333333333', 'RLS Test Org A', 'rls-test-org-a', 'starter', 'active', 'Europe/London', 'GBP'),
 ('44444444-4444-4444-8444-444444444444', 'RLS Test Org B', 'rls-test-org-b', 'starter', 'active', 'Europe/London', 'GBP')
on conflict (id) do nothing;

insert into public.users (id, email, password_hash, name, is_super_admin, status) values
 ('11111111-1111-4111-8111-111111111111', 'user-a@rls-test.invalid', 'rls-test-fixture-not-a-real-hash', 'User A', false, 'active'),
 ('22222222-2222-4222-8222-222222222222', 'user-b@rls-test.invalid', 'rls-test-fixture-not-a-real-hash', 'User B', false, 'active')
on conflict (id) do nothing;

insert into public.memberships (id, user_id, workspace_id, role, status) values
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '11111111-1111-4111-8111-111111111111', '33333333-3333-4333-8333-333333333333', 'owner', 'active'),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', '22222222-2222-4222-8222-222222222222', '44444444-4444-4444-8444-444444444444', 'owner', 'active')
on conflict (id) do nothing;

insert into public.leads (id, workspace_id, company_name, source, status, created_by) values
 ('55555555-5555-4555-8555-555555555555', '33333333-3333-4333-8333-333333333333', 'RLS Test Lead A', 'manual', 'new', '11111111-1111-4111-8111-111111111111'),
 ('66666666-6666-4666-8666-666666666666', '44444444-4444-4444-8444-444444444444', 'RLS Test Lead B', 'manual', 'new', '22222222-2222-4222-8222-222222222222')
on conflict (id) do nothing;

select plan(11);  -- 9 assertions as User A + 2 as anon (Test G)

-- ---- Tests A-F: as User A (authenticated + JWT claims) ----------------------
set local role authenticated;
set local request.jwt.claim.sub = '11111111-1111-4111-8111-111111111111';
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';

insert into tap select 1, is((select count(*) from public.leads), 1::bigint,
  'A: user A sees exactly 1 lead (own org scope)');

insert into tap select 2, is((select count(*) from public.leads where id = '66666666-6666-4666-8666-666666666666'), 0::bigint,
  'B: cross-tenant read of Org B lead by id returns 0 rows');

with u as (update public.leads set notes = 'hacked' where id = '66666666-6666-4666-8666-666666666666' returning id)
insert into tap select 3, is((select count(*) from u), 0::bigint,
  'C: cross-tenant update returns 0 rows');

insert into tap select 4, throws_ok($$insert into public.leads (workspace_id, company_name, source, status) values ('44444444-4444-4444-8444-444444444444', 'Evil Cross-Tenant Insert', 'manual', 'new')$$,
  '42501', 'new row violates row-level security policy for table "leads"',
  'D: cross-tenant insert raises 42501 (WITH CHECK)');

with d as (delete from public.leads where id = '66666666-6666-4666-8666-666666666666' returning id)
insert into tap select 5, is((select count(*) from d), 0::bigint,
  'E: cross-tenant delete returns 0 rows');

-- "row still exists" must be asserted from a privileged vantage: as User A the
-- row is invisible by design (see test B), so switch back to the session user.
reset role;
insert into tap select 6, is((select count(*) from public.leads where id = '66666666-6666-4666-8666-666666666666'), 1::bigint,
  'E: target row survives the delete attempt (verified as privileged role)');
set local role authenticated;  -- resume as User A for tests 7-9

insert into tap select 7, throws_ok($$update public.leads set workspace_id = '44444444-4444-4444-8444-444444444444' where id = '55555555-5555-4555-8555-555555555555'$$,
  '42501', 'new row violates row-level security policy for table "leads"',
  'F: tenant-hop UPDATE (workspace_id move) raises 42501 - WITH CHECK enforced');

with u as (update public.leads set workspace_id = '44444444-4444-4444-8444-444444444444' where id = '55555555-5555-4555-8555-555555555555' and workspace_id = '44444444-4444-4444-8444-444444444444' returning id)
insert into tap select 8, is((select count(*) from u), 0::bigint,
  'F: tenant-hop WHERE-variant returns 0 rows');

insert into tap select 9, is((select count(*) from public.leads where id = '55555555-5555-4555-8555-555555555555' and workspace_id = '33333333-3333-4333-8333-333333333333'), 1::bigint,
  'F: Lead A still belongs to Org A after the hop attempt');

-- ---- Test G: as anonymous ---------------------------------------------------
set local role anon;
set local request.jwt.claim.sub = '';
set local request.jwt.claims = '{}';

insert into tap select 10, is((select count(*) from public.leads), 0::bigint,
  'G: anon role sees 0 leads');

insert into tap select 11, is((select count(*) from public.audit_logs), 0::bigint,
  'G: anon role sees 0 audit logs');

-- ---- TAP output -------------------------------------------------------------
select '1..' || (select count(*) from tap) || E'\n' || string_agg(line, E'\n' order by ord) as tap_output from tap;
select * from finish();

rollback;
