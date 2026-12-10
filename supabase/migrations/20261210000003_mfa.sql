-- MFA support for super_admin / owner accounts (Part 5.6)
alter table public.users add column if not exists mfa_secret text;
alter table public.users add column if not exists mfa_enabled boolean not null default false;
