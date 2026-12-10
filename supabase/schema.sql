-- Growzenix SalesOS — Production PostgreSQL schema (Supabase-hosted)
-- Mirrors src/lib/schema.sql (SQLite MVP runtime) per Developer Brief §5 and §13.
-- Multi-tenant from day one: every tenant-owned table carries workspace_id,
-- enforced here with Row-Level Security policies + backend authorization.
--
-- Apply with the Supabase SQL editor or `psql -f supabase/schema.sql`.
-- App runtime uses the SQLite file for the MVP demo; this script is the
-- production deployment target (see docs/HANDOVER.md).

create extension if not exists "pgcrypto";

-- ---------- Platform & auth ----------

create table if not exists workspaces (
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

create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  password_hash text not null,              -- scrypt (or use Supabase Auth in production)
  name text not null,
  is_super_admin boolean not null default false,
  status text not null default 'active',
  reset_token_hash text,
  reset_token_expires timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists memberships (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  workspace_id uuid not null references workspaces(id) on delete cascade,
  role text not null check (role in ('owner','manager','executive','analyst')),
  invited_by uuid,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  unique (user_id, workspace_id)
);

create table if not exists sessions (
  id text primary key,                      -- sha256 of cookie token
  user_id uuid not null references users(id) on delete cascade,
  workspace_id uuid references workspaces(id),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table if not exists login_attempts (
  id bigserial primary key,
  email text not null,
  ip text not null,
  ts timestamptz not null default now()
);

-- ---------- CRM core ----------

create table if not exists leads (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  company_name text not null,
  website text,
  domain text,
  industry text,
  country text,
  company_type text check (company_type in ('corporate_subscriber','sole_trader','partnership','unknown')),
  source text not null default 'manual',
  status text not null default 'new',
  owner_id uuid references users(id),
  score int not null default 0,
  notes text,
  tags text not null default '',
  budget_fit boolean not null default false,
  decision_maker_identified boolean not null default false,
  archived boolean not null default false,
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_leads_ws on leads(workspace_id, archived);
create index if not exists idx_leads_domain on leads(workspace_id, domain);

create table if not exists contacts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  lead_id uuid not null references leads(id) on delete cascade,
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
create index if not exists idx_contacts_ws on contacts(workspace_id);
create index if not exists idx_contacts_email on contacts(workspace_id, lower(business_email));

create table if not exists deal_stages (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  name text not null,
  position int not null,
  probability_default int not null default 10,
  kind text not null default 'open' check (kind in ('open','won','lost'))
);

create table if not exists deals (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  lead_id uuid not null references leads(id) on delete cascade,
  title text not null,
  service text,
  amount numeric not null default 0,
  currency text not null default 'GBP',
  stage text not null default 'New Prospect',
  probability int not null default 10,
  expected_close_date date,
  owner_id uuid references users(id),
  loss_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists activities (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  lead_id uuid references leads(id) on delete cascade,
  deal_id uuid references deals(id) on delete cascade,
  user_id uuid references users(id),
  type text not null,
  channel text,
  summary text not null,
  outcome text,
  timestamp timestamptz not null default now()
);
create index if not exists idx_activities_ws on activities(workspace_id, timestamp);

create table if not exists tasks (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  title text not null,
  description text,
  lead_id uuid references leads(id) on delete cascade,
  assigned_to uuid references users(id),
  due_at timestamptz,
  status text not null default 'open',
  priority text not null default 'medium',
  source text not null default 'manual',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists audits (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  lead_id uuid not null references leads(id) on delete cascade,
  website_url text not null,
  observations_json jsonb not null,
  recommendations_json jsonb not null,
  outreach_angle text,
  ai_model text not null,
  reviewed_by uuid references users(id),
  status text not null default 'draft' check (status in ('draft','approved','rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists templates (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  name text not null,
  category text not null,
  channel text not null default 'email',
  subject text not null default '',
  body text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists outreach_messages (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  lead_id uuid not null references leads(id) on delete cascade,
  contact_id uuid references contacts(id) on delete set null,
  channel text not null default 'email',
  template_id uuid references templates(id),
  subject text not null default '',
  draft text not null,
  approval_status text not null default 'draft',
  sent_at timestamptz,
  reply_status text not null default 'none',
  do_not_contact_blocked boolean not null default false,
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists meetings (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  lead_id uuid references leads(id) on delete cascade,
  deal_id uuid references deals(id) on delete set null,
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

create table if not exists proposals (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  deal_id uuid not null references deals(id) on delete cascade,
  lead_id uuid references leads(id) on delete cascade,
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

create table if not exists clients (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  lead_id uuid references leads(id) on delete set null,
  deal_id uuid references deals(id) on delete set null,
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

create table if not exists onboarding_items (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  client_id uuid not null references clients(id) on delete cascade,
  title text not null,
  status text not null default 'open',
  due_at timestamptz,
  assigned_to uuid references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists invoices (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  client_id uuid not null references clients(id) on delete cascade,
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

-- ---------- Scoring & automation ----------

create table if not exists scoring_rules (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  name text not null,
  field text not null,
  operator text not null default 'equals',
  value text not null default '',
  points int not null default 10,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists automation_rules (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  name text not null,
  trigger text not null,
  conditions_json jsonb not null default '[]',
  actions_json jsonb not null default '[]',
  delay_seconds int not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists automation_runs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  rule_id uuid not null references automation_rules(id) on delete cascade,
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

create table if not exists audit_logs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid references workspaces(id) on delete cascade,
  user_id uuid references users(id),
  action text not null,
  entity text not null,
  entity_id text,
  detail_json jsonb not null default '{}',
  timestamp timestamptz not null default now()
);

create table if not exists notifications (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  message text not null,
  link text,
  read boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists settings (
  workspace_id uuid not null references workspaces(id) on delete cascade,
  key text not null,
  value text not null,
  primary key (workspace_id, key)
);

-- ---------- Row-Level Security (tenant isolation) ----------
-- Helper: the current user's id (from the request JWT or session context set by the API layer).

create or replace function current_user_id() returns uuid
language sql stable as $$
  select nullif(current_setting('app.user_id', true), '')::uuid
$$;

create or replace function is_platform_admin() returns boolean
language sql stable as $$
  select exists (select 1 from users where id = current_user_id() and is_platform_admin = true)
$$;

create or replace function has_workspace_role(target uuid, allowed text[]) returns boolean
language sql stable as $$
  select exists (
    select 1 from memberships
    where user_id = current_user_id() and workspace_id = target
      and status = 'active' and role = any(allowed)
  )
$$;

alter table leads enable row level security;
alter table contacts enable row level security;
alter table deals enable row level security;
alter table activities enable row level security;
alter table tasks enable row level security;
alter table audits enable row level security;
alter table templates enable row level security;
alter table outreach_messages enable row level security;
alter table meetings enable row level security;
alter table proposals enable row level security;
alter table clients enable row level security;
alter table onboarding_items enable row level security;
alter table invoices enable row level security;
alter table scoring_rules enable row level security;
alter table automation_rules enable row level security;
alter table automation_runs enable row level security;
alter table audit_logs enable row level security;
alter table notifications enable row level security;
alter table memberships enable row level security;

-- Generic per-table policies: members see & write only their workspace's rows.
-- (Write policies further restrict by role inside the application layer; analysts
-- are read-only there. Platform admins bypass for support — every access is logged.)

do $$
declare t text;
begin
  foreach t in array array['leads','contacts','deals','activities','tasks','audits','templates',
    'outreach_messages','meetings','proposals','clients','onboarding_items','invoices',
    'scoring_rules','automation_rules','automation_runs','audit_logs','notifications','memberships']
  loop
    execute format('
      create policy %1$I_select on %1$I for select
        using (is_platform_admin() or has_workspace_role(workspace_id, array[''owner'',''manager'',''executive'',''analyst'']));
      create policy %1$I_insert on %1$I for insert
        with check (is_platform_admin() or has_workspace_role(workspace_id, array[''owner'',''manager'',''executive'']));
      create policy %1$I_update on %1$I for update
        using (is_platform_admin() or has_workspace_role(workspace_id, array[''owner'',''manager'',''executive'']));
      create policy %1$I_delete on %1$I for delete
        using (is_platform_admin() or has_workspace_role(workspace_id, array[''owner'',''manager'']));',
      t);
  end loop;
end $$;

-- Supabase Auth note: if you migrate auth to Supabase Auth, replace current_user_id()
-- with auth.uid() and drop the local users/sessions tables in favour of auth.users.
-- API keys (OPENAI_API_KEY etc.) belong in server-side environment variables only.
