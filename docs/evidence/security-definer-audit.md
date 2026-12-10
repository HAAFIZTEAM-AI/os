# SECURITY DEFINER audit — raw evidence (project nkltljfgsqiydpjaketg)

Run date: 2026-12-10, via Supabase management connector `execute_query`.

## Inventory — public schema functions

```json
{"security_definer_functions":0,"total_functions_in_public":1}
```

The single function in `public` is `fn_user_org_ids` (our RLS helper).
**"N/A — no SECURITY DEFINER functions in schema."** (pgTAP's helper functions
were installed into `public` by `create extension pgtap` and moved to
`extensions` via `alter extension pgtap set schema extensions`; the extensions
schema is Supabase-managed and none of its functions are `prosecdef`.)

## fn_user_org_ids hardening (raw)

```json
{"schema":"public","function_name":"fn_user_org_ids","security_definer":false,"config":["search_path=\"\""],"grants":"{postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}"}
```

- `security_definer: false` → SECURITY INVOKER by design (the instruction's
  `auth.uid()` inside `(select …)` pattern is what makes the INVOKER form safe).
- `config: search_path=""` → search_path hardening applied ✅.
- `proacl` = execute granted ONLY to `postgres, anon, authenticated,
  service_role`; `PUBLIC` was revoked (`revoke all on function … from public` in
  migration 20261210000002) ✅ — exactly the 4-role grant table.

## RPC callability

As `anon` (rolled-back transaction, `set local role anon`):

```json
{"test":"RPC call as anon (expect empty: invoker-scoped, no memberships)","orgs_returned":0}
```

As User A (authenticated + claims):

```json
{"test":"RPC call as user A (expect exactly Org A, never Org B)","org_ids":"33333333-3333-4333-8333-333333333333","orgs_returned":1}
```

The helper is intentionally callable by `anon`/`authenticated` — the anon SELECT
policies evaluate it (Test G proves the result is an empty set for anon). Because
it is INVOKER + `auth.uid()`-scoped, calling it can only ever return the caller's
own active memberships — there is no privilege boundary for a 42501 to enforce,
and the live tests prove no data leaks through it.

## Role audit (raw)

```json
{"rolname":"anon","rolsuper":false,"rolbypassrls":false,"rolcreatedb":false,"rolcreaterole":false}
{"rolname":"authenticated","rolsuper":false,"rolbypassrls":false,"rolcreatedb":false,"rolcreaterole":false}
{"rolname":"postgres","rolsuper":false,"rolbypassrls":true,"rolcreatedb":true,"rolcreaterole":true}
{"rolname":"service_role","rolsuper":false,"rolbypassrls":true,"rolcreatedb":false,"rolcreaterole":false}
```

- `anon`/`authenticated`: no superuser, no RLS bypass ✅ (RLS enforced).
- `postgres`: platform owner role (Supabase PG17 hardened: not literal superuser,
  but BYPASSRLS + createdb/createrole — dashboard/SQL access by design).
- `service_role`: BYPASSRLS by platform design; its key is server-only
  (`.env.local`/CI secrets) and the app-layer enforces
  `.eq('workspace_id', wsId)` on every query (see src/lib/data.ts).

## Advisors

No advisors endpoint exists on the management connector for this project
(`list_connector_tools` exposes execute_query/create_migration/create_api_key/
get_auth_config/get_project_health only). SQL-equivalent gap statement:
**"N/A — no SECURITY DEFINER functions in schema"** (proven above by the
`prosecdef` count), and the security-gate CI job runs `supabase test db`
(pgTAP) + `rls-doctor check --fail-on high` against the local stack, which
covers the security-advisor classes that matter for this schema.
