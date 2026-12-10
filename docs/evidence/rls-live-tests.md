# Live RLS acceptance — raw evidence (project nkltljfgsqiydpjaketg)

Run date: 2026-12-10. All statements executed against the live Supabase project
`supabase-bronze-blanket` (ref `nkltljfgsqiydpjaketg`, Postgres 17.6.1.166) via
the Supabase management connector (`execute_query`). Fixture IDs:

| Entity | ID |
|---|---|
| User A | `11111111-1111-4111-8111-111111111111` (member of Org A) |
| User B | `22222222-2222-4222-8222-222222222222` (member of Org B) |
| Org A  | `33333333-3333-4333-8333-333333333333` |
| Org B  | `44444444-4444-4444-8444-444444444444` |
| Lead A | `55555555-5555-4555-8555-555555555555` (Org A) |
| Lead B | `66666666-6666-4666-8666-666666666666` (Org B) |

Fixture seed counts (raw):

```json
{"tbl":"auth.users","count":2},{"tbl":"workspaces","count":2},{"tbl":"users","count":2},{"tbl":"memberships","count":2},{"tbl":"leads","count":2}
```

## RLS enablement on every table (25/25)

```json
{"tablename":"activities","rowsecurity":true},{"tablename":"audit_logs","rowsecurity":true},{"tablename":"audits","rowsecurity":true},{"tablename":"automation_rules","rowsecurity":true},{"tablename":"automation_runs","rowsecurity":true},{"tablename":"clients","rowsecurity":true},{"tablename":"contacts","rowsecurity":true},{"tablename":"deal_stages","rowsecurity":true},{"tablename":"deals","rowsecurity":true},{"tablename":"invoices","rowsecurity":true},{"tablename":"leads","rowsecurity":true},{"tablename":"login_attempts","rowsecurity":true},{"tablename":"meetings","rowsecurity":true},{"tablename":"memberships","rowsecurity":true},{"tablename":"notifications","rowsecurity":true},{"tablename":"onboarding_items","rowsecurity":true},{"tablename":"outreach_messages","rowsecurity":true},{"tablename":"proposals","rowsecurity":true},{"tablename":"scoring_rules","rowsecurity":true},{"tablename":"sessions","rowsecurity":true},{"tablename":"settings","rowsecurity":true},{"tablename":"tasks","rowsecurity":true},{"tablename":"templates","rowsecurity":true},{"tablename":"users","rowsecurity":true},{"tablename":"workspaces","rowsecurity":true}
```

Disabled-RLS finding query `select schemaname, tablename from pg_tables where schemaname in ('public','storage') and rowsecurity=false` → **0 rows**.

Permissive-policy finding query (`qual='true'` or `with_check='true'` on SELECT/UPDATE/DELETE) → **0 rows**. `with_check='true'` anywhere → **0 rows**. The only `qual IS NULL` policies are the 13 INSERT policies, where `USING` is absent by SQL design and every `WITH CHECK` carries the tenant predicate (per the instruction's own note).

## fn_user_org_ids definition (raw)

```sql
CREATE OR REPLACE FUNCTION public.fn_user_org_ids()
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select m.workspace_id
  from public.memberships m
  where m.user_id = (select auth.uid())
    and m.status = 'active'
$function$
```

`auth.uid()` is inside `(select …)` ✅. SECURITY INVOKER (no DEFINER clause).

## Tests A–G

Pattern per test: `begin; set local role authenticated; set local request.jwt.claim.sub='<uuid>'; set local request.jwt.claims='{"sub":"<uuid>","role":"authenticated"}'; … rollback;`

### Test A — org-scope read (expect exactly 1 row)

```json
{"test":"TEST_A: user A sees only Org A leads (expect 1)","visible_leads":1,"visible_names":"RLS Test Lead A"}
```

### Test B — cross-tenant read by id (expect 0 rows)

```json
{"test":"TEST_B: user A read Org B lead by id (expect 0 rows)","rows_seen":0}
```

### Test C — cross-tenant update (0 rows; row unchanged)

`update public.leads set notes = 'hacked-by-user-a' where id = '<Lead B>' returning id;` → `"row_count": 0`. Privileged verify after:

```json
{"test":"TEST_C verify as service_role: Org B lead unchanged","id":"66666666-6666-4666-8666-666666666666","company_name":"RLS Test Lead B","notes":null,"status":"new"}
```

### Test D — cross-tenant insert → ERROR 42501

```text
Failed to run sql query: ERROR: 42501: new row violates row-level security policy for table "leads"
```

### Test E — cross-tenant delete (0 rows; row survives)

Delete attempt → `"row_count": 0`. Privileged verify: both fixture rows present, `notes: null` on both.

### Test F — tenant-hop UPDATE (WITH CHECK)

`update public.leads set workspace_id='<Org B>' where id='<Lead A>' returning id, workspace_id;` →

```text
Failed to run sql query: ERROR: 42501: new row violates row-level security policy for table "leads"
```

The WITH CHECK fired — 0 rows changed. WHERE-variant (`… where id='<Lead A>' and workspace_id='<Org B>'`) → 0 rows. Post-check: Lead A still in Org A:

```json
{"test":"TEST_E/F: fixtures intact (expect both rows, Lead A in Org A, Lead B notes null)","id":"55555555-5555-4555-8555-555555555555","company_name":"RLS Test Lead A","workspace_id":"33333333-3333-4333-8333-333333333333","notes":null,"status":"new"}
```

### Test G — anon sees 0 rows

```json
{"test":"TEST_G: anon user sees leads (expect 0)","rows_seen":0}
```

Also: `{"test":"TEST_G: anon role sees 0 audit logs"}` → 0 (in TAP suite).

## pgTAP suite (supabase/tests/rls_test.sql) — run live

```text
1..11
ok 1 - A: user A sees exactly 1 lead (own org scope)
ok 2 - B: cross-tenant read of Org B lead by id returns 0 rows
ok 3 - C: cross-tenant update returns 0 rows
ok 4 - D: cross-tenant insert raises 42501 (WITH CHECK)
ok 5 - E: cross-tenant delete returns 0 rows
ok 6 - E: target row survives the delete attempt (verified as privileged role)
ok 7 - F: tenant-hop UPDATE raises 42501 - WITH CHECK enforced
ok 8 - F: tenant-hop WHERE-variant returns 0 rows
ok 9 - F: Lead A still belongs to Org A after the hop attempt
ok 10 - G: anon role sees 0 leads
ok 11 - G: anon role sees 0 audit logs
```

## EXPLAIN — index use on 10k rows (Index Scan, no Seq Scan)

10,000 leads inserted into Org A (`EXPLAIN bulk N`), query run as User A, then bulk rows deleted.

```text
Index Scan using idx_leads_ws_arch on leads
  Index Cond: ((workspace_id = '33333333-3333-4333-8333-333333333333'::uuid) AND (archived = false))
  Filter: ((ANY (workspace_id = (hashed SubPlan 1).col1)) AND (company_name = 'EXPLAIN bulk 4242'::text))
```

List-query variant (`order by created_at desc limit 50`):

```text
Limit
  ->  Sort
        Sort Key: leads.created_at DESC
        ->  Index Scan using idx_leads_ws_arch on leads
              Index Cond: ((workspace_id = '33333333-3333-4333-8333-333333333333'::uuid) AND (archived = false))
```

## AAL2 option (clients/invoices UPDATE requires aal2)

```text
AAL2 demo on clients (UPDATE policy requires auth.jwt()->>aal = aal2)
update with aal=aal1 -> rows changed: 0
update with aal=aal2 -> rows changed: 1
```

## Policy matrix (pg_policies, raw)

| table | policies |
|---|---|
| activities | DELETE/INSERT/SELECT/UPDATE |
| audit_logs | INSERT/SELECT (append-only) |
| audits | DELETE/INSERT/SELECT/UPDATE |
| automation_rules | SELECT |
| automation_runs | SELECT |
| clients | DELETE/INSERT/SELECT/UPDATE (UPDATE requires aal2) |
| contacts | DELETE/INSERT/SELECT/UPDATE |
| deal_stages | SELECT |
| deals | DELETE/INSERT/SELECT/UPDATE |
| invoices | DELETE/INSERT/SELECT/UPDATE (UPDATE requires aal2) |
| leads | DELETE/INSERT/SELECT/UPDATE |
| meetings | DELETE/INSERT/SELECT/UPDATE |
| memberships | SELECT (own rows) |
| notifications | SELECT (own rows) |
| onboarding_items | DELETE/INSERT/SELECT/UPDATE |
| outreach_messages | DELETE/INSERT/SELECT/UPDATE |
| proposals | DELETE/INSERT/SELECT/UPDATE |
| scoring_rules | SELECT |
| settings | SELECT |
| tasks | DELETE/INSERT/SELECT/UPDATE |
| templates | SELECT |
| users | SELECT (own row) |
| workspaces | SELECT (member orgs) |
| sessions, login_attempts | RLS on, 0 policies (deny-all via PostgREST; server-side only) |

All predicates: `workspace_id in (select public.fn_user_org_ids())` (or `user_id = (select auth.uid())` / `id in (select public.fn_user_org_ids())`), with explicit `WITH CHECK` on INSERT/UPDATE.

## rls-doctor probe (Part 2.6)

- `rls-doctor@0.5.8` installs from npm and runs (`check`, `explain`, `probe`, `demo` commands).
- **Gap:** live-DB `check`/`probe` cannot run from this sandbox: `rls-doctor: connect ENETUNREACH … :5432` (no outbound Postgres egress). Offline audit runs instead:
  `rls-doctor check --schema-file supabase/schema.sql --fail-on high` → **EXIT 0, 0 HIGH/CRITICAL findings**. CI's security-gate runs the live-DB variant against `supabase start` (`rls-doctor check --fail-on high` + `probe --subjects <fixture uuids>`).
