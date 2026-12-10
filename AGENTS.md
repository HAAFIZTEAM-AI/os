# AGENTS.md — Growzenix SalesOS

## Design system (mandatory)

The UI is a professional B2B SaaS ("SalesOS") for a UK marketing agency.
Invented metrics, placeholder UI patterns and decorative styling are banned.

### Colour tokens

| Token | Hex | Usage |
|---|---|---|
| navy | `#03152C` | headings, primary nav, high-contrast text |
| brand blue | `#2563EB` | primary actions, links, focus, selected states |
| canvas | `#F8FAFC` | page background |
| border | `#E2E8F0` | card/table/input borders |
| ink-2 | `#64748B` | secondary text |
| success | `#16A34A` | positive states |
| warning | `#D97706` | attention states |
| danger | `#DC2626` | destructive states |

Tokens live in `src/app/globals.css`. Use the CSS variables; do not introduce
ad-hoc colour values in components.

### Banned (hard fail in review)

- purple/violet gradients, any gradient hero backgrounds
- glassmorphism, frosted-glass panels
- neon glow / outer-glow effects
- centred hero with a single big CTA (this is an app, not a landing page)
- three equal feature cards in a row as page layout
- marketing copy like "Unlock the power of…", "Supercharge…", "Seamless…"
- invented metrics or fake numbers ("10x faster", "trusted by 500+ teams")
- emoji as icons — use Lucide (`lucide-react`) only
- nested cards (a card inside a card); use dividers and spacing instead

### Accessibility (hard requirements)

- body text ≥ 4.5:1 contrast against its background
- every interactive element has a visible focus ring (brand blue)
- every input has a real `<label htmlFor>` (or `aria-label` when the label is
  visually replaced)
- status is never conveyed by colour alone (icon or text label too)

## Architecture invariants

- **Multi-tenant**: every query is scoped by `workspace_id` from the verified
  session (`.eq('workspace_id', wsId)` in `src/lib/data.ts`); RLS in Postgres
  is the verified backstop. Never trust ids from request bodies.
- **Database**: Supabase Postgres only. Schema is generated SQL
  (`supabase/schema.sql`), applied as migrations in `supabase/migrations/`.
  Local development may use `supabase start`; SQLite is not used.
- **RLS**: every table has RLS enabled and a tenant policy. Policy test suite:
  `supabase/tests/rls_test.sql` (pgTAP) + `tests/` live suites.
- **Security**: session cookies are HttpOnly + SameSite=Lax (+ Secure in
  production); state-changing requests are same-origin only (CSRF);
  outbound HTTP goes through `safeFetch()` (SSRF guard); secrets only in
  `.env.local` (gitignored) — never in code, logs or chat.
- **AI output is draft-only**: labelled drafts with "manual review required",
  no invented figures (see `src/lib/ai/index.ts`).

## Commands

- `npm run dev` / `npm run build` / `npm test` (vitest)
- `npm run lint`
- `./scripts/verify-deps.sh` — pinned dependency + npm audit gate
- `./scripts/e2e-supabase.sh` — live smoke against a running app + DB
- `supabase test db` — pgTAP suite (CI)

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
