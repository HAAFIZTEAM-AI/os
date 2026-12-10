# Growzenix SalesOS — Setup Guide

## 1. What this is

A web-based, multi-tenant SalesOS: CRM, lead management, AI-assisted website audits,
outreach management, follow-ups, sales pipeline, meetings, proposals, client onboarding
and revenue tracking — built as an MVP per the Growzenix Developer Brief.

## 2. Requirements

- Node.js 20+ (developed on Node 22 — uses the built-in `node:sqlite` module, zero native deps)
- npm 10+

## 3. Install & run

```bash
npm install
npm run dev          # http://localhost:3000 (binds 0.0.0.0)
```

The SQLite database (`data/salesos.db`) is created and **seeded with demo data on first boot**.

```bash
npm test             # vitest: tenant isolation, RBAC, scoring, CSV, automation idempotency, finance maths
npm run typecheck    # tsc --noEmit
npm run build && npm start   # production build
```

## 4. Demo logins (all passwords `Demo1234!`)

| Email | Role |
|---|---|
| `admin@platform.com` | Platform Super Admin |
| `owner@growzenix.com` | Agency Owner / Admin (Growzenix) |
| `manager@growzenix.com` | Sales Manager |
| `james@growzenix.com` / `sara@growzenix.com` | Sales Executive |
| `analyst@growzenix.com` | Read-only / Analyst |
| `owner@agencyb.com` | Owner of “Agency B” (tenant-isolation demo) |

## 5. Environment variables (server-side only — never commit these)

| Variable | Purpose | Default |
|---|---|---|
| `SALESOS_DB_PATH` | SQLite database file path | `data/salesos.db` |
| `OPENAI_API_KEY` | Enables live OpenAI audit/outreach generation | unset → built-in local draft generator |
| `OPENAI_MODEL` | OpenAI model | `gpt-4o-mini` |
| `COOKIE_SECURE` | `true` to mark the session cookie Secure (use behind HTTPS) | `false` |
| `APP_URL` | Public base URL (used in password-reset links) | — |
| `MVP_SHOW_RESET_LINK` | `true` returns the reset link in the API response (dev convenience) | `false` |

## 6. Production deployment (recommended: Vercel + Supabase)

1. Create a Supabase project and run `supabase/schema.sql` (PostgreSQL schema + RLS policies).
2. Point the data layer at Postgres (the queries in `src/lib/db.ts` are plain SQL; swap the
   `node:sqlite` driver for `pg`/`postgres.js` and keep the same schema names).
3. Deploy to Vercel (or equivalent): set the environment variables above, enable HTTPS.
4. Configure a daily DB backup (Supabase does this by default) and test a restore.
5. Change ALL seeded passwords before any real data is stored.

## 7. What is intentionally NOT in the MVP

Per brief §18: no unlimited scraping, no autonomous sending, no WhatsApp/LinkedIn bots,
no advanced visual workflow builder, no full accounting/HR, no native mobile apps, no
public self-serve billing (Phase 2). Email provider integration is manual/limited until
the CRM core is stable — see `docs/USER_GUIDE.md`.
