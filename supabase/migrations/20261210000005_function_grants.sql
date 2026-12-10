-- Least-privilege function grants (Part 3 / rls-doctor live hardening).
-- Trigger functions must not be executable by PUBLIC or app roles.
revoke execute on function public.fn_audit_logs_append_only() from public, anon, authenticated, service_role;
-- fn_user_org_ids() (no args) is called by RLS policies as the querying role;
-- re-assert least privilege in case an earlier step loosened it:
revoke execute on function public.fn_user_org_ids() from public;
grant execute on function public.fn_user_org_ids() to anon, authenticated, service_role;
