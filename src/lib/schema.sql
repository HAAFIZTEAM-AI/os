-- Growzenix SalesOS - SQLite schema (MVP runtime database)
-- Mirrors the entity list in the Developer Brief section 5.
-- Every tenant-owned table includes workspace_id for multi-tenant isolation.

PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS workspaces (
  id TEXT PRIMARY KEY,
  agency_name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  plan TEXT NOT NULL DEFAULT 'starter',          -- starter | growth | agency
  status TEXT NOT NULL DEFAULT 'active',         -- active | suspended
  timezone TEXT NOT NULL DEFAULT 'Europe/London',
  currency_default TEXT NOT NULL DEFAULT 'GBP',
  logo_url TEXT,
  email_settings_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  is_super_admin INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',         -- active | disabled
  reset_token_hash TEXT,
  reset_token_expires TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS memberships (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  role TEXT NOT NULL,                            -- owner | manager | executive | analyst
  invited_by TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL,
  UNIQUE (user_id, workspace_id)
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,                           -- sha256 of the cookie token
  user_id TEXT NOT NULL REFERENCES users(id),
  workspace_id TEXT REFERENCES workspaces(id),   -- active workspace context
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS login_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL,
  ip TEXT NOT NULL,
  ts TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS leads (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  company_name TEXT NOT NULL,
  website TEXT,
  domain TEXT,
  industry TEXT,
  country TEXT,
  company_type TEXT,                             -- corporate_subscriber | sole_trader | partnership | unknown
  source TEXT NOT NULL DEFAULT 'manual',         -- manual | csv_import | website_form | referral | linkedin | ads
  status TEXT NOT NULL DEFAULT 'new',            -- new | contacted | qualified | proposal | won | lost | archived
  owner_id TEXT REFERENCES users(id),
  score INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  tags TEXT NOT NULL DEFAULT '',
  budget_fit INTEGER NOT NULL DEFAULT 0,
  decision_maker_identified INTEGER NOT NULL DEFAULT 0,
  archived INTEGER NOT NULL DEFAULT 0,
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_leads_ws ON leads(workspace_id, archived);
CREATE INDEX IF NOT EXISTS idx_leads_domain ON leads(workspace_id, domain);

CREATE TABLE IF NOT EXISTS contacts (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  lead_id TEXT NOT NULL REFERENCES leads(id),
  name TEXT NOT NULL,
  job_title TEXT,
  business_email TEXT,
  phone TEXT,
  linkedin_url TEXT,
  data_source TEXT,                              -- where the data came from (compliance)
  lawful_basis_notes TEXT,
  do_not_contact INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_contacts_ws ON contacts(workspace_id);
CREATE INDEX IF NOT EXISTS idx_contacts_email ON contacts(workspace_id, business_email);

CREATE TABLE IF NOT EXISTS deal_stages (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  name TEXT NOT NULL,
  position INTEGER NOT NULL,
  probability_default INTEGER NOT NULL DEFAULT 10,
  kind TEXT NOT NULL DEFAULT 'open'              -- open | won | lost
);

CREATE TABLE IF NOT EXISTS deals (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  lead_id TEXT NOT NULL REFERENCES leads(id),
  title TEXT NOT NULL,
  service TEXT,
  amount REAL NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'GBP',          -- GBP | USD (kept separate, no live FX)
  stage TEXT NOT NULL DEFAULT 'New Prospect',
  probability INTEGER NOT NULL DEFAULT 10,
  expected_close_date TEXT,
  owner_id TEXT REFERENCES users(id),
  loss_reason TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_deals_ws ON deals(workspace_id, stage);

CREATE TABLE IF NOT EXISTS activities (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  lead_id TEXT,
  deal_id TEXT,
  user_id TEXT,
  type TEXT NOT NULL,                            -- note | call | email | status_change | stage_change | system | import
  channel TEXT,                                  -- email | linkedin | call | meeting | system
  summary TEXT NOT NULL,
  outcome TEXT,
  timestamp TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_activities_ws ON activities(workspace_id, timestamp);
CREATE INDEX IF NOT EXISTS idx_activities_lead ON activities(lead_id, timestamp);

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  title TEXT NOT NULL,
  description TEXT,
  lead_id TEXT REFERENCES leads(id),
  assigned_to TEXT REFERENCES users(id),
  due_at TEXT,
  status TEXT NOT NULL DEFAULT 'open',           -- open | done | cancelled
  priority TEXT NOT NULL DEFAULT 'medium',       -- low | medium | high
  source TEXT NOT NULL DEFAULT 'manual',         -- manual | automation
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tasks_ws ON tasks(workspace_id, status, due_at);

CREATE TABLE IF NOT EXISTS audits (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  lead_id TEXT NOT NULL REFERENCES leads(id),
  website_url TEXT NOT NULL,
  observations_json TEXT NOT NULL,               -- [{section, finding, source_label}]
  recommendations_json TEXT NOT NULL,            -- [{title, detail, service}]
  outreach_angle TEXT,
  ai_model TEXT NOT NULL,
  reviewed_by TEXT REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'draft',          -- draft | approved | rejected
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS templates (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  name TEXT NOT NULL,
  category TEXT NOT NULL,                        -- initial_outreach | audit_followup | meeting_invite | proposal_followup | no_response | custom
  channel TEXT NOT NULL DEFAULT 'email',
  subject TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS outreach_messages (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  lead_id TEXT NOT NULL REFERENCES leads(id),
  contact_id TEXT REFERENCES contacts(id),
  channel TEXT NOT NULL DEFAULT 'email',         -- email | linkedin
  template_id TEXT REFERENCES templates(id),
  subject TEXT NOT NULL DEFAULT '',
  draft TEXT NOT NULL,
  approval_status TEXT NOT NULL DEFAULT 'draft', -- draft | pending_approval | approved | rejected | sent
  sent_at TEXT,
  reply_status TEXT NOT NULL DEFAULT 'none',     -- none | replied | no_reply | bounced | meeting_booked
  do_not_contact_blocked INTEGER NOT NULL DEFAULT 0,
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS meetings (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  lead_id TEXT REFERENCES leads(id),
  deal_id TEXT REFERENCES deals(id),
  title TEXT NOT NULL,
  start_at TEXT NOT NULL,
  end_at TEXT,
  timezone TEXT NOT NULL DEFAULT 'Europe/London',
  attendee TEXT,
  meeting_link TEXT,
  booking_link TEXT,
  notes TEXT,
  outcome TEXT,
  booking_status TEXT NOT NULL DEFAULT 'scheduled', -- scheduled | confirmed | completed | cancelled | no_show
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS proposals (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  deal_id TEXT NOT NULL REFERENCES deals(id),
  lead_id TEXT REFERENCES leads(id),
  version INTEGER NOT NULL DEFAULT 1,
  amount REAL NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'GBP',
  status TEXT NOT NULL DEFAULT 'draft',          -- draft | sent | viewed | accepted | rejected | expired
  file_url TEXT,
  sent_at TEXT,
  valid_until TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS clients (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  lead_id TEXT REFERENCES leads(id),
  deal_id TEXT REFERENCES deals(id),
  name TEXT NOT NULL,
  services TEXT NOT NULL DEFAULT '',
  scope TEXT NOT NULL DEFAULT '',
  promised_deadline TEXT,
  retainer_amount REAL NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'GBP',
  billing_cycle TEXT NOT NULL DEFAULT 'none',    -- none | monthly | quarterly | yearly (MRR only from monthly+)
  status TEXT NOT NULL DEFAULT 'onboarding',     -- onboarding | active | paused | churned
  onboarded_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS onboarding_items (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  client_id TEXT NOT NULL REFERENCES clients(id),
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  due_at TEXT,
  assigned_to TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS invoices (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  client_id TEXT NOT NULL REFERENCES clients(id),
  invoice_number TEXT NOT NULL,
  amount REAL NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'GBP',
  issue_date TEXT,
  due_date TEXT,
  status TEXT NOT NULL DEFAULT 'unpaid',         -- unpaid | paid | overdue | cancelled
  paid_at TEXT,
  payment_reference TEXT,
  notes TEXT,
  is_recurring_retainer INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS scoring_rules (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  name TEXT NOT NULL,
  field TEXT NOT NULL,                           -- industry | website | budget_fit | decision_maker_identified | company_type | source
  operator TEXT NOT NULL DEFAULT 'equals',       -- equals | contains | not_empty | in
  value TEXT NOT NULL DEFAULT '',
  points INTEGER NOT NULL DEFAULT 10,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS automation_rules (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  name TEXT NOT NULL,
  trigger TEXT NOT NULL,                         -- lead_created | lead_status_changed | audit_approved | outreach_logged | meeting_booked | proposal_sent | deal_won | invoice_due
  conditions_json TEXT NOT NULL DEFAULT '[]',    -- [{field, operator, value}]
  actions_json TEXT NOT NULL DEFAULT '[]',       -- [{type, ...params}]
  delay_seconds INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS automation_runs (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  rule_id TEXT NOT NULL REFERENCES automation_rules(id),
  record_id TEXT NOT NULL,
  record_type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'success',        -- success | failed | skipped
  attempts INTEGER NOT NULL DEFAULT 1,
  idempotency_key TEXT NOT NULL UNIQUE,
  result_summary TEXT,
  started_at TEXT NOT NULL,
  completed_at TEXT,
  error_log TEXT
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  workspace_id TEXT,
  user_id TEXT,
  action TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id TEXT,
  detail_json TEXT NOT NULL DEFAULT '{}',
  timestamp TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_ws ON audit_logs(workspace_id, timestamp);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  message TEXT NOT NULL,
  link TEXT,
  read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  workspace_id TEXT NOT NULL,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  PRIMARY KEY (workspace_id, key)
);
