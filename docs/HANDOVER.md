# HANDOVER — Growzenix SalesOS

**Brief:** `Growzenix_SalesOS_Developer_Brief_English/_Roman_Urdu.pdf` (pages 4–32).
**Stack:** Next.js 16.5.1 (App Router, RSC, API routes) · Supabase Postgres (RLS, pgTAP) · Tailwind CSS 3 · Vitest 5.

---

## 1. What was built

### MVP (all 21 pages, one repo)

Auth + multi-tenant workspaces (two agencies + platform admin), dashboard,
leads (CRUD/filters/CSV import-export), lead detail (profile, activity
timeline, deals, tasks, AI website audit, outreach drafts, meetings),
pipeline kanban, contacts, tasks, meetings, outreach + templates, proposals,
clients + onboarding, invoices + billing (Stripe **links stubbed**, no real
Stripe integration), automation rules, scoring rules, AI settings, users &
roles, workspaces admin, audit log, reports.

### Security foundation (this phase)

See `docs/evidence/rls-live-tests.md`, `docs/evidence/security-definer-audit.md`
and the PR description for raw outputs. Summary:

- **DB:** SQLite removed; Supabase Postgres only. Schema in
  `supabase/schema.sql` (25 tables), applied via
  `supabase/migrations/` to project `nkltljfgsqiydpjaketg`.
- **RLS:** enabled on all 25 tables with tenant policies; tests A–G pass live
  (cross-tenant read/update/delete invisible, forged-ID insert errors 42501,
  anon sees nothing); pgTAP suite 11/11.
- **Function hardening:** `fn_user_org_ids` uses `(select auth.uid())` and
  `SET search_path=''`; zero SECURITY DEFINER functions; grants revoked from
  PUBLIC for anon/authenticated/service_role (EXECUTE only where needed).
- **App:** every query scoped by `workspace_id` from the verified session
  (`src/lib/data.ts`); server actions reject forged ids; CSRF (Origin:null →
  403), SSRF-safe fetch, security headers, XSS-safe rendering, MFA (TOTP) for
  super_admin/owner, login rate limit (5/15min → 429), log redaction,
  append-only audit log (DB trigger), tenant-scoped storage paths, AI output
  draft-only.
- **CI:** `.github/workflows/security-gate.yml` blocks merges: npm ci →
  npm audit (moderate) → rls-doctor (offline + live) → tenant-guard (static +
  live proofs) → `supabase test db` → npm test. `scripts/e2e-supabase.sh`
  smoke-tests the running app (CSRF/headers/rate limit).

## 2. Removed / changed vs earlier plan

- **SQLite (`src/lib/db.ts`, `data/*.db`) — REMOVED.** All reads/writes go
  through `src/lib/supabase.ts` (service-role, server-only).
- Supabase Auth is **not** used for login; the app keeps its own session
  table (`sessions`) and bcrypt passwords. RLS keys are injected in tests
  via `set local request.jwt.claim.*`. This is documented and tested.
- Stripe payments remain **stubbed** (per the MVP scope decision).
- Kanban drag-and-drop (Playwright, dnd-kit) is **in_progress** — the board
  renders columns/cards; drag persistence not yet implemented.

## 2b. Phase 1 — 100% FREE stack (live deployment)

Everything in Phase 1 is free-tier only: Vercel Hobby (`*.vercel.app`,
non-commercial per ToS), Supabase Free, GitHub Actions (public repo =
unlimited minutes), built-in AI drafts (no OpenAI). Paid/usage-based items
(custom domain, Vercel Pro, Supabase Pro, OpenAI API, email at scale,
Stripe) are deferred to Phase 2 and disabled by default
(`.env.example` Phase-2 block must stay empty).

**DB pause protection (required manual step):** Supabase pauses Free projects
after ~7 days of low activity. The `db-keepalive` workflow pings the database
daily (5 reads; field-tested that sparse pings still got paused) and commits a
monthly marker (public repos: scheduled workflows auto-disable after 60 idle
days). Setup: add repo secrets `SUPABASE_URL` + `SUPABASE_ANON_KEY`, then
enable + manually run the `db-keepalive` workflow once.

## 3. Manual steps (new deployment)

1. Create a Supabase project (or reuse one), keep credentials in
   `.env.local` (`SUPABASE_URL`, `SUPABASE_SECRET_KEY` = service_role key).
   Never commit them.
2. Apply migrations: `supabase/migrations/*.sql` in order (or
   `supabase db reset` from the repo), or point CI at a project where the
   schema is already applied.
3. Seed demo data: `npm run dev` seeds automatically when the DB is empty
   (`src/lib/seed.ts`), or run the seed script manually.
4. Set `SESSION_SECRET`, `COOKIE_SECURE=true` in production, and
   `APP_URL` for the e2e script.
5. For MFA: owners/super-admins are prompted at first login with an
   authenticator secret (`otpauth://` URL). `MFA_ENFORCE=false` disables
   enforcement if needed.

## 4. Demo logins (password `Demo1234!`)

`owner@agencya.com`, `manager@agencya.com`, `james@agencya.com`,
`sara@agencya.com`, `analyst@agencya.com`, `owner@agencyb.com`,
`admin@platform.com`.

## 5. Tests & evidence

- `npm test` — 44 passing (security, MFA/RFC-6238 TOTP, AI draft, storage,
  core logic) + 2 skipped (live-DB suite, needs `SUPABASE_URL` +
  `SUPABASE_SECRET_KEY`).
- `supabase test db` — pgTAP `supabase/tests/rls_test.sql` (11 tests).
- Live evidence (raw): `docs/evidence/rls-live-tests.md`,
  `docs/evidence/security-definer-audit.md`, PR description.
- `scripts/verify-deps.sh` — pinned deps verified on npm, `npm audit` clean
  (0 vulnerabilities).
- `scripts/e2e-supabase.sh` — smoke against a running app + DB.

## 6. Known gaps (be honest)

- **App↔DB end-to-end** is exercised in CI (`supabase start` + e2e script),
  not in this sandbox (no egress to the live DB). Feature list marks these
  `code-complete-pending-live-e2e` — do NOT flip to `done` until the e2e
  script passes against a real deployment.
- `schema.sql` is the reviewed artifact; migrations are the applied source of
  truth. Keep them in sync when editing.
- Kanban drag-and-drop is `in_progress`.
