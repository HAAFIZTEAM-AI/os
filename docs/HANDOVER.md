# Growzenix SalesOS — Handover Document

## 1. Deliverables checklist (Brief §17)

- [x] Source code repository (this repo — single Next.js app, TypeScript, Tailwind)
- [x] Environment variable list — see `docs/SETUP.md` §5 (share secrets securely, never via code)
- [x] Setup instructions — `docs/SETUP.md`
- [x] Basic user guide — `docs/USER_GUIDE.md`
- [x] Database schema (SQLite MVP runtime + production PostgreSQL/Supabase with RLS)
- [x] Automated tests for the security-critical logic (`tests/core.test.ts`, 15 tests)
- [ ] Deployment access & database ownership — to be handed over at launch (Section 6)

## 2. Architecture summary

| Layer | MVP choice | Production target |
|---|---|---|
| Frontend | Next.js 14 App Router + React 18 + Tailwind (brand #03152C / #2563EB) | same, deploy on Vercel |
| Backend | Next.js route handlers via one central router (`src/lib/router.ts`) with per-route RBAC | same |
| Database | SQLite (`node:sqlite`) — file `data/salesos.db`, WAL mode | PostgreSQL (Supabase) — `supabase/schema.sql` |
| Auth | Email/password, scrypt-hashed, server-side sessions (SHA-256 token hashes), rate-limited login | same or Supabase Auth |
| AI | Provider abstraction (`src/lib/ai/`): OpenAI when `OPENAI_API_KEY` set, otherwise compliant local draft generator | same |
| Automation | Rules engine with triggers/conditions/actions, idempotency keys, capped retries, execution logs | + visual builder (Phase 2) |
| Email | Manual send + sent-log; approval required by default | SMTP/API provider abstraction (Phase 2) |

### Key security properties (tested in `tests/core.test.ts`)

- **Tenant isolation**: every tenant table carries `workspace_id`; every query is scoped;
  Postgres RLS policies provided in `supabase/schema.sql`. Agency B cannot see Agency A data.
- **RBAC matrix**: analyst read-only; executive works records; manager manages
  templates/automations/finance; owner manages users/settings; platform admin is separate and audited.
- **Passwords**: scrypt + per-user salt; never stored or logged in plain text.
- **Sessions**: opaque cookie tokens; only SHA-256 hashes stored in DB; revocable.
- **Login rate limit**: 5 failed attempts per email+IP per 15 minutes.
- **Audit trail**: logins, record changes, exports, sends, DNC changes, role changes, admin actions.
- **AI guardrails**: no fabricated metrics; source labels on findings; human approval required.
- **Outreach suppression**: do-not-contact is enforced before any send; blocked sends are logged.
- **Secrets**: API keys live only in server-side env vars.

## 3. Acceptance-criteria mapping (Brief §17 milestones)

| Milestone | Delivered |
|---|---|
| M1 Foundation | Login, forgot/reset password, workspaces, roles, navigation, tenant isolation test ✓ |
| M2 CRM | Lead/contact/deal CRUD, CSV import (mapping, invalid rows, duplicates), search/filters, pipeline with stage history ✓ |
| M3 AI | URL-based audit draft, factual outputs with source labels/limitations, human approval flow ✓ |
| M4 Automation | 8 tested workflows incl. task/reminder creation, retry & error logs, pause/resume ✓ |
| M5 Launch | Dashboard, finance tracking (GBP/USD split, MRR, outstanding), responsive UI, docs, tests ✓ |

## 4. Testing status

- `npm test` — 15 automated tests: multi-tenant data model, RBAC matrix, password hashing,
  lead scoring, CSV pipeline, automation conditions + idempotency + workspace scoping,
  invoice sweeps, MRR maths, DB integrity.
- Manual QA checklist (Brief §19) — performed against the running app:
  - Agency A user cannot see Agency B data ✓ (verified via API + UI)
  - Role permissions enforced ✓ (analyst write → 403)
  - CSV import handles duplicates/invalid rows safely ✓
  - Lead CRUD + pipeline movement work ✓
  - AI audit contains no fabricated metrics ✓ (generator design + prompt rules)
  - Automation does not duplicate jobs ✓ (idempotency tests)
  - Do-not-contact blocks sends ✓ (verified via API)
  - Timezone handled via workspace setting (Europe/London / Asia/Karachi demo) ✓
  - Secrets not in code ✓

## 5. Backup & restore (MVP)

- The SQLite file `data/salesos.db` is the whole database. Daily backup =
  copy the file (plus `-wal`/`-shm` if present) or `sqlite3 data/salesos.db ".backup backup.db"`.
- Restore = replace the file and restart the app.
- **Production (Supabase/Postgres)**: use Supabase daily backups + point-in-time recovery;
  test a restore before launch and document the date.

## 6. Launch checklist (before real data / real outreach)

- [ ] Change all seeded passwords; disable demo users.
- [ ] Deploy Postgres (`supabase/schema.sql`), verify RLS with two test tenants.
- [ ] HTTPS only; set `COOKIE_SECURE=true`.
- [ ] Configure the email provider; keep approval mode = human.
- [ ] Security review + tenant-isolation test on the deployed environment.
- [ ] Privacy policy, terms, data-processing terms (UK GDPR), retention/deletion policy.
- [ ] Subscription billing (Phase 2 — Starter/Growth/Agency plans).
- [ ] Workspace data export & account deletion process tested.

## 7. Workspace data export & account deletion

- **Export**: Leads → Export CSV (permitted fields). Full workspace export: run
  `sqlite3 data/salesos.db ".dump"` filtered by `workspace_id`, or the SQL queries in
  `src/lib/schema.sql` (a full JSON export endpoint can be added in Phase 2).
- **Deletion**: deleting a lead hard-deletes its contacts, activities, tasks, audits,
  outreach, meetings, proposals and deals (see `src/lib/handlers/leads.ts`). Workspace
  deletion is a platform-admin operation: remove the workspace row (cascades in Postgres)
  and log it. Define your retention period before launch.
