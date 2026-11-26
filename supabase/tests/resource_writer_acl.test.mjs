import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'

// 0005 列级 ACL 与身份闸门测试：
//   * authenticated / service_role 在权限层无法写 request_id / request_fingerprint；
//   * service_role 的 BYPASSRLS 不能绕过列权限；
//   * 直接 INSERT 的 request 字段被 trigger 以身份判定拒绝；
//   * 唯一的合法写入通道是 definer 函数（以 writer 身份执行）。

const migrationsDir = fileURLToPath(new URL('../migrations/', import.meta.url))
const migrations = [
  '20261121000100_init_schema.sql',
  '20261121000200_rls_policies.sql',
  '20261121000300_create_resource_rpc.sql',
  '20261122000100_resource_idempotency.sql',
  '20261123000100_resource_writer_security.sql',
]
const A = '11111111-1111-4111-8111-111111111111'
const REQ = 'aaaaaaaa-1111-4111-8111-999999999999'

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

  await db.query('insert into auth.users (id, email) values ($1, $2)', [A, 'writer-acl@example.test'])

  // ---------------------------------------------------------------------
  // authenticated：普通列可写，request 两列在权限层就不可写
  // ---------------------------------------------------------------------
  await db.exec('set role authenticated')
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [A])

  await db.query(
    `insert into public.resources (user_id, title, url, type, description, note)
     values ($1, 'plain insert', 'https://example.test/plain', 'article', '', '')`,
    [A],
  )
  const plain = await db.query(`select count(*)::int as n from public.resources where title = 'plain insert'`)
  check('普通 INSERT（request 字段为 NULL）可用', plain.rows[0].n === 1, String(plain.rows[0].n))

  await expectFailure(
    'authenticated 直接写 request_id 被拒（42501）',
    () =>
      db.query(
        `insert into public.resources (user_id, title, url, type, description, note, request_id, request_fingerprint)
         values ($1, 'forged', 'https://example.test/forged', 'article', '', '', $2, 'forged')`,
        [A, REQ],
      ),
    '42501',
  )

  await db.query(`update public.resources set is_favorite = true where title = 'plain insert'`)
  const fav = await db.query(`select is_favorite from public.resources where title = 'plain insert'`)
  check('authenticated 仍可更新 is_favorite', fav.rows[0].is_favorite === true)

  await db.query(`update public.resources set title = 'plain insert renaming' where title = 'plain insert'`)
  const renamed = await db.query(`select count(*)::int as n from public.resources where title = 'plain insert renaming'`)
  check('authenticated 仍可更新普通列', renamed.rows[0].n === 1)

  await expectFailure(
    'authenticated 不可改写 user_id（未授列权限）',
    () => db.query(`update public.resources set user_id = $1 where title = 'plain insert renaming'`, ['22222222-2222-4222-8222-222222222222']),
    '42501',
  )

  await db.exec('reset role')

  // ---------------------------------------------------------------------
  // service_role：BYPASSRLS 不绕过列 ACL
  // ---------------------------------------------------------------------
  await db.exec('set role service_role')
  await expectFailure(
    'service_role 无法绕过列 ACL 写 request_id（42501）',
    () =>
      db.query(
        `insert into public.resources (user_id, title, url, type, description, note, request_id, request_fingerprint)
         values ($1, 'service forged', 'https://example.test/service', 'article', '', '', $2, 'forged')`,
        [A, REQ],
      ),
    '42501',
  )
  await db.query(
    `insert into public.resources (user_id, title, url, type, description, note)
     values ($1, 'service plain', 'https://example.test/service-plain', 'article', '', '')`,
    [A],
  )
  await db.exec('reset role')
  const servicePlain = await db.query(`select count(*)::int as n from public.resources where title = 'service plain'`)
  check('service_role 仍可写普通列', servicePlain.rows[0].n === 1, String(servicePlain.rows[0].n))

  // ---------------------------------------------------------------------
  // postgres 直写：列权限被 superuser 绕过，但身份闸门仍然拒绝
  // ---------------------------------------------------------------------
  await expectFailure(
    'postgres 直写 request 字段被身份闸门拒绝（42501）',
    () =>
      db.query(
        `insert into public.resources (user_id, title, url, type, description, note, request_id, request_fingerprint)
         values ($1, 'admin forged', 'https://example.test/admin', 'article', '', '', $2, 'forged')`,
        [A, REQ],
      ),
    '42501',
  )

  // ---------------------------------------------------------------------
  // 受控通道：显式进入 writer 身份（仅 superuser 可 SET ROLE，因为没有任何角色持有成员关系）
  // ---------------------------------------------------------------------
  await db.exec('set role prh_resource_writer')
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [A])
  await db.query(
    `insert into public.resources (user_id, title, url, type, description, note, request_id, request_fingerprint)
     values ($1, 'controlled writer', 'https://example.test/writer', 'article', '', '', $2, 'fingerprint')`,
    [A, REQ],
  )
  await db.exec('reset role')
  const controlled = await db.query(`select count(*)::int as n from public.resources where title = 'controlled writer'`)
  check('受控 writer 身份可以写 request 字段（唯一合法通道）', controlled.rows[0].n === 1)

  // writer 没有 UPDATE 权限，受控通道也无法改写
  await db.exec('set role prh_resource_writer')
  await expectFailure(
    'writer 身份不可 UPDATE resources（未授权限）',
    () => db.query(`update public.resources set title = 'x' where title = 'controlled writer'`),
    '42501',
  )
  await db.exec('reset role')

  const failed = results.filter((result) => !result.ok)
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
  if (failed.length > 0) process.exitCode = 1
} finally {
  await db.close()
}