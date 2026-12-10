-- Least-privilege table/sequence grants (rls-doctor live hardening).
-- Two finding classes fixed:
--   * reachable-truncate        — RLS never protects TRUNCATE; app roles must
--                                  not hold it (revoke from everyone).
--   * broad-default-table-privilege — future tables inherited DELETE/INSERT/
--                                  UPDATE/TRUNCATE for anon/authenticated via
--                                  default privileges. Revoke and re-grant
--                                  explicitly per current tables.

-- 1) Default privileges: stop future tables inheriting broad grants.
alter default privileges for role postgres in schema public
  revoke all on tables from anon, authenticated, service_role, public;
alter default privileges for role postgres in schema public
  revoke all on sequences from anon, authenticated, service_role, public;
alter default privileges for role postgres in schema public
  revoke all on functions from anon, authenticated, service_role, public;

-- supabase_admin defaults need superuser; skip gracefully when the current
-- role may not alter another role's defaults (applied fully under supabase db
-- reset / CI where migrations run as the superuser).
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'supabase_admin') then
    begin
      alter default privileges for role supabase_admin in schema public
        revoke all on tables from anon, authenticated, service_role, public;
      alter default privileges for role supabase_admin in schema public
        revoke all on sequences from anon, authenticated, service_role, public;
      alter default privileges for role supabase_admin in schema public
        revoke all on functions from anon, authenticated, service_role, public;
    exception when insufficient_privilege then
      raise notice 'skipped supabase_admin default privileges (insufficient privilege)';
    end;
  end if;
end
$$;

-- 2) Current tables: explicit least privilege.
revoke all on all tables in schema public from public;
revoke truncate on all tables in schema public from anon, authenticated, service_role;
revoke insert, update, delete, truncate on all tables in schema public from anon;
revoke all on all sequences in schema public from anon, public;

-- anon: read-only at the grant level; RLS policies still reduce visibility to
-- zero rows (live test G: anon sees 0 rows).
grant select on all tables in schema public to anon;

-- authenticated / service_role: CRUD without TRUNCATE; RLS scopes rows for
-- authenticated (service_role bypasses RLS by design, used server-side only).
grant select, insert, update, delete on all tables in schema public to authenticated, service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;

-- 3) Functions: only the policy helper is callable by app roles.
revoke execute on all functions in schema public from public;
grant execute on function public.fn_user_org_ids() to anon, authenticated, service_role;
