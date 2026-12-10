-- Audit log is append-only at the database level: no UPDATE or DELETE for any
-- role (including the table owner) — only INSERT is allowed (Part 5.7).
create or replace function public.fn_audit_logs_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'audit_logs is append-only (attempted %)', tg_op;
end;
$$;

drop trigger if exists audit_logs_append_only on public.audit_logs;
create trigger audit_logs_append_only
  before update or delete on public.audit_logs
  for each row execute function public.fn_audit_logs_append_only();
