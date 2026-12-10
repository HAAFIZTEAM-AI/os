# rlsDrift allowlist — why these policies are "not in any migration"

tenant-guard's `drift` proof does **static** analysis of migration files. The
tenant policies below are created **dynamically** inside `DO $$ ... format(...)`
loops in `supabase/migrations/20261210000002_rls_policies.sql` (see its "generic
tenant policy set" and "clients & invoices: tenant CRUD + AAL2" sections), so the
static scanner cannot see the CREATE POLICY text and reports them as drift.

They ARE migration-managed (applied by `supabase db reset` in CI), verified live
(tests A-G, pgTAP 11/11), and audited by rls-doctor. The allowlist in
`tenant-guard.config.json` (`rlsDrift.allowlist`) records exactly these
loop-generated policies so the drift proof stays green while still catching any
genuinely out-of-band policy added later.
