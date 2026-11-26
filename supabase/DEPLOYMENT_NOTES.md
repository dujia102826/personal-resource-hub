# 2.9C Migration Deployment Notes

## Scope

This note covers the eventual, separately authorized deployment of
`20261122000100_resource_idempotency.sql` (0004) and
`20261123000100_resource_writer_security.sql` (0005), the 0005 rollback draft,
and the identity required for each step. It is not a deployment command.

## Order

1. Review and back up the target database.
2. Confirm the target PostgreSQL is 16+ and has `pg_catalog.sha256(bytea)`.
3. Confirm `20261121000100`, `20261121000200` and `20261121000300` are already
   applied and verified on the target.
4. Apply `20261122000100` (0004) in its own transaction, then verify the objects
   it adds before continuing.
5. Apply `20261123000100` (0005) in its own transaction, separate from 0004. Do
   not put 0004 and 0005 into one transaction, and do not skip the check in
   step 4.
6. Run the superuser-only cleanup step in "Identity requirements per operation",
   then re-check the memberships.
7. Verify `create_resource_v2`, the request columns, unique index, insert/update
   guards, function ACLs and the converged role memberships with read-only
   queries.
8. Refresh/verify the PostgREST schema cache exposes `create_resource_v2`.
9. Only then release the frontend that calls `create_resource_v2`.

## PostgreSQL versions

- `pg_catalog.sha256(bytea)` is available from PostgreSQL 11 onward.
- The **whole project migration set** requires PostgreSQL 16+:
  - the initial schema uses `ON DELETE SET NULL (category_id)` with a column
    list, which needs PostgreSQL 15;
  - `20261123000100_resource_writer_security.sql` relies on the PostgreSQL 16
    role-membership `SET` option (`pg_has_role(..., 'SET')` and
    `GRANT ... WITH SET TRUE`) on both the apply and the rollback path, so
    PostgreSQL 15 fails at that step.
- No migration requires PostgreSQL 17; 16+ is the real floor.
- The production read-only check previously reported 17.12; that is a lead,
  not a verification.

## Identity requirements per operation

| Operation | Required executor | Evidence |
| --- | --- | --- |
| Apply 0004 | a role that may create objects in `public`; CREATEROLE not needed | design requirement — not a labelled test result |
| Apply 0005 (first time) | a role with CREATEROLE, or superuser; a non-superuser CREATEROLE executor completed the first apply | T1 (real PostgreSQL 17.12) |
| Post-apply cleanup of the implicit membership | **superuser** | T3 / T4 (real PostgreSQL 17.12) |
| 0005 rollback | **superuser** | T6 (real PostgreSQL 17.12) |
| 0005 re-apply after cleanup | **superuser** | T7 (real PostgreSQL 17.12) |

### Cleanup step (superuser, mandatory)

Applying 0005 as a non-superuser leaves exactly one membership row behind:

```sql
select pg_get_userbyid(grantee) as grantee,
       pg_get_userbyid(grantor) as grantor,
       admin_option, inherit_option, set_option
from pg_auth_members
where roleid = 'prh_resource_writer'::regrole;
-- before cleanup, on the verified cluster:
--   prh_migrator | postgres | t | f | f
```

PostgreSQL creates that row itself when a non-superuser CREATEROLE role runs
`CREATE ROLE`, and the executor cannot remove it. The row still carries
`ADMIN OPTION`, which is enough to escalate — on the verified cluster,
`prh_migrator` used the residual ADMIN OPTION to grant itself SET access and
then assumed the writer identity:

```sql
grant prh_resource_writer to prh_migrator with set true;  -- allowed by the residue
set role prh_resource_writer;                            -- now acting as the definer owner
```

Cleanup therefore has to be run by a **superuser**, with `CASCADE`:

```sql
revoke prh_resource_writer from prh_migrator cascade;
```

`prh_migrator` is the migration executor used on the verified cluster. On any
other deployment, replace it with the role that actually applied 0005 — do not
copy `prh_migrator` blindly.

`CASCADE` is not optional: the executor's own `grant ... with set true` is a
dependent privilege, so a plain `REVOKE` fails with
`ERROR: dependent privileges exist` (T4). After cleanup the audit query above
returns zero rows, and the executor holds neither `MEMBER`, `SET` nor `USAGE`
on the writer; escalation attempts fail with `42501` (T5).

## What has been verified, and what has not

Verified on a throwaway **real PostgreSQL 17.12** cluster whose migration
executor was a non-superuser role (`prh_migrator`: LOGIN, CREATEROLE, no
superuser, no BYPASSRLS):

- T1 — a non-superuser CREATEROLE executor (`prh_migrator`) completed the first
  apply of 0005 successfully. 0001…0004 were already present in that database
  when 0005 was applied, so T1 proves the 0005 apply only; it does not re-prove
  applying 0004.
- T2 / T3 — the implicit ADMIN residue exists after `CREATE ROLE`, and it can be
  turned into the writer identity with `grant ... with set true` + `set role`.
- T4 — a plain `REVOKE` fails with `dependent privileges exist`;
  `REVOKE ... CASCADE` takes the membership rows from 2 to 0.
- T5 — after cleanup every convergence check passes: no writer memberships, no
  role can `SET ROLE` to the writer, the writer holds no object privileges, the
  executor holds no `member`/`set`/`usage` on it, and the escalation attempts
  fail with `42501` while all migrated objects stay intact.
- T6 — the non-superuser rollback attempt fails inside R4(b) with
  `permission denied to grant role "<prior owner>"` and the transaction rolls
  back completely; the superuser rollback restores owner, ACLs, policies,
  triggers and bookkeeping, and leaves no new membership behind.
- T7 — after cleanup a non-superuser re-apply fails at S2 (revoking the writer
  memberships needs `ADMIN OPTION` on the writer); a superuser re-apply succeeds
  and produces no new residue. The re-apply also exposed a bookkeeping defect
  (`reverted_at` was not cleared); that is fixed and covered by regression
  assertions.
- T8 — real dual-user isolation driven through `authenticator` →
  `authenticated` with a JWT subject claim: A and B each see only their own
  resources, B's update/delete of A's row affects 0 rows, a spoofed `user_id` is
  rejected by RLS, the same `request_id` returns the same resource id, and the
  writer-identity gate rejects direct writes of the request fields.

Not verified — the list above must not be read as production acceptance:

- **The Supabase production project itself.** Its server version, the actual
  privileges of `postgres` / `supabase_admin`, and the PostgREST schema cache
  have not been checked. The earlier read-only report of 17.12 is a lead, not a
  verification, and no remote write has been authorized.
- **The PGlite-based regression suite.** It runs in an in-memory database as a
  superuser, so it cannot reproduce the PostgreSQL 16 membership behaviour that
  T2–T5 exposed. A green PGlite run is not evidence that the non-superuser path
  works.
- **The non-superuser branch of the 0005 rollback.** It is kept as design only
  and fails on a real cluster (T6).

## PGRST202 policy

In standard PostgREST operation, `PGRST202` means the schema cache has no
matching function name/signature for the RPC. The request fails before the
database function is invoked.

The current client still preserves the pending requestId as a conservative
client-side recovery policy. That policy is not evidence that the PostgreSQL
transaction may have committed; it exists to avoid silently discarding a
potentially unresolved request during deployment or cache transitions.

Deployment order remains:

1. Deploy the migration.
2. Verify the objects and ACLs with read-only checks.
3. Refresh/confirm the PostgREST schema cache exposes `create_resource_v2`.
4. Release the frontend.

Do not retry with a new requestId or clear pending state merely because of a
PGRST202 response. This behavior has not been verified in the real Supabase
project.

## Rollback

- `supabase/rollback/20261123000100_resource_writer_security.rollback.sql` is a
  draft and is **superuser-only**. A non-superuser executor, even with
  CREATEROLE, fails in step R4(b) with
  `permission denied to grant role "<prior owner>"`; the whole transaction rolls
  back and no partial state is left (T6).
- The rollback deliberately does not `DROP ROLE prh_resource_writer`; dropping
  it needs separate approval.
- 0005 can only be re-applied after cleanup by a **superuser**; a non-superuser
  re-apply fails in S2 because revoking the writer memberships requires
  `ADMIN OPTION` on the writer (T7).
- `supabase/rollback/20261122000100_resource_idempotency.rollback.sql` is a
  draft only. Dropping the request columns destroys idempotency identity and is
  destructive; review its documented preconditions and take a backup first.
- If a rollback is performed manually, the migration history must be checked
  separately. `supabase_migrations.schema_migrations` will still contain the
  reverted version unless the operator explicitly performs a history repair.
  After verifying the schema and with owner approval,
  `supabase migration repair --status reverted <version>` is the relevant tool;
  this document does not authorize running it. Do not edit the migration history
  by hand.
