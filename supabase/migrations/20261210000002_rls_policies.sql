-- Growzenix SalesOS — RLS policies, helper function, grants (CANONICAL)
-- Design rules enforced here (each maps to a live acceptance test):
--   * auth.uid() always inside a scalar subselect (performance + plan stability)
--   * explicit WITH CHECK on INSERT and UPDATE (tenant-hop Test F)
--   * SELECT policies also cover anon (returns 0 rows — Test G)
--   * audit_logs: append-only for user roles (no UPDATE/DELETE policies)
--   * invoices/clients UPDATE additionally requires AAL2
--   * NO SECURITY DEFINER functions (fn_user_org_ids is INVOKER on purpose)

-- ---- helper: current user's active workspace ids -------------------------
-- SECURITY INVOKER (not DEFINER): runs with the caller's rights and is
-- filtered by the memberships self-read policy, so it can never bypass RLS.
drop function if exists public.fn_user_org_ids();
create function public.fn_user_org_ids()
returns setof uuid
language sql
stable
set search_path = ''
as $$
  select m.workspace_id
  from public.memberships m
  where m.user_id = (select auth.uid())
    and m.status = 'active'
$$;

revoke all on function public.fn_user_org_ids() from public;
grant execute on function public.fn_user_org_ids() to anon, authenticated, service_role;

-- auth.uid() must be callable by user roles (Supabase ships this; verify + belt-and-braces)
grant execute on function auth.uid() to anon, authenticated, service_role;

-- ---- schema/table grants (explicit, deterministic) ----------------------
grant usage on schema public to anon, authenticated, service_role;

-- anon: read-only (RLS still filters to zero rows without a JWT subject)
grant select on all tables in schema public to anon;
-- authenticated: full DML (RLS narrows it to the caller's tenants)
grant select, insert, update, delete on all tables in schema public to authenticated;
-- service_role: full DML (server runtime; app-layer scoping applies on top)
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to anon, authenticated, service_role;

-- ---- generic tenant policy set: workspace_id in (select public.fn_user_org_ids())

-- full-CRUD tenant data tables (clients & invoices handled separately with AAL2)
do $$
declare t text;
begin
  foreach t in array array['leads','contacts','deals','activities','tasks','audits',
    'outreach_messages','meetings','proposals','onboarding_items']
  loop
    execute format('drop policy if exists %1$I_select on public.%1$I', t);
    execute format('drop policy if exists %1$I_insert on public.%1$I', t);
    execute format('drop policy if exists %1$I_update on public.%1$I', t);
    execute format('drop policy if exists %1$I_delete on public.%1$I', t);
    execute format('
      create policy %1$I_select on public.%1$I for select to authenticated, anon
        using (workspace_id in (select public.fn_user_org_ids()));
      create policy %1$I_insert on public.%1$I for insert to authenticated
        with check (workspace_id in (select public.fn_user_org_ids()));
      create policy %1$I_update on public.%1$I for update to authenticated
        using (workspace_id in (select public.fn_user_org_ids()))
        with check (workspace_id in (select public.fn_user_org_ids()));
      create policy %1$I_delete on public.%1$I for delete to authenticated
        using (workspace_id in (select public.fn_user_org_ids()));',
      t);
  end loop;
end $$;

-- tenant config tables: read for members, writes are service-role only
-- (no insert/update/delete policies -> user roles cannot modify config)
do $$
declare t text;
begin
  foreach t in array array['deal_stages','templates','scoring_rules',
    'automation_rules','automation_runs','settings']
  loop
    execute format('drop policy if exists %1$I_select on public.%1$I', t);
    execute format('
      create policy %1$I_select on public.%1$I for select to authenticated, anon
        using (workspace_id in (select public.fn_user_org_ids()));', t);
  end loop;
end $$;

drop policy if exists workspaces_select on public.workspaces;
create policy workspaces_select on public.workspaces for select to authenticated, anon
  using (id in (select public.fn_user_org_ids()));

-- memberships: self-read only
drop policy if exists memberships_select on public.memberships;
create policy memberships_select on public.memberships for select to authenticated, anon
  using (user_id = (select auth.uid()));

-- users: self-read only (emails are PII)
drop policy if exists users_select on public.users;
create policy users_select on public.users for select to authenticated, anon
  using (id = (select auth.uid()));

-- notifications: self-read
drop policy if exists notifications_select on public.notifications;
create policy notifications_select on public.notifications for select to authenticated, anon
  using (user_id = (select auth.uid()));

-- audit_logs: append-only for user roles (tenant read + insert; NO update/delete)
drop policy if exists audit_logs_select on public.audit_logs;
drop policy if exists audit_logs_insert on public.audit_logs;
create policy audit_logs_select on public.audit_logs for select to authenticated, anon
  using (workspace_id in (select public.fn_user_org_ids()));
create policy audit_logs_insert on public.audit_logs for insert to authenticated
  with check (workspace_id in (select public.fn_user_org_ids()));

-- sessions / login_attempts: deny-all for user roles (no policies at all)

-- ---- clients & invoices: tenant CRUD + AAL2 on UPDATE -------------------
do $$
declare t text;
begin
  foreach t in array array['clients','invoices']
  loop
    execute format('drop policy if exists %1$I_select on public.%1$I', t);
    execute format('drop policy if exists %1$I_insert on public.%1$I', t);
    execute format('drop policy if exists %1$I_update on public.%1$I', t);
    execute format('drop policy if exists %1$I_delete on public.%1$I', t);
    execute format('
      create policy %1$I_select on public.%1$I for select to authenticated, anon
        using (workspace_id in (select public.fn_user_org_ids()));
      create policy %1$I_insert on public.%1$I for insert to authenticated
        with check (workspace_id in (select public.fn_user_org_ids()));
      create policy %1$I_update on public.%1$I for update to authenticated
        using (workspace_id in (select public.fn_user_org_ids())
               and (select auth.jwt()->>''aal'') = ''aal2'')
        with check (workspace_id in (select public.fn_user_org_ids())
               and (select auth.jwt()->>''aal'') = ''aal2'');
      create policy %1$I_delete on public.%1$I for delete to authenticated
        using (workspace_id in (select public.fn_user_org_ids()));',
      t);
  end loop;
end $$;

-- ---- enable RLS on every table (owner + service_role bypass by design) --
-- Explicit statements (not a DO block) so offline audit tools like rls-doctor,
-- which do not evaluate DO blocks, can see the enablement:
alter table public.workspaces enable row level security;
alter table public.users enable row level security;
alter table public.memberships enable row level security;
alter table public.sessions enable row level security;
alter table public.login_attempts enable row level security;
alter table public.leads enable row level security;
alter table public.contacts enable row level security;
alter table public.deal_stages enable row level security;
alter table public.deals enable row level security;
alter table public.activities enable row level security;
alter table public.tasks enable row level security;
alter table public.audits enable row level security;
alter table public.templates enable row level security;
alter table public.outreach_messages enable row level security;
alter table public.meetings enable row level security;
alter table public.proposals enable row level security;
alter table public.clients enable row level security;
alter table public.onboarding_items enable row level security;
alter table public.invoices enable row level security;
alter table public.scoring_rules enable row level security;
alter table public.automation_rules enable row level security;
alter table public.automation_runs enable row level security;
alter table public.audit_logs enable row level security;
alter table public.notifications enable row level security;
alter table public.settings enable row level security;
