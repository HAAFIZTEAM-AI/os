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

## Quick start (local)

```bash
npm install
cp .env.example .env.local    # fill SUPABASE_URL + SUPABASE_SECRET_KEY (see below)
npm run dev                   # http://localhost:3000
```

The app talks to **Supabase Postgres** (no local SQLite). Apply the schema to your
project with the SQL in `supabase/migrations/` (or `supabase db reset` with the
Supabase CLI). Demo data seeds automatically on first run. Demo logins (password
`Demo1234!`): `owner@agencya.com`, `manager@agencya.com`, `owner@agencyb.com`,
`admin@platform.com` (full list in [docs/HANDOVER.md](docs/HANDOVER.md)).

```bash
npm test              # unit + security suites (44 tests)
npm run build         # production build (29 routes)
./scripts/verify-deps.sh   # pinned deps + npm audit gate
```

## Deploy on Vercel (or any Node host)

1. **Import the repo** in Vercel → framework preset **Next.js** (auto-detected;
   no extra config needed, `vercel.json` is intentionally not required).
2. **Set environment variables** (Project → Settings → Environment Variables):

   | Variable | Value | Required |
   |---|---|---|
   | `SUPABASE_URL` | `https://<project-ref>.supabase.co` | yes |
   | `SUPABASE_SECRET_KEY` | service-role / `sb_secret_…` key (server-only) | yes |
   | `COOKIE_SECURE` | `true` | yes (production) |
   | `APP_URL` | `https://<your-domain>` | yes |
   | `OPENAI_API_KEY` | OpenAI key (optional — built-in draft generator otherwise) | no |
   | `OPENAI_MODEL` | e.g. `gpt-4o-mini` | no |
   | `MFA_ENFORCE` | `false` to disable mandatory MFA for owners | no |

3. **Deploy.** Build needs no database access (all pages are dynamic at request
   time), so the build step always succeeds; the app connects to Supabase at runtime.
4. First request seeds the demo data automatically (or run the seed from a
   one-off job). Set `COOKIE_SECURE=true` — cookies are HttpOnly + SameSite=Lax.

**Security note:** the `SUPABASE_SECRET_KEY` must only ever live in Vercel env
settings (or `.env.local` locally) — never in the repo. The CI workflow
(`.github/workflows/security-gate.yml`) is a blocking merge gate (npm audit,
rls-doctor, tenant-guard, pgTAP, unit tests).

## Docs

- [docs/SETUP.md](docs/SETUP.md) — install, env vars, production deployment
- [docs/USER_GUIDE.md](docs/USER_GUIDE.md) — how the product works
- [docs/HANDOVER.md](docs/HANDOVER.md) — security foundation, manual steps, evidence, gaps
- [AGENTS.md](AGENTS.md) — design-system rules + architecture invariants
- [feature_list.json](feature_list.json) — feature status with evidence links
- [supabase/schema.sql](supabase/schema.sql) — PostgreSQL schema + RLS policies

## Tech

Next.js 16.5.1 (App Router, RSC) · TypeScript · Tailwind CSS · Supabase Postgres
(RLS + pgTAP) · Vitest 5 · OpenAI-ready AI provider abstraction · custom automation
rules engine. Brand: navy `#03152C`, blue `#2563EB`.
