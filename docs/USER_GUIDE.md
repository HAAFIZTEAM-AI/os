# Growzenix SalesOS — User Guide (MVP)

## Daily flow

1. **Dashboard** — leads, pipeline value (weighted & unweighted), meetings, follow-ups,
   cash collected, outstanding invoices and MRR at a glance. Opening the dashboard also
   runs the due-check automations (overdue invoices, no-reply follow-ups).
2. **Leads** — search/filter by company, status, owner, source, industry. Bulk actions:
   assign owner, tag, archive. Open a lead for the full picture (contacts, timeline,
   deals, tasks, audits, outreach).
3. **Lead Finder / Import** — CSV import with automatic column mapping, invalid-row
   reporting and duplicate detection (by domain and email, inside your workspace only).
   Manual entry is on **+ New lead**. No scraping tools are included or permitted.
4. **AI Research & Audit** — open a lead → add any facts you verified on the live site →
   **Generate AI Audit**. The draft only uses what you provide and never invents traffic,
   rankings or revenue. Findings carry a source URL or “manual review required”.
   Approve or reject; approval can auto-create an outreach draft (automation).
5. **Outreach Center** — generate an AI draft from a template + one specific observation,
   edit it, save for approval, approve, then send manually (or via a connected provider
   later). Sent messages log to the activity timeline. Reply status is tracked manually.
   **Do-not-contact** is enforced on save and on send.
6. **Pipeline** — drag-and-drop kanban across the default stages. Every move is written
   to the lead timeline. Dropping into **Won** creates the client + onboarding checklist.
7. **Tasks** — overdue / today / upcoming / completed, including automation follow-ups.
8. **Meetings** — schedule with meeting link + booking link; mark **Confirmed** to fire
   the meeting-booked automation (deal stage + prep reminder).
9. **Proposals** — draft → sent → accepted/rejected with amount, validity and file URL.
10. **Clients / Onboarding** — checklist: welcome → agreement → invoice → access →
    kickoff → delivery handoff. One-time projects are excluded from MRR.
11. **Invoices** — record invoices, mark paid (with payment reference). GBP and USD are
    always shown separately (no live FX).
12. **Reports** — source performance, team performance, funnel, revenue by month, activity.
13. **Settings** — agency profile & timezone, users/roles, message templates, lead scoring
    rules, AI settings/approval mode, automations (pause/resume + execution log), audit log.

## Automations (seeded starter workflows)

| Trigger | Condition | Action |
|---|---|---|
| Lead created | source = website_form | assign owner, create task, notify |
| Lead status changed | status = qualified | create AI-audit task |
| Audit approved | — | create outreach draft (needs human approval) |
| Outreach logged | no reply after 4 days | create follow-up task |
| Meeting booked | booking confirmed | update deal stage + reminder task |
| Proposal sent | — | create proposal follow-up task |
| Deal won | — | create client + onboarding checklist |
| Invoice due | past due & unpaid | notify account owner |

Safety: duplicate jobs are prevented (idempotency keys), retries are capped at 3 with
failure logs, runs use the workspace timezone, rules can be paused, and **emails are
never auto-sent** — the engine only creates drafts for human approval.

## Compliance reminders (UK outreach)

- Record the **data source** and **lawful basis** on every contact (corporate subscriber
  vs sole trader/partnership rules differ under PECR).
- Every marketing message must carry sender identity + a simple opt-out;
  do-not-contact requests suppress outreach immediately.
- These are technical controls, not legal advice — validate UK ICO/UK GDPR/PECR
  requirements with legal review before launch.

## Role limits

| Role | Can do |
|---|---|
| Owner / Admin | everything in the workspace incl. users & settings |
| Sales Manager | + templates, automations, finance |
| Sales Executive | work leads, deals, tasks, meetings, outreach, audits |
| Analyst | read-only dashboards & reports |
| Platform Super Admin | manage workspaces/plans (all access audited) |
