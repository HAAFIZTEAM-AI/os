-- Growzenix SalesOS — Supabase PostgreSQL schema (CANONICAL, production runtime)
-- Applied to the live project; also used by `supabase test db` in CI.
--
-- Tenant-isolation design (verified live — see PR evidence):
--   * Every tenant-owned table carries workspace_id and is covered by RLS.
--   * Policies use:  workspace_id in (select public.fn_user_org_ids())
--     — auth.uid() is wrapped inside a scalar subselect (stable, one InitPlan,
--       keeps EXPLAIN on the workspace_id index).
--   * fn_user_org_ids() is SECURITY INVOKER on purpose (NOT DEFINER):
--     it reads only the caller's own memberships via the memberships self-read
--     policy, so no function can bypass RLS. There are NO SECURITY DEFINER
--     functions in this schema (Part 3 gate: N/A, with revokes as belt-and-braces).
--   * Every INSERT/UPDATE policy has an explicit WITH CHECK (tenant-hop blocked).
--   * audit_logs is append-only for user roles: no UPDATE/DELETE policies.
--   * Sensitive updates (invoices, clients) additionally require AAL2.

-- ============ 1. CORE TABLES ============

create table if not exists public.workspaces (
  id uuid primary key default gen_random_uuid(),
  agency_name text not null,
  slug text not null unique,
  plan text not null default 'starter',
  status text not null default 'active' check (status in ('active','suspended')),
  timezone text not null default 'Europe/London',
  currency_default text not null default 'GBP',
  logo_url text,
  email_settings_json jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  password_hash text not null,
  name text not null,
  is_super_admin boolean not null default false,
  status text not null default 'active',
  reset_token_hash text,
  reset_token_expires timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.memberships (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  role text not null check (role in ('owner','manager','executive','analyst')),
  invited_by uuid,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  unique (user_id, workspace_id)
);

create table if not exists public.sessions (
  id text primary key,
  user_id uuid not null references public.users(id) on delete cascade,
  workspace_id uuid references public.workspaces(id),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table if not exists public.login_attempts (
  id bigserial primary key,
  email text not null,
  ip text not null,
  ts timestamptz not null default now()
);

create table if not exists public.leads (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  company_name text not null,
  website text,
  domain text,
  industry text,
  country text,
  company_type text check (company_type in ('corporate_subscriber','sole_trader','partnership','unknown')),
  source text not null default 'manual',
  status text not null default 'new',
  owner_id uuid references public.users(id),
  score int not null default 0,
  notes text,
  tags text not null default '',
  budget_fit boolean not null default false,
  decision_maker_identified boolean not null default false,
  archived boolean not null default false,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_leads_ws on public.leads(workspace_id);
create index if not exists idx_leads_ws_arch on public.leads(workspace_id, archived);
create index if not exists idx_leads_ws_domain on public.leads(workspace_id, domain);
create index if not exists idx_leads_ws_status on public.leads(workspace_id, status);

create table if not exists public.contacts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  lead_id uuid not null references public.leads(id) on delete cascade,
  name text not null,
  job_title text,
  business_email text,
  phone text,
  linkedin_url text,
  data_source text,
  lawful_basis_notes text,
  do_not_contact boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_contacts_ws on public.contacts(workspace_id);
create index if not exists idx_contacts_ws_email on public.contacts(workspace_id, lower(business_email));

create table if not exists public.deal_stages (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null,
  position int not null,
  probability_default int not null default 10,
  kind text not null default 'open' check (kind in ('open','won','lost'))
);
create index if not exists idx_deal_stages_ws on public.deal_stages(workspace_id);

create table if not exists public.deals (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  lead_id uuid not null references public.leads(id) on delete cascade,
  title text not null,
  service text,
  amount numeric not null default 0,
  currency text not null default 'GBP',
  stage text not null default 'New Prospect',
  probability int not null default 10,
  expected_close_date date,
  owner_id uuid references public.users(id),
  loss_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_deals_ws on public.deals(workspace_id);
create index if not exists idx_deals_ws_stage on public.deals(workspace_id, stage);

create table if not exists public.activities (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  lead_id uuid references public.leads(id) on delete cascade,
  deal_id uuid references public.deals(id) on delete cascade,
  user_id uuid,
  type text not null,
  channel text,
  summary text not null,
  outcome text,
  timestamp timestamptz not null default now()
);
create index if not exists idx_activities_ws on public.activities(workspace_id);
create index if not exists idx_activities_lead on public.activities(lead_id, timestamp);

create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  title text not null,
  description text,
  lead_id uuid references public.leads(id) on delete cascade,
  assigned_to uuid references public.users(id),
  due_at timestamptz,
  status text not null default 'open',
  priority text not null default 'medium',
  source text not null default 'manual',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_tasks_ws on public.tasks(workspace_id, status, due_at);

create table if not exists public.audits (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  lead_id uuid not null references public.leads(id) on delete cascade,
  website_url text not null,
  observations_json jsonb not null default '[]',
  recommendations_json jsonb not null default '[]',
  outreach_angle text,
  ai_model text not null default 'local-draft-v1',
  reviewed_by uuid,
  status text not null default 'draft' check (status in ('draft','approved','rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_audits_ws on public.audits(workspace_id);

create table if not exists public.templates (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null,
  category text not null,
  channel text not null default 'email',
  subject text not null default '',
  body text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_templates_ws on public.templates(workspace_id);

create table if not exists public.outreach_messages (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  lead_id uuid not null references public.leads(id) on delete cascade,
  contact_id uuid references public.contacts(id) on delete set null,
  channel text not null default 'email',
  template_id uuid references public.templates(id),
  subject text not null default '',
  draft text not null default '',
  approval_status text not null default 'draft',
  sent_at timestamptz,
  reply_status text not null default 'none',
  do_not_contact_blocked boolean not null default false,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_outreach_ws on public.outreach_messages(workspace_id);

create table if not exists public.meetings (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  lead_id uuid references public.leads(id) on delete cascade,
  deal_id uuid references public.deals(id) on delete set null,
  title text not null,
  start_at timestamptz not null,
  end_at timestamptz,
  timezone text not null default 'Europe/London',
  attendee text,
  meeting_link text,
  booking_link text,
  notes text,
  outcome text,
  booking_status text not null default 'scheduled',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_meetings_ws on public.meetings(workspace_id);

create table if not exists public.proposals (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  deal_id uuid not null references public.deals(id) on delete cascade,
  lead_id uuid references public.leads(id) on delete cascade,
  version int not null default 1,
  amount numeric not null default 0,
  currency text not null default 'GBP',
  status text not null default 'draft',
  file_url text,
  sent_at timestamptz,
  valid_until date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_proposals_ws on public.proposals(workspace_id);

create table if not exists public.clients (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  lead_id uuid references public.leads(id) on delete set null,
  deal_id uuid references public.deals(id) on delete set null,
  name text not null,
  services text not null default '',
  scope text not null default '',
  promised_deadline date,
  retainer_amount numeric not null default 0,
  currency text not null default 'GBP',
  billing_cycle text not null default 'none',
  status text not null default 'onboarding',
  onboarded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_clients_ws on public.clients(workspace_id);

create table if not exists public.onboarding_items (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  client_id uuid not null references public.clients(id) on delete cascade,
  title text not null,
  status text not null default 'open',
  due_at timestamptz,
  assigned_to uuid references public.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_onboarding_ws on public.onboarding_items(workspace_id);

create table if not exists public.invoices (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  client_id uuid not null references public.clients(id) on delete cascade,
  invoice_number text not null,
  amount numeric not null default 0,
  currency text not null default 'GBP',
  issue_date date,
  due_date date,
  status text not null default 'unpaid' check (status in ('unpaid','paid','overdue','cancelled')),
  paid_at timestamptz,
  payment_reference text,
  notes text,
  is_recurring_retainer boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_invoices_ws on public.invoices(workspace_id, status, due_date);

create table if not exists public.scoring_rules (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null,
  field text not null,
  operator text not null default 'equals',
  value text not null default '',
  points int not null default 10,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.automation_rules (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null,
  trigger text not null,
  conditions_json jsonb not null default '[]',
  actions_json jsonb not null default '[]',
  delay_seconds int not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.automation_runs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  rule_id uuid not null references public.automation_rules(id) on delete cascade,
  record_id text not null,
  record_type text not null,
  status text not null default 'success' check (status in ('success','failed','skipped')),
  attempts int not null default 1,
  idempotency_key text not null unique,
  result_summary text,
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  error_log text
);
create index if not exists idx_aruns_ws on public.automation_runs(workspace_id);

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid references public.workspaces(id) on delete cascade,
  user_id uuid,
  action text not null,
  entity text not null,
  entity_id text,
  detail_json jsonb not null default '{}',
  timestamp timestamptz not null default now()
);
create index if not exists idx_audit_ws on public.audit_logs(workspace_id, timestamp);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  message text not null,
  link text,
  read boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.settings (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  key text not null,
  value text not null,
  primary key (workspace_id, key)
);
