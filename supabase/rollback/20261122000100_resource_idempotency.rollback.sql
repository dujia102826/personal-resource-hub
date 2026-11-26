-- ROLLBACK DRAFT ONLY — DO NOT RUN AUTOMATICALLY.
-- Migration: 20261122000100_resource_idempotency.sql
--
-- Preconditions:
--   1. All application instances calling create_resource_v2 have been stopped
--      or rolled back to a version that only uses create_resource.
--   2. The database owner has taken a verified backup.
--   3. The operator has confirmed that request_id/request_fingerprint data is
--      no longer needed. Dropping these columns is destructive.
--   4. No other migration or client is using create_resource_v2.
--
-- Objects affected:
--   - trigger resources_request_insert_guard
--   - trigger resources_request_identity_immutable
--   - functions enforce_resource_request_insert,
--     protect_resource_request_identity, sha256_hex, create_resource_v2
--   - unique index resources_user_request_unique
--   - constraint resources_request_pair_check
--   - columns resources.request_fingerprint and resources.request_id
--   - old create_resource is NOT removed
--
-- Data risk:
--   Dropping the columns permanently removes idempotency keys and fingerprints.
--   Existing resources remain, but their original request identity is lost and
--   cannot be restored from the columns. Take a backup first.

begin;

drop trigger if exists resources_request_insert_guard on public.resources;
drop function if exists public.enforce_resource_request_insert();

drop trigger if exists resources_request_identity_immutable on public.resources;
drop function if exists public.protect_resource_request_identity();

drop function if exists public.create_resource_v2(
  text, text, text, text, text, uuid, text[], uuid
);
drop function if exists public.sha256_hex(text);

drop index if exists public.resources_user_request_unique;

alter table public.resources
  drop constraint if exists resources_request_pair_check;

alter table public.resources
  drop column if exists request_fingerprint,
  drop column if exists request_id;

commit;

-- Verification after rollback (manual):
--   select to_regprocedure('public.create_resource_v2(text,text,text,text,text,uuid,text[],uuid)');
--   select column_name from information_schema.columns
--    where table_schema='public' and table_name='resources'
--      and column_name in ('request_id','request_fingerprint');
--   select to_regclass('public.resources_user_request_unique');
