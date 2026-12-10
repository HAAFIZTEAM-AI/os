import {
  seedInsert as insert, getLead, listContactsByLead, listTemplates, newId, nowIso, isSeeded, updateLead,
} from './data';
import { hashPassword } from './auth';
import { computeScore, loadScoringRules } from './scoring';
import { normalizeDomain } from './csv';
import { DEFAULT_STAGES, ONBOARDING_CHECKLIST, type Lead } from './types';

/**
 * Demo seed for the MVP: two workspaces so tenant isolation is demonstrable.
 * Runs automatically on first boot when the database is empty.
 * Demo login: owner@growzenix.com / Demo1234!  (see README)
 */

const DAYS = (n: number) => new Date(Date.now() + n * 86400000).toISOString();

export async function seedIfEmpty(): Promise<void> {
  try {
    await seedIfEmptyInner();
  } catch (e) {
    // Boot must not crash when the database is unreachable (e.g. misconfigured
    // env or network outage) — log loudly and let pages surface their own errors.
    console.error('[seed] skipped:', e instanceof Error ? e.message : e);
  }
}

async function seedIfEmptyInner(): Promise<void> {
  if (await isSeeded()) return;
  const now = nowIso();
  console.log('[seed] Seeding Growzenix SalesOS demo data...');

  // ---- Users ----
  const pw = hashPassword('Demo1234!');
  const users: Record<string, string> = {};
  const mkUser = async (key: string, email: string, name: string, superAdmin = false): Promise<string> => {
    const id = newId('usr');
    users[key] = id;
    await insert('users', {
      id, email, password_hash: pw, name, is_super_admin: superAdmin,
      status: 'active', reset_token_hash: null, reset_token_expires: null, created_at: now, updated_at: now,
    });
    return id;
  };
  await mkUser('super', 'admin@platform.com', 'Platform Super Admin', true);
  await mkUser('owner', 'owner@growzenix.com', 'Alex Morgan');
  await mkUser('manager', 'manager@growzenix.com', 'Priya Shah');
  await mkUser('exec1', 'james@growzenix.com', 'James Wilson');
  await mkUser('exec2', 'sara@growzenix.com', 'Sara Khan');
  await mkUser('analyst', 'analyst@growzenix.com', 'Tom Brown');
  await mkUser('b_owner', 'owner@agencyb.com', 'Bilal Ahmed');

  // ---- Workspaces ----
  const wsGrowzenix = newId('ws');
  await insert('workspaces', {
    id: wsGrowzenix, agency_name: 'Growzenix', slug: 'growzenix', plan: 'growth', status: 'active',
    timezone: 'Europe/London', currency_default: 'GBP', logo_url: null,
    email_settings_json: JSON.stringify({ from_name: 'Growzenix Sales', reply_to: 'hello@growzenix.com', approval_mode: 'human' }),
    created_at: now, updated_at: now,
  });
  const wsAgencyB = newId('ws');
  await insert('workspaces', {
    id: wsAgencyB, agency_name: 'Agency B (Demo Isolation)', slug: 'agency-b', plan: 'starter', status: 'active',
    timezone: 'Asia/Karachi', currency_default: 'USD', logo_url: null,
    email_settings_json: JSON.stringify({ from_name: 'Agency B', reply_to: 'hello@agencyb.com', approval_mode: 'human' }),
    created_at: now, updated_at: now,
  });

  const mkMember = async (userId: string, wsId: string, role: string): Promise<void> => {
    await insert('memberships', {
      id: newId('mem'), user_id: userId, workspace_id: wsId, role,
      invited_by: null, status: 'active', created_at: now,
    });
  };
  await mkMember(users.owner, wsGrowzenix, 'owner');
  await mkMember(users.manager, wsGrowzenix, 'manager');
  await mkMember(users.exec1, wsGrowzenix, 'executive');
  await mkMember(users.exec2, wsGrowzenix, 'executive');
  await mkMember(users.analyst, wsGrowzenix, 'analyst');
  await mkMember(users.b_owner, wsAgencyB, 'owner');

  // ---- Deal stages (both workspaces) ----
  for (const wsId of [wsGrowzenix, wsAgencyB]) {
    await Promise.all(DEFAULT_STAGES.map(async (s, i) => {
      await insert('deal_stages', {
        id: newId('stg'), workspace_id: wsId, name: s.name,
        position: i, probability_default: s.probability, kind: s.kind,
      });
    }));
  }

  // ---- Scoring rules (Growzenix: target UK businesses) ----
  const scoring = [
    { name: 'Target industry', field: 'industry', operator: 'in', value: 'ecommerce,saas,healthcare,construction,professional services', points: 20 },
    { name: 'Has website', field: 'website', operator: 'not_empty', value: '', points: 15 },
    { name: 'Budget fit confirmed', field: 'budget_fit', operator: 'equals', value: 'yes', points: 25 },
    { name: 'Decision maker identified', field: 'decision_maker_identified', operator: 'equals', value: 'yes', points: 25 },
    { name: 'Corporate subscriber (UK)', field: 'company_type', operator: 'equals', value: 'corporate_subscriber', points: 15 },
    { name: 'Referral / LinkedIn source', field: 'source', operator: 'in', value: 'referral,linkedin', points: 10 },
  ];
  for (const r of scoring) {
    await insert('scoring_rules', {
      id: newId('scr'), workspace_id: wsGrowzenix, ...r, active: true, created_at: now, updated_at: now,
    });
  }

  // ---- Templates ----
  const templates = [
    { name: 'Initial outreach', category: 'initial_outreach', subject: 'Quick idea for {{company}}', body: 'Hi {{contact_name}},\n\nI was looking at {{website}} and {{observation}}.\n\nWe help {{industry}} businesses turn more of their existing traffic into enquiries. Happy to share the three ideas we would test first.\n\nWould a 15-minute call this week work?\n\nBest,\n{{sender_name}}\n{{sender_company}}\n\n(If you would rather not hear from us, reply "unsubscribe" and we will remove you immediately.)' },
    { name: 'Audit follow-up', category: 'audit_followup', subject: 'Your website audit for {{company}}', body: 'Hi {{contact_name}},\n\nI have prepared a short draft audit for {{website}} — three quick wins we spotted.\n\n{{observation}}\n\nHappy to walk you through it for 15 minutes.\n\nBest,\n{{sender_name}}\n\n(Reply "unsubscribe" to opt out.)' },
    { name: 'Meeting invitation', category: 'meeting_invite', subject: '15 minutes for {{company}}?', body: 'Hi {{contact_name}},\n\nFollowing up on my last message — shall we grab 15 minutes to walk through the ideas for {{company}}?\n\nHere is my booking link: {{booking_link}}\n\nBest,\n{{sender_name}}' },
    { name: 'Proposal follow-up', category: 'proposal_followup', subject: 'Any questions on the proposal?', body: 'Hi {{contact_name}},\n\nJust checking whether you had a chance to review the proposal for {{company}}. Happy to adjust scope or phasing.\n\nBest,\n{{sender_name}}' },
    { name: 'No-response follow-up', category: 'no_response', subject: 'Should I close the file, {{contact_name}}?', body: 'Hi {{contact_name}},\n\nI have not heard back so I assume priorities changed. Should I close the file, or would later in the quarter be better?\n\nBest,\n{{sender_name}}\n\n(Reply "unsubscribe" to opt out.)' },
  ];
  for (const t of templates) {
    await insert('templates', {
      id: newId('tpl'), workspace_id: wsGrowzenix, channel: 'email', ...t, created_at: now, updated_at: now,
    });
  }

  // ---- Automation rules (the 8 workflows from the brief) ----
  const automations = [
    {
      name: 'Website form lead -> assign + task', trigger: 'lead_created',
      conditions: [{ field: 'source', operator: 'equals', value: 'website_form' }],
      actions: [
        { type: 'assign_owner', owner_id: users.manager },
        { type: 'create_task', title: 'Qualify new website lead: {{company_name}}', assigned_to: users.manager, due_in_days: 1, priority: 'high' },
        { type: 'notify', user_id: users.owner, message: 'New website form lead: {{company_name}}', link: '/leads' },
      ],
    },
    {
      name: 'Lead qualified -> create AI audit task', trigger: 'lead_status_changed',
      conditions: [{ field: 'status', operator: 'equals', value: 'qualified' }],
      actions: [{ type: 'create_task', title: 'Generate AI audit for {{company_name}}', due_in_days: 1, priority: 'high' }],
    },
    {
      name: 'Audit approved -> draft outreach', trigger: 'audit_approved',
      conditions: [],
      actions: [{ type: 'create_outreach_draft', channel: 'email', subject: 'Quick idea for {{company_name}}', body: 'Hi,\n\nWe reviewed {{website}} and have a few specific ideas.\n\nBest,\nGrowzenix' }],
    },
    {
      name: 'No reply after 4 days -> follow-up task', trigger: 'outreach_logged',
      conditions: [{ field: 'no_reply', operator: 'equals', value: 'yes' }],
      actions: [{ type: 'create_followup_task', title: 'No reply yet — follow up with {{company_name}}' }],
    },
    {
      name: 'Meeting booked -> update deal + reminder', trigger: 'meeting_booked',
      conditions: [],
      actions: [
        { type: 'update_deal_stage', stage: 'Meeting Booked' },
        { type: 'create_task', title: 'Prepare for meeting with {{company_name}}', due_in_days: 1, priority: 'high' },
      ],
    },
    {
      name: 'Proposal sent -> follow up if quiet', trigger: 'proposal_sent',
      conditions: [],
      actions: [{ type: 'create_task', title: 'Proposal follow-up: {{company_name}}', due_in_days: 3, priority: 'medium' }],
    },
    {
      name: 'Deal won -> client onboarding checklist', trigger: 'deal_won',
      conditions: [],
      actions: [{ type: 'create_onboarding_checklist' }],
    },
    {
      name: 'Invoice due & unpaid -> notify owner', trigger: 'invoice_due',
      conditions: [],
      actions: [{ type: 'notify', user_id: users.owner, message: 'Invoice overdue for {{company_name}}', link: '/invoices' }],
    },
  ];
  for (const a of automations) {
    await insert('automation_rules', {
      id: newId('rul'), workspace_id: wsGrowzenix, name: a.name, trigger: a.trigger,
      conditions_json: JSON.stringify(a.conditions), actions_json: JSON.stringify(a.actions),
      delay_seconds: 0, active: true, created_at: now, updated_at: now,
    });
  }

  // ---- Leads + contacts (Growzenix) ----
  interface LeadSeed {
    key: string; company: string; website: string; industry: string; country: string;
    type: string; source: string; status: string; owner: string; notes: string; tags: string;
    budget?: boolean; dm?: boolean;
    contacts: { name: string; title: string; email: string; phone: string; linkedin?: string; dnc?: boolean }[];
  }
  const leadSeeds: LeadSeed[] = [
    {
      key: 'l1', company: 'BrightRetail Ltd', website: 'https://brightretail.co.uk', industry: 'ecommerce',
      country: 'United Kingdom', type: 'corporate_subscriber', source: 'linkedin', status: 'qualified', owner: 'exec1',
      notes: 'Fast-growing homeware brand, 40+ SKUs. Owner open to SEO + CRO.', tags: 'priority,uk', budget: true, dm: true,
      contacts: [
        { name: 'Emma Clarke', title: 'Managing Director', email: 'emma@brightretail.co.uk', phone: '+44 7700 900123', linkedin: 'linkedin.com/in/emmaclarke' },
        { name: 'Ryan Doyle', title: 'Head of E-commerce', email: 'ryan@brightretail.co.uk', phone: '+44 7700 900124' },
      ],
    },
    {
      key: 'l2', company: 'PeakSaaS', website: 'https://peaksaas.io', industry: 'saas',
      country: 'United Kingdom', type: 'corporate_subscriber', source: 'website_form', status: 'new', owner: 'manager',
      notes: 'B2B SaaS, requested a website audit via the form.', tags: 'inbound', budget: true, dm: false,
      contacts: [{ name: 'Daniel Okafor', title: 'Growth Lead', email: 'daniel@peaksaas.io', phone: '+44 7700 900201' }],
    },
    {
      key: 'l3', company: 'GreenField Dental', website: 'https://greenfielddental.co.uk', industry: 'healthcare',
      country: 'United Kingdom', type: 'sole_trader', source: 'referral', status: 'contacted', owner: 'exec2',
      notes: 'Referred by BrightRetail. Private dental practice, wants more bookings.', tags: 'referral', dm: true,
      contacts: [{ name: 'Dr. Hannah Price', title: 'Principal Dentist', email: 'hannah@greenfielddental.co.uk', phone: '+44 7700 900301' }],
    },
    {
      key: 'l4', company: 'UrbanBuild Construction', website: 'https://urbanbuild.group', industry: 'construction',
      country: 'United Kingdom', type: 'corporate_subscriber', source: 'manual', status: 'proposal', owner: 'exec1',
      notes: 'Regional builder. Proposal for web redesign + SEO sent.', tags: 'high-value', budget: true, dm: true,
      contacts: [{ name: 'Mark Evans', title: 'Commercial Director', email: 'mark@urbanbuild.group', phone: '+44 7700 900401' }],
    },
    {
      key: 'l5', company: 'Lex & Co Solicitors', website: 'https://lexandco.co.uk', industry: 'professional services',
      country: 'United Kingdom', type: 'partnership', source: 'ads', status: 'qualified', owner: 'exec2',
      notes: 'Law firm, 3 offices. Interested in local SEO.', tags: 'local-seo', dm: true,
      contacts: [{ name: 'Sarah Bennett', title: 'Partner', email: 'sarah@lexandco.co.uk', phone: '+44 7700 900501' }],
    },
    {
      key: 'l6', company: 'PureSkin Clinic', website: 'https://pureskinclinic.uk', industry: 'healthcare',
      country: 'United Kingdom', type: 'sole_trader', source: 'linkedin', status: 'contacted', owner: 'exec1',
      notes: 'Aesthetics clinic. Owner active on LinkedIn.', tags: 'smb', dm: true,
      contacts: [{ name: 'Dr. Amira Khan', title: 'Founder', email: 'amira@pureskinclinic.uk', phone: '+44 7700 900601' }],
    },
    {
      key: 'l7', company: 'NovaLogistics', website: 'https://novalogistics.com', industry: 'logistics',
      country: 'United Kingdom', type: 'corporate_subscriber', source: 'manual', status: 'new', owner: 'exec2',
      notes: 'Freight company, dated website.', tags: 'redesign', dm: false,
      contacts: [{ name: 'Peter Novak', title: 'Ops Manager', email: 'peter@novalogistics.com', phone: '+44 7700 900701' }],
    },
    {
      key: 'l8', company: 'The Coffee Foundry', website: 'https://coffeefoundry.co.uk', industry: 'hospitality',
      country: 'United Kingdom', type: 'sole_trader', source: 'referral', status: 'won', owner: 'exec1',
      notes: 'Coffee roastery + 2 cafes. Signed for SEO + content.', tags: 'retainer', budget: true, dm: true,
      contacts: [{ name: 'Luca Romano', title: 'Owner', email: 'luca@coffeefoundry.co.uk', phone: '+44 7700 900801' }],
    },
    {
      key: 'l9', company: 'FinBridge Advisory', website: 'https://finbridge.uk', industry: 'professional services',
      country: 'United Kingdom', type: 'corporate_subscriber', source: 'website_form', status: 'qualified', owner: 'manager',
      notes: 'Financial advisory. Inbound audit request.', tags: 'inbound,finance', budget: true, dm: true,
      contacts: [{ name: 'Olivia Grant', title: 'Marketing Manager', email: 'olivia@finbridge.uk', phone: '+44 7700 900901' }],
    },
    {
      key: 'l10', company: 'SportEdge Gym', website: 'https://sportedgegym.co.uk', industry: 'fitness',
      country: 'United Kingdom', type: 'sole_trader', source: 'ads', status: 'lost', owner: 'exec2',
      notes: 'Went with a cheaper freelancer. Keep warm.', tags: 'nurture', dm: true,
      contacts: [{ name: 'Jake Turner', title: 'Owner', email: 'jake@sportedgegym.co.uk', phone: '+44 7700 900010' }],
    },
    {
      key: 'l11', company: 'Harbour Hotels', website: 'https://harbourhotels.co.uk', industry: 'hospitality',
      country: 'United Kingdom', type: 'corporate_subscriber', source: 'linkedin', status: 'contacted', owner: 'exec1',
      notes: 'Boutique hotel group (4 sites).', tags: 'multi-site', dm: false,
      contacts: [{ name: 'Grace Miller', title: 'Group GM', email: 'grace@harbourhotels.co.uk', phone: '+44 7700 900011' }],
    },
    {
      key: 'l12', company: 'EduSpark Academy', website: 'https://eduspark.academy', industry: 'education',
      country: 'United Kingdom', type: 'corporate_subscriber', source: 'manual', status: 'new', owner: 'exec2',
      notes: 'Online tutoring platform. Found via LinkedIn research.', tags: 'edtech', dm: true,
      contacts: [{ name: 'Nadia Rahman', title: 'CEO', email: 'nadia@eduspark.academy', phone: '+44 7700 900012' }],
    },
  ];

  const leadIds: Record<string, string> = {};
  const leadRows: Lead[] = [];
  for (const s of leadSeeds) {
    const id = newId('led');
    leadIds[s.key] = id;
    const domain = normalizeDomain(s.website);
    await insert('leads', {
      id, workspace_id: wsGrowzenix, company_name: s.company, website: s.website, domain,
      industry: s.industry, country: s.country, company_type: s.type, source: s.source, status: s.status,
      owner_id: users[s.owner], score: 0, notes: s.notes, tags: s.tags,
      budget_fit: !!s.budget, decision_maker_identified: !!s.dm,
      archived: false, created_by: users.owner,
      created_at: DAYS(-40 + Math.floor(Math.random() * 30)), updated_at: now,
    });
    leadRows.push(await getLead(wsGrowzenix, id) as unknown as Lead);
    for (const c of s.contacts) {
      await insert('contacts', {
        id: newId('con'), workspace_id: wsGrowzenix, lead_id: id, name: c.name, job_title: c.title,
        business_email: c.email, phone: c.phone, linkedin_url: c.linkedin ?? null,
        data_source: 'manual research (LinkedIn / website)', lawful_basis_notes:
          s.type === 'corporate_subscriber'
            ? 'B2B corporate subscriber outreach - legitimate interests; identity & opt-out in every message'
            : 'Sole trader/partnership - PECR applies; confirm soft opt-in or consent before marketing email',
        do_not_contact: !!c.dnc, created_at: now, updated_at: now,
      });
    }
  }

  // Apply scoring
  const rules = await loadScoringRules(wsGrowzenix);
  for (const l of leadRows) {
    const { score } = computeScore(l, rules);
    await updateLead(wsGrowzenix, l.id, { score } as never);
  }

  // ---- Deals ----
  const dealSeeds = [
    { lead: 'l1', title: 'SEO retainer - BrightRetail', service: 'SEO', amount: 18000, currency: 'GBP', stage: 'Meeting Booked', owner: 'exec1', close: 21, prob: 65 },
    { lead: 'l4', title: 'Website redesign + SEO', service: 'Web Design & Development', amount: 25000, currency: 'GBP', stage: 'Proposal Sent', owner: 'exec1', close: 28, prob: 75 },
    { lead: 'l5', title: 'Local SEO - 3 offices', service: 'SEO', amount: 12000, currency: 'GBP', stage: 'Negotiation', owner: 'exec2', close: 14, prob: 85 },
    { lead: 'l6', title: 'Social + Paid Ads', service: 'Paid Ads', amount: 9600, currency: 'GBP', stage: 'Interested', owner: 'exec1', close: 35, prob: 55 },
    { lead: 'l8', title: 'SEO + Content retainer', service: 'Content Marketing', amount: 14400, currency: 'GBP', stage: 'Won', owner: 'exec1', close: -10, prob: 100 },
    { lead: 'l9', title: 'Website audit + CRO', service: 'Conversion Rate Optimisation', amount: 7500, currency: 'GBP', stage: 'Qualified', owner: 'manager', close: 30, prob: 20 },
    { lead: 'l3', title: 'SEO for dental practice', service: 'SEO', amount: 6000, currency: 'GBP', stage: 'Contacted', owner: 'exec2', close: 40, prob: 40 },
    { lead: 'l7', title: 'Website modernisation', service: 'Web Design & Development', amount: 15000, currency: 'GBP', stage: 'New Prospect', owner: 'exec2', close: 55, prob: 10 },
    { lead: 'l10', title: 'Gym lead-gen campaign', service: 'Paid Ads', amount: 4800, currency: 'GBP', stage: 'Lost', owner: 'exec2', close: -5, prob: 0, loss: 'Price - chose freelancer' },
  ];
  const dealIds: Record<string, string> = {};
  await Promise.all(dealSeeds.map(async (d, i) => {
    const id = newId('del');
    dealIds[d.lead] = id;
    await insert('deals', {
      id, workspace_id: wsGrowzenix, lead_id: leadIds[d.lead], title: d.title, service: d.service,
      amount: d.amount, currency: d.currency, stage: d.stage, probability: d.prob,
      expected_close_date: DAYS(d.close), owner_id: users[d.owner], loss_reason: (d as { loss?: string }).loss ?? null,
      created_at: DAYS(-35 + i * 3), updated_at: now,
    });
    await insert('activities', {
      id: newId('act'), workspace_id: wsGrowzenix, lead_id: leadIds[d.lead], deal_id: id,
      user_id: users[d.owner], type: 'stage_change', channel: 'system',
      summary: `Deal "${d.title}" created at stage ${d.stage}`, outcome: null, timestamp: DAYS(-35 + i * 3),
    });
  }));

  // ---- Activities ----
  const activities = [
    { lead: 'l1', user: 'exec1', type: 'call', channel: 'call', summary: 'Intro call with Emma - discussed SEO + CRO priorities', outcome: 'meeting_booked', at: -8 },
    { lead: 'l1', user: 'exec1', type: 'email', channel: 'email', summary: 'Sent audit follow-up email with 3 quick wins', outcome: 'replied', at: -6 },
    { lead: 'l2', user: 'manager', type: 'note', channel: 'system', summary: 'Website form submission received - audit requested', outcome: null, at: -2 },
    { lead: 'l4', user: 'exec1', type: 'email', channel: 'email', summary: 'Proposal v1 sent for web redesign + SEO', outcome: 'sent', at: -5 },
    { lead: 'l5', user: 'exec2', type: 'call', channel: 'call', summary: 'Negotiation call - asked for 3-office discount', outcome: 'in_progress', at: -3 },
    { lead: 'l8', user: 'exec1', type: 'note', channel: 'system', summary: 'Deal won - onboarding checklist created', outcome: null, at: -10 },
  ];
  for (const a of activities) {
    await insert('activities', {
      id: newId('act'), workspace_id: wsGrowzenix, lead_id: leadIds[a.lead], deal_id: dealIds[a.lead] ?? null,
      user_id: users[a.user], type: a.type, channel: a.channel, summary: a.summary,
      outcome: a.outcome, timestamp: DAYS(a.at),
    });
  }

  // ---- Tasks ----
  const tasks = [
    { title: 'Prepare BrightRetail audit walkthrough', lead: 'l1', user: 'exec1', due: 1, pri: 'high' },
    { title: 'Generate AI audit for PeakSaaS', lead: 'l2', user: 'manager', due: 0, pri: 'high' },
    { title: 'Follow up: Lex & Co negotiation', lead: 'l5', user: 'exec2', due: -1, pri: 'high' },
    { title: 'Send proposal follow-up to UrbanBuild', lead: 'l4', user: 'exec1', due: 2, pri: 'medium' },
    { title: 'Book kickoff - The Coffee Foundry', lead: 'l8', user: 'exec1', due: 3, pri: 'medium' },
    { title: 'Research NovaLogistics tech stack', lead: 'l7', user: 'exec2', due: 5, pri: 'low' },
  ];
  for (const t of tasks) {
    await insert('tasks', {
      id: newId('tsk'), workspace_id: wsGrowzenix, title: t.title, description: null,
      lead_id: leadIds[t.lead], assigned_to: users[t.user], due_at: DAYS(t.due),
      status: 'open', priority: t.pri, source: 'manual', created_at: now, updated_at: now,
    });
  }

  // ---- Meetings ----
  const meetings = [
    { title: 'BrightRetail discovery call', lead: 'l1', start: 2, status: 'confirmed', attendee: 'Emma Clarke', link: 'https://meet.growzenix.com/brightretail' },
    { title: 'Lex & Co proposal review', lead: 'l5', start: 4, status: 'scheduled', attendee: 'Sarah Bennett', link: 'https://meet.growzenix.com/lexco' },
    { title: 'Coffee Foundry kickoff', lead: 'l8', start: 6, status: 'scheduled', attendee: 'Luca Romano', link: 'https://meet.growzenix.com/coffeefoundry' },
    { title: 'UrbanBuild pitch (completed)', lead: 'l4', start: -7, status: 'completed', attendee: 'Mark Evans', link: 'https://meet.growzenix.com/urbanbuild', outcome: 'Positive - wants proposal' },
  ];
  for (const m of meetings) {
    await insert('meetings', {
      id: newId('mtg'), workspace_id: wsGrowzenix, lead_id: leadIds[m.lead], deal_id: dealIds[m.lead] ?? null,
      title: m.title, start_at: DAYS(m.start), end_at: DAYS(m.start) /* +30min conceptually */,
      timezone: 'Europe/London', attendee: m.attendee, meeting_link: m.link,
      booking_link: 'https://cal.growzenix.com/demo', notes: null,
      outcome: (m as { outcome?: string }).outcome ?? null, booking_status: m.status,
      created_at: now, updated_at: now,
    });
  }

  // ---- Proposals ----
  await insert('proposals', {
    id: newId('prp'), workspace_id: wsGrowzenix, deal_id: dealIds.l4, lead_id: leadIds.l4, version: 1,
    amount: 25000, currency: 'GBP', status: 'sent', file_url: 'https://files.growzenix.com/proposals/urbanbuild-v1.pdf',
    sent_at: DAYS(-5), valid_until: DAYS(25), created_at: now, updated_at: now,
  });
  await insert('proposals', {
    id: newId('prp'), workspace_id: wsGrowzenix, deal_id: dealIds.l5, lead_id: leadIds.l5, version: 2,
    amount: 12000, currency: 'GBP', status: 'draft', file_url: null,
    sent_at: null, valid_until: DAYS(30), created_at: now, updated_at: now,
  });

  // ---- Clients + onboarding + invoices ----
  const clientId = newId('cli');
  await insert('clients', {
    id: clientId, workspace_id: wsGrowzenix, lead_id: leadIds.l8, deal_id: dealIds.l8,
    name: 'The Coffee Foundry', services: 'SEO, Content Marketing',
    scope: '12-month retainer: 8 articles/month, technical SEO, local SEO for 2 cafes',
    promised_deadline: DAYS(14), retainer_amount: 1200, currency: 'GBP', billing_cycle: 'monthly',
    status: 'active', onboarded_at: DAYS(-8), created_at: now, updated_at: now,
  });
  await Promise.all(ONBOARDING_CHECKLIST.map(async (title, i) => {
    await insert('onboarding_items', {
      id: newId('onb'), workspace_id: wsGrowzenix, client_id: clientId, title,
      status: i < 3 ? 'done' : 'open', due_at: DAYS(-7 + i * 2), assigned_to: users.exec1, created_at: now, updated_at: now,
    });
  }));
  const clientId2 = newId('cli');
  await insert('clients', {
    id: clientId2, workspace_id: wsGrowzenix, lead_id: null, deal_id: null,
    name: 'Oakwood Interiors', services: 'Web Design & Development',
    scope: 'One-time website project', promised_deadline: DAYS(30),
    retainer_amount: 0, currency: 'GBP', billing_cycle: 'none',
    status: 'active', onboarded_at: DAYS(-120), created_at: now, updated_at: now,
  });
  // historical invoices for revenue reporting
  const invSeed = [
    { client: clientId, num: 'INV-2026-041', amount: 1200, cur: 'GBP', issue: -32, due: -2, status: 'paid', paid: -3, ref: 'STRIPE-8891', rec: 1 },
    { client: clientId, num: 'INV-2026-052', amount: 1200, cur: 'GBP', issue: -2, due: 28, status: 'unpaid', paid: null, ref: null, rec: 1 },
    { client: clientId2, num: 'INV-2026-018', amount: 4500, cur: 'GBP', issue: -115, due: -85, status: 'paid', paid: -88, ref: 'BANK-TF-2211', rec: 0 },
    { client: clientId2, num: 'INV-2026-053', amount: 3500, cur: 'GBP', issue: -20, due: -5, status: 'unpaid', paid: null, ref: null, rec: 0 },
    { client: clientId, num: 'INV-2026-031', amount: 1200, cur: 'GBP', issue: -62, due: -32, status: 'paid', paid: -30, ref: 'STRIPE-7210', rec: 1 },
  ];
  for (const iv of invSeed) {
    await insert('invoices', {
      id: newId('inv'), workspace_id: wsGrowzenix, client_id: iv.client, invoice_number: iv.num,
      amount: iv.amount, currency: iv.cur, issue_date: DAYS(iv.issue), due_date: DAYS(iv.due),
      status: iv.status, paid_at: iv.paid !== null ? DAYS(iv.paid) : null, payment_reference: iv.ref,
      notes: null, is_recurring_retainer: iv.rec, created_at: now, updated_at: now,
    });
  }

  // ---- One outreach message (draft awaiting approval) ----
  await insert('outreach_messages', {
    id: newId('out'), workspace_id: wsGrowzenix, lead_id: leadIds.l2,
    contact_id: (await listContactsByLead(wsGrowzenix, leadIds.l2))[0]?.id ?? null,
    channel: 'email', template_id: (await listTemplates(wsGrowzenix)).find((t) => t.category === 'initial_outreach')?.id ?? null,
    subject: 'Quick idea for PeakSaaS',
    draft: 'Hi Daniel,\n\nI saw PeakSaaS requested a website audit - I have already spotted three quick wins on your homepage.\n\nWould a 15-minute walkthrough this week work?\n\nBest,\nAlex - Growzenix\n\n(Reply "unsubscribe" to opt out.)',
    approval_status: 'pending_approval', sent_at: null, reply_status: 'none',
    do_not_contact_blocked: false, created_by: users.manager, created_at: now, updated_at: now,
  });

  // ---- Agency B data (tenant-isolation demo) ----
  const bLead = newId('led');
  await insert('leads', {
    id: bLead, workspace_id: wsAgencyB, company_name: 'Confidential Client B1',
    website: 'https://clientb1.example.com', domain: 'clientb1.example.com', industry: 'retail',
    country: 'Pakistan', company_type: 'unknown', source: 'manual', status: 'new',
    owner_id: users.b_owner, score: 0, notes: 'Agency B private data - must never appear in Growzenix workspace.',
    tags: 'private', budget_fit: false, decision_maker_identified: false, archived: false,
    created_by: users.b_owner, created_at: now, updated_at: now,
  });

  // ---- Notifications ----
  await insert('notifications', {
    id: newId('ntf'), workspace_id: wsGrowzenix, user_id: users.owner,
    message: 'Welcome to Growzenix SalesOS. 8 automation rules are active.', link: '/dashboard', read: false, created_at: now,
  });

  await insert('audit_logs', {
    id: newId('log'), workspace_id: null, user_id: null, action: 'seed', entity: 'system',
    entity_id: null, detail_json: '{"note":"demo data seeded"}', timestamp: now,
  });

  console.log('[seed] Done. Login with owner@growzenix.com / Demo1234!');
}
