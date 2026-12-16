-- 0045_security_hardening.sql
-- Close direct PostgREST access (anon/authenticated) to tables and functions
-- that only the server uses with the service role. The service role bypasses
-- RLS, so the app and skatehive-api keep working unchanged.

begin;

-- Email OTPs (0024/0037) were created without RLS: with the public anon key a
-- caller could read code hashes or insert a code of their choosing.
alter table public.userbase_email_otps enable row level security;
alter table public.userbase_email_otps force row level security;
revoke all on table public.userbase_email_otps from public, anon, authenticated;

-- Spot map cache (0022) was also created without RLS; only service-role
-- clients read and write it.
alter table public.spotmap_spots enable row level security;
alter table public.spotmap_spots force row level security;
revoke all on table public.spotmap_spots from public, anon, authenticated;

-- SECURITY DEFINER maintenance functions (0017): not callable by the public
-- roles, and pinned to a safe search_path.
revoke execute on function public.cleanup_expired_sessions() from public, anon, authenticated;
revoke execute on function public.cleanup_old_failed_soft_content() from public, anon, authenticated;
grant execute on function public.cleanup_expired_sessions() to service_role;
grant execute on function public.cleanup_old_failed_soft_content() to service_role;
alter function public.cleanup_expired_sessions() set search_path = public, pg_temp;
alter function public.cleanup_old_failed_soft_content() set search_path = public, pg_temp;

-- Per-address login email limit (lib/userbase/emailSendLimit.ts).
create index if not exists userbase_magic_links_identifier_created_idx
  on public.userbase_magic_links (identifier, created_at desc);

commit;
