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

## 🚀 Go LIVE for FREE (Phase 1 — zero cost, zero paid tiers)

Phase 1 mein kuch bhi paid/usage-based nahi: hosting Vercel **Hobby** (free),
database Supabase **Free**, CI GitHub Actions **free** (public repo = unlimited
minutes), domain `https://<app>.vercel.app` (free subdomain), AI drafts
built-in free generator.

> ⚠️ Vercel Hobby sirf **non-commercial** use ke liye hai (ToS, Nov 2026).
> Client/commercial launch = Phase 2 (Pro + custom domain + paid DB).

### 1. Vercel pe import (2 minute)
1. [vercel.com](https://vercel.com) → **Add New Project** → repo
   `HAAFIZTEAM-AI/os` import karo (Next.js auto-detect, koi config file nahi chahiye).
2. Environment Variables (Production + Preview):

   | Variable | Value | Kahan se |
   |---|---|---|
   | `SUPABASE_URL` | `https://<project-ref>.supabase.co` | Supabase dashboard → Settings → API |
   | `SUPABASE_SECRET_KEY` | `sb_secret_…` (service role, server-only) | wahi page |
   | `COOKIE_SECURE` | `true` | fixed |
   | `APP_URL` | `https://<aapka-app>.vercel.app` | Vercel ka domain |

   `OPENAI_API_KEY` **mat set karo** (Phase 1 = free built-in AI drafts).
3. **Deploy** dabao — build ko DB ki zaroorat nahi (sab pages dynamic), runtime
   pe apne aap connect ho jata hai. Pehli request pe demo data auto-seed hota hai.

### 2. Database ko FREE mein hamesha zinda rakho (important!)

Supabase Free projects **7 din low activity pe PAUSE** ho jate hain. Is repo mein
`db-keepalive` workflow hai (free GitHub Actions cron) jo **roz** 5 real queries
marta hai — research mein 4-5 dinn ke sparse pings bhi fail hue the, isliye daily
pattern use kiya hai. Sirf 2 cheezein karni hain:

1. GitHub repo → **Settings → Secrets and variables → Actions** → 2 secrets add karo:
   `SUPABASE_URL` (same as above) + `SUPABASE_ANON_KEY` (Supabase dashboard → API →
   `anon` / `publishable` key — ye public key hoti hai, phir bhi secret rakho).
2. **Actions** tab → `db-keepalive` workflow → **Enable** karo (aur pehli dafa
   `Run workflow` se test kar lo — green = done).

Workflow khud mahine mein ek marker commit bhi karta hai (public repo mein 60 din
baad GitHub scheduled workflows disable kar deta hai — us se bachne ke liye).

### Phase 2 (paid — abhi hata diye hain)
- Custom domain (~$10–15/yr) + Vercel Pro ($20/mo) — commercial use ke liye zaroori
- Supabase Pro (~$25/mo) — pause khatam, backups/SLA
- OpenAI API (usage-based) — smarter AI drafts (built-in generator free hai)
- Transactional email at scale, Stripe payments (abhi stub hain)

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
