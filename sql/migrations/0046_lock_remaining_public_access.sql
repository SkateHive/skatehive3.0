-- 0046_lock_remaining_public_access.sql
-- Applied to production on 2026-12-16, right after 0045. This file keeps the
-- repo in step with the database.
--
-- A check after 0045 found two more tables that the anon key could read and
-- write, and two SECURITY DEFINER functions that anon could execute:
--   * video_thumbnails: written only by skatehive-api with the service role.
--   * "VoiceSession": empty and not referenced by any Skatehive repo. RLS is
--     enabled but not forced, so the table owner keeps access in case another
--     app uses it.
--   * userbase_merge_users and cofrinhos_allocate: both already refuse callers
--     that are not the service role, so they were not exploitable. Revoking
--     execute removes the reliance on that internal check.
-- The service role bypasses RLS and keeps every grant.

begin;

-- Both tables are created outside this repo (skatehive-api and another app),
-- so a database built only from these migrations may not have them. Lock each
-- one when it exists and say so when it is skipped.
do $$
declare
  t text;
begin
  foreach t in array array['public.video_thumbnails', 'public."VoiceSession"'] loop
    if to_regclass(t) is null then
      raise notice '0046: % not found, skipped', t;
    else
      execute format('alter table %s enable row level security', t);
      execute format('revoke all on table %s from anon, authenticated', t);
    end if;
  end loop;
end
$$;

revoke execute on function public.userbase_merge_users(uuid, uuid, uuid, text, jsonb)
  from public, anon, authenticated;
revoke execute on function public.cofrinhos_allocate(text, uuid, numeric, numeric, boolean)
  from public, anon, authenticated;
grant execute on function public.userbase_merge_users(uuid, uuid, uuid, text, jsonb) to service_role;
grant execute on function public.cofrinhos_allocate(text, uuid, numeric, numeric, boolean) to service_role;

commit;
