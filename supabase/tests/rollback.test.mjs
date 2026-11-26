import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'

// Rollback regression test in an isolated in-memory PGlite database.
// It applies all four migrations, creates idempotent data, executes the
// rollback draft, verifies old/new object boundaries, then reapplies the
// new migration. It never touches a remote database.

const migrationsDir = fileURLToPath(new URL('../migrations/', import.meta.url))
const rollbackPath = fileURLToPath(
  new URL('../rollback/20261122000100_resource_idempotency.rollback.sql', import.meta.url),
)
const migrations = [
  '20261121000100_init_schema.sql',
  '20261121000200_rls_policies.sql',
  '20261121000300_create_resource_rpc.sql',
  '20261122000100_resource_idempotency.sql',
]
const A = '11111111-1111-4111-8111-111111111111'
const db = new PGlite()
const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`)
}

async function apply(name) {
  await db.exec(await readFile(`${migrationsDir}${name}`, 'utf8'))
}

try {
  await db.exec(`
    create schema auth;
    create table auth.users (id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable
    as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create role anon nologin;
    create role authenticated nologin;
    grant usage on schema auth to anon, authenticated;
    grant execute on function auth.uid() to anon, authenticated;
    grant usage on schema public to authenticated;
  `)
  for (const migration of migrations) await apply(migration)
  await db.query('insert into auth.users (id,email) values ($1,$2)', [A, 'rollback@example.test'])
  await db.exec('set role authenticated')
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [A])

  const created = await db.query(
    "select (public.create_resource_v2('Rollback Seed','https://example.test/rollback','article','','',null,array['rb-tag'],'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')->>'id') as id",
  )
  const resourceId = created.rows[0].id
  check('迁移后 v2 可创建资源', Boolean(resourceId))

  const objectsBefore = await db.query(`
    select
      to_regclass('public.resources_user_request_unique') is not null as unique_index,
      (select count(*)::int from information_schema.columns
       where table_schema='public' and table_name='resources'
         and column_name in ('request_id','request_fingerprint')) as request_columns,
      (select count(*)::int from pg_trigger
       where tgname in ('resources_request_identity_immutable','resources_request_insert_guard')) as guards,
      to_regprocedure('public.create_resource_v2(text,text,text,text,text,uuid,text[],uuid)') is not null as v2
  `)
  check('迁移对象存在', objectsBefore.rows[0].unique_index && objectsBefore.rows[0].request_columns === 2 && objectsBefore.rows[0].guards === 2 && objectsBefore.rows[0].v2)

  await db.exec('reset role')
  const rollbackSql = await readFile(rollbackPath, 'utf8')
  await db.exec(rollbackSql)

  const objectsAfter = await db.query(`
    select
      to_regclass('public.resources_user_request_unique') is null as index_gone,
      (select count(*)::int from information_schema.columns
       where table_schema='public' and table_name='resources'
         and column_name in ('request_id','request_fingerprint')) as request_columns,
      (select count(*)::int from pg_trigger
       where tgname in ('resources_request_identity_immutable','resources_request_insert_guard')) as guards,
      to_regprocedure('public.create_resource_v2(text,text,text,text,text,uuid,text[],uuid)') is null as v2_gone,
      to_regprocedure('public.sha256_hex(text)') is null as sha_gone
  `)
  check('回滚移除索引', objectsAfter.rows[0].index_gone)
  check('回滚移除 request 字段', objectsAfter.rows[0].request_columns === 0)
  check('回滚移除幂等 trigger', objectsAfter.rows[0].guards === 0)
  check('回滚移除 v2/sha 函数', objectsAfter.rows[0].v2_gone && objectsAfter.rows[0].sha_gone)

  await db.exec('set role authenticated')
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [A])
  const oldRpc = await db.query(
    "select public.create_resource('Legacy After Rollback','https://example.test/legacy-after','article','','',null,array['legacy-rb']) as id",
  )
  check('回滚后旧 RPC 仍可用', Boolean(oldRpc.rows[0].id))
  const normalInsert = await db.query(
    "insert into public.resources (title,url,type) values ('Normal After Rollback','https://example.test/normal','article') returning id",
  )
  check('回滚后普通 INSERT 仍可用', Boolean(normalInsert.rows[0].id))

  await db.exec('reset role')
  await apply('20261122000100_resource_idempotency.sql')
  await db.exec('set role authenticated')
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [A])
  const objectsReapplied = await db.query(`
    select
      to_regclass('public.resources_user_request_unique') is not null as unique_index,
      (select count(*)::int from information_schema.columns
       where table_schema='public' and table_name='resources'
         and column_name in ('request_id','request_fingerprint')) as request_columns,
      to_regprocedure('public.create_resource_v2(text,text,text,text,text,uuid,text[],uuid)') is not null as v2
  `)
  check('重新应用 Migration 可恢复对象', objectsReapplied.rows[0].unique_index && objectsReapplied.rows[0].request_columns === 2 && objectsReapplied.rows[0].v2)

  const failed = results.filter((result) => !result.ok)
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
  if (failed.length > 0) process.exitCode = 1
} finally {
  await db.close()
}
