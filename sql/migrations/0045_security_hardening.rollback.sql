-- 0045_security_hardening.rollback.sql
-- Drops the index only. The RLS and revokes are not rolled back on purpose:
-- restoring anon access to these tables reopens the hole.

drop index if exists public.userbase_magic_links_identifier_created_idx;
