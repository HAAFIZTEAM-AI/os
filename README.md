# Growzenix SalesOS

Multi-tenant **CRM + AI Sales Assistant + Automation Platform** — MVP built per the
Growzenix SalesOS Developer Brief (internal use first, multi-agency SaaS-ready).

## Features (MVP)

- 🔐 **Secure multi-tenant foundation** — workspaces, roles (owner/manager/executive/analyst),
  scrypt auth, rate-limited login, audit trail, tested tenant isolation
- 🗂 **CRM & sales pipeline** — leads, contacts, activities, deals with drag-and-drop kanban,
  weighted & unweighted pipeline value, stage history
- 📥 **Lead Finder** — manual entry + CSV import (auto column mapping, invalid-row reports,
  duplicate detection by domain/email); configurable lead scoring
- 🤖 **AI Research & Website Audit** — factual drafts with source labels (“manual review
  required”), never invents metrics; human approval before use; OpenAI or built-in generator
- ✉️ **Outreach Center** — templates, AI drafts, approval flow, sent log, reply tracking,
  do-not-contact suppression
- ⚡ **Automation engine** — 8 seeded workflows (lead → task, audit → draft, no-reply →
  follow-up, meeting → stage, proposal → follow-up, deal won → onboarding, invoice due →
  notify), idempotent runs, retry limits, pause/resume, execution logs
- 💷 **Finance tracking** — invoices, cash collected, outstanding/overdue, MRR
  (recurring retainers only), deal forecast — GBP & USD tracked separately (no live FX)
- 📊 **Dashboard & reports** — funnel, source & team performance, revenue by month
- 🏢 **SaaS-ready** — platform super admin, workspace plans (billing in Phase 2),
  Postgres schema with Row-Level Security included

## Quick start

```bash
npm install
npm run dev        # http://localhost:3000
```

The demo database seeds automatically. Login: **owner@growzenix.com / Demo1234!**
(more demo roles in [docs/SETUP.md](docs/SETUP.md)).

```bash
npm test           # 15 automated tests (isolation, RBAC, CSV, automation, finance)
npm run typecheck
```

## Docs

- [docs/SETUP.md](docs/SETUP.md) — install, env vars, production deployment
- [docs/USER_GUIDE.md](docs/USER_GUIDE.md) — how the product works
- [docs/HANDOVER.md](docs/HANDOVER.md) — acceptance mapping, security notes, backup/restore, launch checklist
- [supabase/schema.sql](supabase/schema.sql) — production PostgreSQL schema + RLS policies

## Tech

Next.js 14 · TypeScript · Tailwind CSS · SQLite (`node:sqlite`) · OpenAI-ready AI provider
abstraction · custom automation rules engine. Brand: navy `#03152C`, blue `#2563EB`.
