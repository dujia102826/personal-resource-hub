import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'

// 0005 definer 语义测试：
//   * create_resource_v2 以 writer 身份执行，但 auth.uid() 仍返回真实调用者；
//   * definer 路径可以穿过 RLS（writer 策略）与 categories 归属触发器；
//   * 函数 ACL 在 owner 变更后保持不变（anon 不可执行）。

const migrationsDir = fileURLToPath(new URL('../migrations/', import.meta.url))
const migrations = [
  '20261121000100_init_schema.sql',
  '20261121000200_rls_policies.sql',
  '20261121000300_create_resource_rpc.sql',
  '20261122000100_resource_idempotency.sql',
  '20261123000100_resource_writer_security.sql',
]
const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'

const db = new PGlite()
const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`)
}

async function expectFailure(name, action, expectedCode) {
  try {
    await action()
    check(name, false, 'did not fail')
  } catch (error) {
    check(name, !expectedCode || error.code === expectedCode, `${error.code ?? ''} ${error.message ?? ''}`.trim())
  }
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

  await db.query('insert into auth.users (id, email) values ($1, $2), ($3, $4)', [
    A,
    'definer-a@example.test',
    B,
    'definer-b@example.test',
  ])

  // A 建一个分类，用于验证 definer 上下文里 categories 的归属触发器仍可读
  await db.exec('set role authenticated')
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [A])
  const category = await db.query(
    `insert into public.categories (user_id, name) values ($1, 'definer-cat') returning id`,
    [A],
  )
  const categoryId = category.rows[0].id

  const created = await db.query(
    `select public.create_resource_v2(
       $1, $2, $3, $4, $5, $6, $7, $8
     ) as payload`,
    [
      'Definer Resource',
      'https://example.test/definer',
      'article',
      'definer description',
      'definer note',
      categoryId,
      ['TagBeta', 'tagalpha'],
      'dddddddd-1111-4111-8111-111111111111',
    ],
  )
  const payload = created.rows[0].payload
  check('definer 下 RPC 返回完整 payload', Boolean(payload) && typeof payload === 'object')
  check('definer 下 auth.uid() 仍返回真实调用者 A', payload?.user_id === A, String(payload?.user_id))
  check('payload 携带分类 id', payload?.category_id === categoryId)
  check(
    'payload 携带排序后的标签',
    Array.isArray(payload?.tags) && payload.tags.join(',') === 'tagalpha,TagBeta',
    JSON.stringify(payload?.tags),
  )
  check(
    'payload 字段类型符合数据库结构',
    typeof payload?.id === 'string' &&
      typeof payload?.created_at === 'string' &&
      typeof payload?.updated_at === 'string' &&
      payload?.is_favorite === false,
  )

  // B 用不同 request_id 创建，user_id 必须是 B（definer 不会串身份）
  await db.exec('reset role')
  await db.exec('set role authenticated')
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [B])
  const createdByB = await db.query(
    `select public.create_resource_v2($1, $2, 'article', '', '', null, '{}'::text[], $3) as payload`,
    ['Definer B', 'https://example.test/definer-b', 'dddddddd-2222-4222-8222-222222222222'],
  )
  check('definer 下不同调用者得到各自的 user_id', createdByB.rows[0].payload?.user_id === B)

  // 未认证调用
  await db.query("select set_config('request.jwt.claim.sub', '', false)")
  await expectFailure(
    '无 claim 时 definer 仍拒绝创建（42501）',
    () =>
      db.query(`select public.create_resource_v2($1, $2, 'article', '', '', null, '{}'::text[], $3)`, [
        'No Claim',
        'https://example.test/no-claim',
        'dddddddd-3333-4333-8333-333333333333',
      ]),
    '42501',
  )

  await db.exec('reset role')

  const acl = await db.query(`
    select
      has_function_privilege('anon', 'public.create_resource_v2(text,text,text,text,text,uuid,text[],uuid)', 'execute') as anon_exec,
      has_function_privilege('authenticated', 'public.create_resource_v2(text,text,text,text,text,uuid,text[],uuid)', 'execute') as auth_exec,
      (select proacl from pg_proc
        where oid = 'public.create_resource_v2(text,text,text,text,text,uuid,text[],uuid)'::regprocedure) as proacl
  `)
  const r = acl.rows[0]
  check('anon 不可执行 create_resource_v2', r.anon_exec === false)
  check('authenticated 可执行 create_resource_v2', r.auth_exec === true)
  const aclEntries = Array.isArray(r.proacl) ? r.proacl : []
  const aclRoles = aclEntries.map((entry) => entry.split('=')[0]).filter(Boolean)
  check(
    '函数 ACL 无 PUBLIC 授权条目',
    aclEntries.every((entry) => !entry.startsWith('=')),
    JSON.stringify(aclEntries),
  )
  check(
    '函数 ACL 只包含 owner(writer) 与 authenticated',
    aclRoles.every((role) => ['prh_resource_writer', 'authenticated'].includes(role)),
    JSON.stringify(aclEntries),
  )

  const deps = await db.query(`
    select
      has_function_privilege('prh_resource_writer', 'auth.uid()', 'execute') as w_uid_exec,
      has_function_privilege('prh_resource_writer', 'public.sha256_hex(text)', 'execute') as w_sha_exec,
      has_table_privilege('prh_resource_writer', 'public.tags', 'SELECT') as w_tag_select,
      has_column_privilege('prh_resource_writer', 'public.tags', 'user_id', 'INSERT') as w_tag_user_insert,
      has_column_privilege('prh_resource_writer', 'public.tags', 'name', 'INSERT') as w_tag_name_insert
  `)
  const d = deps.rows[0]
  check('writer 可执行 auth.uid()', d.w_uid_exec === true)
  check('writer 可执行 sha256_hex(text)', d.w_sha_exec === true)
  check('writer 可 SELECT 并写入 tags', d.w_tag_select === true && d.w_tag_user_insert === true && d.w_tag_name_insert === true)

  const failed = results.filter((result) => !result.ok)
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
  if (failed.length > 0) process.exitCode = 1
} finally {
  await db.close()
}