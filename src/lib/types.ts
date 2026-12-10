export type Role = 'super_admin' | 'owner' | 'manager' | 'executive' | 'analyst';

export interface Workspace {
  id: string;
  agency_name: string;
  slug: string;
  plan: string;
  status: string;
  timezone: string;
  currency_default: string;
  logo_url: string | null;
  email_settings_json: string;
  created_at: string;
  updated_at: string;
}

export interface User {
  id: string;
  email: string;
  password_hash: string;
  name: string;
  is_super_admin: number;
  status: string;
  reset_token_hash: string | null;
  reset_token_expires: string | null;
  created_at: string;
  updated_at: string;
}

export interface Membership {
  id: string;
  user_id: string;
  workspace_id: string;
  role: Role;
  invited_by: string | null;
  status: string;
  created_at: string;
}

export interface Lead {
  id: string;
  workspace_id: string;
  company_name: string;
  website: string | null;
  domain: string | null;
  industry: string | null;
  country: string | null;
  company_type: string | null;
  source: string;
  status: string;
  owner_id: string | null;
  score: number;
  notes: string | null;
  tags: string;
  budget_fit: number | boolean;
  decision_maker_identified: number | boolean;
  archived: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface Contact {
  id: string;
  workspace_id: string;
  lead_id: string;
  name: string;
  job_title: string | null;
  business_email: string | null;
  phone: string | null;
  linkedin_url: string | null;
  data_source: string | null;
  lawful_basis_notes: string | null;
  do_not_contact: number;
  created_at: string;
  updated_at: string;
}

export interface Deal {
  id: string;
  workspace_id: string;
  lead_id: string;
  title: string;
  service: string | null;
  amount: number;
  currency: string;
  stage: string;
  probability: number;
  expected_close_date: string | null;
  owner_id: string | null;
  loss_reason: string | null;
  created_at: string;
  updated_at: string;
}

export interface Task {
  id: string;
  workspace_id: string;
  title: string;
  description: string | null;
  lead_id: string | null;
  assigned_to: string | null;
  due_at: string | null;
  status: string;
  priority: string;
  source: string;
  created_at: string;
  updated_at: string;
}

export interface Audit {
  id: string;
  workspace_id: string;
  lead_id: string;
  website_url: string;
  observations_json: string;
  recommendations_json: string;
  outreach_angle: string | null;
  ai_model: string;
  reviewed_by: string | null;
  status: string;
  created_at: string;
  updated_at: string;
}

export interface OutreachMessage {
  id: string;
  workspace_id: string;
  lead_id: string;
  contact_id: string | null;
  channel: string;
  template_id: string | null;
  subject: string;
  draft: string;
  approval_status: string;
  sent_at: string | null;
  reply_status: string;
  do_not_contact_blocked: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export const DEFAULT_STAGES: { name: string; probability: number; kind: 'open' | 'won' | 'lost' }[] = [
  { name: 'New Prospect', probability: 10, kind: 'open' },
  { name: 'Qualified', probability: 20, kind: 'open' },
  { name: 'Audit Prepared', probability: 30, kind: 'open' },
  { name: 'Contacted', probability: 40, kind: 'open' },
  { name: 'Interested', probability: 55, kind: 'open' },
  { name: 'Meeting Booked', probability: 65, kind: 'open' },
  { name: 'Proposal Sent', probability: 75, kind: 'open' },
  { name: 'Negotiation', probability: 85, kind: 'open' },
  { name: 'Won', probability: 100, kind: 'won' },
  { name: 'Lost', probability: 0, kind: 'lost' },
];

export const LEAD_STATUSES = ['new', 'contacted', 'qualified', 'proposal', 'won', 'lost', 'archived'] as const;
export const LEAD_SOURCES = ['manual', 'csv_import', 'website_form', 'referral', 'linkedin', 'ads'] as const;
export const COMPANY_TYPES = ['corporate_subscriber', 'sole_trader', 'partnership', 'unknown'] as const;
export const CURRENCIES = ['GBP', 'USD'] as const;

export const ONBOARDING_CHECKLIST = [
  'Welcome email sent',
  'Agreement signed',
  'First invoice raised',
  'Access request completed',
  'Kickoff meeting scheduled',
  'Project handoff to delivery team',
];
