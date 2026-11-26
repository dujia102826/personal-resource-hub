import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'

// 0005 角色契约测试：writer 的属性、成员关系、schema 与对象权限。
// 只使用内存 PostgreSQL，不连接任何远程数据库。

const migrationsDir = fileURLToPath(new URL('../migrations/', import.meta.url))
const migrations = [
  '20261121000100_init_schema.sql',
  '20261121000200_rls_policies.sql',
  '20261121000300_create_resource_rpc.sql',
  '20261122000100_resource_idempotency.sql',
  '20261123000100_resource_writer_security.sql',
]

const db = new PGlite()
const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`)
}

try {
  await db.exec(`
    create schema auth;
    create table auth.users (id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable
    as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin bypassrls;
    grant usage on schema auth to anon, authenticated, service_role;
    grant execute on function auth.uid() to anon, authenticated, service_role;
  `)

  for (const file of migrations) {
    await db.exec(await readFile(`${migrationsDir}${file}`, 'utf8'))
  }

  const role = await db.query(`
    select rolcanlogin, rolinherit, rolbypassrls, rolsuper, rolcreatedb, rolcreaterole, rolreplication
    from pg_roles where rolname = 'prh_resource_writer'
  `)
  const writer = role.rows[0]
  check('writer 角色存在', Boolean(writer))
  check('writer 是 NOLOGIN', writer?.rolcanlogin === false, String(writer?.rolcanlogin))
  check('writer 是 NOINHERIT', writer?.rolinherit === false, String(writer?.rolinherit))
  check('writer 是 NOBYPASSRLS', writer?.rolbypassrls === false, String(writer?.rolbypassrls))
  check('writer 不是 superuser', writer?.rolsuper === false)
  check(
    'writer 不能 CREATEDB / CREATEROLE / REPLICATION',
    writer?.rolcreatedb === false && writer?.rolcreaterole === false && writer?.rolreplication === false,
  )

  const membership = await db.query(`
    select
      pg_has_role('prh_resource_writer', 'authenticated', 'member') as writer_in_authenticated,
      pg_has_role('authenticated', 'prh_resource_writer', 'member') as authenticated_in_writer,
      pg_has_role('service_role', 'prh_resource_writer', 'member') as service_in_writer,
      pg_has_role('anon', 'prh_resource_writer', 'member') as anon_in_writer
  `)
  const m = membership.rows[0]
  check('writer 不是 authenticated 成员', m.writer_in_authenticated === false)
  check('authenticated 不是 writer 成员', m.authenticated_in_writer === false)
  check('service_role 不是 writer 成员', m.service_in_writer === false)
  check('anon 不是 writer 成员', m.anon_in_writer === false)

  const schemaAcl = await db.query(`
    select
      has_schema_privilege('prh_resource_writer', 'public', 'USAGE') as writer_public_usage,
      has_schema_privilege('prh_resource_writer', 'public', 'CREATE') as writer_public_create,
      has_schema_privilege('prh_resource_writer', 'auth', 'USAGE') as writer_auth_usage,
      has_schema_privilege('prh_resource_writer', 'auth', 'CREATE') as writer_auth_create,
      has_schema_privilege('authenticated', 'public', 'CREATE') as auth_public_create,
      has_schema_privilege('authenticated', 'prh_internal', 'USAGE') as auth_internal_usage
  `)
  const s = schemaAcl.rows[0]
  check('writer 有 public USAGE', s.writer_public_usage === true)
  check('writer 没有 public CREATE（临时授权已收回）', s.writer_public_create === false)
  check('writer 有 auth USAGE（definer 内调用 auth.uid()）', s.writer_auth_usage === true)
  check('writer 没有 auth CREATE', s.writer_auth_create === false)
  check('authenticated 没有 public CREATE', s.auth_public_create === false)
  check('authenticated 无法进入 prh_internal', s.auth_internal_usage === false)

  const tableAcl = await db.query(`
    select
      has_table_privilege('prh_resource_writer', 'public.resources', 'SELECT') as w_res_select,
      has_table_privilege('prh_resource_writer', 'public.resources', 'INSERT') as w_res_insert,
      has_table_privilege('prh_resource_writer', 'public.resources', 'UPDATE') as w_res_update,
      has_table_privilege('prh_resource_writer', 'public.resources', 'DELETE') as w_res_delete,
      has_table_privilege('prh_resource_writer', 'public.categories', 'SELECT') as w_cat_select,
      has_table_privilege('prh_resource_writer', 'public.categories', 'INSERT') as w_cat_insert,
      has_table_privilege('prh_resource_writer', 'public.tags', 'SELECT') as w_tag_select,
      has_column_privilege('prh_resource_writer', 'public.tags', 'name', 'INSERT') as w_tag_insert,
      has_column_privilege('prh_resource_writer', 'public.resource_tags', 'resource_id', 'INSERT') as w_rt_insert
  `)
  const t = tableAcl.rows[0]
  check('writer 可 SELECT resources', t.w_res_select === true)
  check('writer 不可 UPDATE resources', t.w_res_update === false)
  check('writer 不可 DELETE resources', t.w_res_delete === false)
  check('writer 只可 SELECT categories', t.w_cat_select === true && t.w_cat_insert === false)
  check('writer 可 SELECT tags', t.w_tag_select === true)
  check('writer 只以列级方式写入 tags', t.w_tag_insert === true)
  check('writer 只以列级方式写入 resource_tags', t.w_rt_insert === true)

  const colAcl = await db.query(`
    select
      has_column_privilege('prh_resource_writer', 'public.resources', 'request_id', 'INSERT') as w_req_insert,
      has_column_privilege('prh_resource_writer', 'public.resources', 'request_fingerprint', 'INSERT') as w_fp_insert,
      has_column_privilege('prh_resource_writer', 'public.resources', 'title', 'UPDATE') as w_title_update,
      has_column_privilege('authenticated', 'public.resources', 'request_id', 'INSERT') as a_req_insert,
      has_column_privilege('authenticated', 'public.resources', 'title', 'INSERT') as a_title_insert,
      has_column_privilege('service_role', 'public.resources', 'request_id', 'INSERT') as s_req_insert,
      has_column_privilege('service_role', 'public.resources', 'title', 'INSERT') as s_title_insert
  `)
  const c = colAcl.rows[0]
  check('writer 可写 request_id / request_fingerprint', c.w_req_insert === true && c.w_fp_insert === true)
  check('writer 不可写 title(UPDATE)', c.w_title_update === false)
  check('authenticated 不可写 request_id', c.a_req_insert === false)
  check('authenticated 仍可写普通列', c.a_title_insert === true)
  check('service_role 不可写 request_id（BYPASSRLS 不绕过列权限）', c.s_req_insert === false)
  check('service_role 仍可写普通列', c.s_title_insert === true)

  const fn = await db.query(`
    select prosecdef, pg_get_userbyid(proowner) as owner_name, proconfig
    from pg_proc where oid = 'public.create_resource_v2(text,text,text,text,text,uuid,text[],uuid)'::regprocedure
  `)
  const f = fn.rows[0]
  check('create_resource_v2 是 SECURITY DEFINER', f?.prosecdef === true)
  check('create_resource_v2 owner 是 writer', f?.owner_name === 'prh_resource_writer', String(f?.owner_name))
  check(
    'create_resource_v2 search_path 为空',
    Array.isArray(f?.proconfig) && f.proconfig.includes('search_path=""'),
    JSON.stringify(f?.proconfig),
  )

  const state = await db.query(`
    select prior_function_owner, reverted_at from prh_internal.migration_state where migration = '20261123000100'
  `)
  check('记账行记录了 0005 之前的 owner', state.rows[0]?.prior_function_owner === 'postgres', String(state.rows[0]?.prior_function_owner))
  check('记账行尚未标记回滚', state.rows[0]?.reverted_at === null)

  const failed = results.filter((result) => !result.ok)
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
  if (failed.length > 0) process.exitCode = 1
} finally {
  await db.close()
}