-- 0047_drop_unused_tables.sql
-- Applied to production on 2026-12-21. This file keeps the repo in step.
-- Drops two tables that no Skatehive code uses:
--   * "VoiceSession": empty. Created here by mistake by another app's setup
--     script; that app keeps its data in its own database.
--   * userbase_moderation_events: one row from June 2026, from a draft that
--     never reached main. No code, function or view references it.
-- Both were in the daily pg backup taken before this migration.
-- No CASCADE: if anything still depends on either table, the drop fails.

begin;

drop table if exists public."VoiceSession";
drop table if exists public.userbase_moderation_events;

commit;
