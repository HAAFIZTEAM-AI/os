import crypto from 'node:crypto';

/**
 * AI provider abstraction (Developer Brief section 7).
 *
 * Rules enforced by the system prompt AND by the local fallback generator:
 *  - Only analyse publicly visible information or information provided by the user.
 *  - NEVER invent traffic, ranking, revenue or conversion figures.
 *  - Every finding carries a source label: the URL reviewed, or "manual review required".
 *  - Output is a DRAFT until a salesperson approves it.
 *
 * Providers:
 *  - openai: used when OPENAI_API_KEY is set (production).
 *  - local-draft: deterministic structured draft built ONLY from user-supplied facts
 *    (used in the MVP sandbox where outbound AI calls are not available).
 */

export interface AuditFinding {
  section: string;
  finding: string;
  source_label: string;
}

export interface AuditRecommendation {
  title: string;
  detail: string;
  service: string;
}

export interface AuditResult {
  observations: AuditFinding[];
  recommendations: AuditRecommendation[];
  outreach_angle: string;
  ai_model: string;
}

export interface OutreachResult {
  subject: string;
  body: string;
  ai_model: string;
}

export interface AuditInput {
  website_url: string;
  company_name: string;
  industry?: string | null;
  country?: string | null;
  user_notes?: string | null;
  services_relevant?: string[]; // e.g. ['SEO','Web Design']
}

const GROWZENIX_SERVICES = [
  'SEO', 'Web Design & Development', 'Paid Ads', 'Social Media Management',
  'Conversion Rate Optimisation', 'Content Marketing', 'Email Marketing',
];

const SYSTEM_PROMPT = `You are a B2B sales research assistant for Growzenix, a UK marketing agency.
Produce a factual website audit draft for a salesperson to review.
Hard rules:
- Only reference information visible on the website or provided by the user.
- Never invent traffic, ranking, revenue, conversion or analytics figures.
- Mark any finding that needs human verification with "manual review required".
- Do not present the audit as a guaranteed SEO diagnosis or professional assurance.
- Keep language concise, professional and specific.`;

function localAudit(input: AuditInput): AuditResult {
  const src = `Source: ${input.website_url}`;
  const manual = 'manual review required';
  const notes = (input.user_notes || '').trim();
  const noteFacts = notes
    ? `Based on information provided by the salesperson: ${notes}`
    : 'No additional information was provided by the salesperson; open the website and verify each point manually.';

  const observations: AuditFinding[] = [
    {
      section: 'Positioning & services',
      finding: `${input.company_name}${input.industry ? ` (industry: ${input.industry})` : ''} — ${noteFacts} Confirm the exact service mix and positioning from the live website (${input.website_url}).`,
      source_label: notes ? src : manual,
    },
    {
      section: 'Design & mobile usability',
      finding: `Visual design, page layout, mobile responsiveness and page speed could not be automatically verified in this environment. Check the homepage and one key service page on desktop and mobile. ${manual}`,
      source_label: manual,
    },
    {
      section: 'SEO basics',
      finding: `Review the page title, meta description, H1/H2 heading structure and robots/indexing indicators of ${input.website_url}. No ranking or traffic data is available to this system and none should be assumed.`,
      source_label: manual,
    },
    {
      section: 'Contact & CTA visibility',
      finding: 'Check whether a clear call-to-action, contact page, phone number and enquiry form are visible within one scroll of the homepage, and how many clicks an enquiry takes.',
      source_label: manual,
    },
    {
      section: 'Social links & brand consistency',
      finding: 'Identify public social profile links in the header/footer and check naming, logo and brand tone consistency across pages.',
      source_label: manual,
    },
  ];

  const recommendations: AuditRecommendation[] = [
    {
      title: 'Strengthen the primary call-to-action',
      detail: 'Make the main enquiry action obvious on every key page (sticky header CTA or end-of-page banner).',
      service: 'Conversion Rate Optimisation',
    },
    {
      title: 'Fix SEO fundamentals',
      detail: 'Ensure each priority page has a unique title tag, a benefit-led meta description and a single clear H1.',
      service: 'SEO',
    },
    {
      title: 'Improve mobile experience',
      detail: 'Test core journeys on a real phone; fix tap-target sizes, font scaling and any horizontal scrolling.',
      service: 'Web Design & Development',
    },
    {
      title: 'Add proof near decision points',
      detail: 'Place testimonials, case studies or client logos next to the main enquiry points to reduce perceived risk.',
      service: 'Content Marketing',
    },
    {
      title: 'Capture lost visitors',
      detail: 'Add a simple lead magnet or follow-up email sequence for visitors who do not enquire immediately.',
      service: 'Email Marketing',
    },
  ].slice(0, 4 + Math.floor(Math.random() * 2)); // 4-5 items per brief

  const angle =
    `Personalised outreach angle for ${input.company_name}: reference one concrete observation from the website ` +
    `(${notes ? 'the salesperson notes are a good starting point' : 'pick a visible CTA or SEO detail after manual review'}), ` +
    `lead with the business impact (enquiries, not rankings), and suggest a 15-minute audit walkthrough. ` +
    `Relevant Growzenix services: ${(input.services_relevant?.length ? input.services_relevant : ['SEO', 'Web Design & Development']).join(', ')}.`;

  return { observations, recommendations, outreach_angle: angle, ai_model: 'local-draft-v1' };
}

async function openaiAudit(input: AuditInput, apiKey: string): Promise<AuditResult> {
  const userPrompt = JSON.stringify(input);
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
      temperature: 0.3,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        {
          role: 'user',
          content: `Create the website audit draft as JSON with keys: observations (array of {section, finding, source_label}), recommendations (array of {title, detail, service}, 3-5 items), outreach_angle (string). Input: ${userPrompt}`,
        },
      ],
    }),
  });
  if (!res.ok) throw new Error(`OpenAI error ${res.status}: ${await res.text()}`);
  const json = await res.json();
  const parsed = JSON.parse(json.choices[0].message.content);
  return {
    observations: parsed.observations ?? [],
    recommendations: parsed.recommendations ?? [],
    outreach_angle: parsed.outreach_angle ?? '',
    ai_model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
  };
}

export async function generateAudit(input: AuditInput): Promise<AuditResult> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (apiKey) {
    try {
      return await openaiAudit(input, apiKey);
    } catch {
      // Fall back to the local generator so the workflow never blocks a salesperson.
      return localAudit(input);
    }
  }
  return localAudit(input);
}

export interface OutreachInput {
  company_name: string;
  contact_name?: string | null;
  industry?: string | null;
  website?: string | null;
  observation?: string | null; // specific observation / service angle
  template_subject?: string | null;
  template_body?: string | null;
  sender_name?: string;
  sender_company?: string;
}

function fillPlaceholders(text: string, input: OutreachInput): string {
  const sender = input.sender_name || 'the Growzenix team';
  const company = input.sender_company || 'Growzenix';
  return text
    .replace(/\{\{\s*contact_name\s*\}\}/g, input.contact_name || 'there')
    .replace(/\{\{\s*company\s*\}\}/g, input.company_name)
    .replace(/\{\{\s*industry\s*\}\}/g, input.industry || 'your industry')
    .replace(/\{\{\s*website\s*\}\}/g, input.website || 'your website')
    .replace(/\{\{\s*observation\s*\}\}/g, input.observation || 'a couple of quick observations from your website')
    .replace(/\{\{\s*sender_name\s*\}\}/g, sender)
    .replace(/\{\{\s*sender_company\s*\}\}/g, company);
}

function localOutreach(input: OutreachInput): OutreachResult {
  const name = input.contact_name ? `Hi ${input.contact_name.split(' ')[0]},` : 'Hi there,';
  const subject = fillPlaceholders(
    input.template_subject || 'Quick idea for {{company}}',
    input,
  );
  const body = fillPlaceholders(
    input.template_body ||
      `${name}\n\nI was looking at {{website}} and {{observation}}.\n\nWe help ${'{{industry}}'} businesses turn more of their existing traffic into enquiries — happy to share the three specific ideas we'd test first, no strings attached.\n\nWould a 15-minute call this week or next work?\n\nBest,\n{{sender_name}}\n{{sender_company}}\n\n(If you'd rather not hear from us, just reply "unsubscribe" and we'll remove you immediately.)`,
    input,
  );
  return { subject, body, ai_model: 'local-draft-v1' };
}

async function openaiOutreach(input: OutreachInput, apiKey: string): Promise<OutreachResult> {
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
      temperature: 0.5,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content:
            'You write concise, human-sounding B2B outreach drafts. Use only facts given by the user. ' +
            'Never invent metrics. Always include sender identity and a simple opt-out line. Return JSON {subject, body}.',
        },
        { role: 'user', content: JSON.stringify(input) },
      ],
    }),
  });
  if (!res.ok) throw new Error(`OpenAI error ${res.status}`);
  const json = await res.json();
  const parsed = JSON.parse(json.choices[0].message.content);
  return {
    subject: parsed.subject || `Quick idea for ${input.company_name}`,
    body: parsed.body || localOutreach(input).body,
    ai_model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
  };
}

export async function generateOutreach(input: OutreachInput): Promise<OutreachResult> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (apiKey) {
    try {
      return await openaiOutreach(input, apiKey);
    } catch {
      return localOutreach(input);
    }
  }
  return localOutreach(input);
}

export function aiSystemRule(): string {
  return SYSTEM_PROMPT;
}

export function providerName(): string {
  return process.env.OPENAI_API_KEY ? `openai:${process.env.OPENAI_MODEL || 'gpt-4o-mini'}` : 'local-draft-v1';
}

export function randomNoteId(): string {
  return crypto.randomBytes(6).toString('hex');
}

export const ALL_GROWZENIX_SERVICES = GROWZENIX_SERVICES;
