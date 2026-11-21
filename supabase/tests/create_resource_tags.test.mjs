import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'

// 本地回归测试：只使用内存 PostgreSQL（PGlite），不连接 Supabase。
// 验证 create_resource 对标签数组的边界行为。

const migrationsDir = fileURLToPath(new URL('../migrations/', import.meta.url))
const migrationFiles = [
  '20261121000100_init_schema.sql',
  '20261121000200_rls_policies.sql',
  '20261121000300_create_resource_rpc.sql',
]

const db = new PGlite()

async function countResources() {
  const result = await db.query('select count(*)::int as n from public.resources')
  return result.rows[0].n
}

async function countLinks(resourceId) {
  const result = await db.query(
    'select count(*)::int as n from public.resource_tags where resource_id = $1',
    [resourceId],
  )
  return result.rows[0].n
}

async function createResource(title, tags) {
  const result = await db.query(
    'select public.create_resource($1, $2, $3, $4, $5, $6, $7) as id',
    [title, 'https://example.test/resource', 'article', '', '', null, tags],
  )
  return result.rows[0].id
}

async function expectRejected(name, action, expectedCode) {
  try {
    await action()
    throw new Error(`${name}: 预期失败但成功了`)
  } catch (error) {
    assert.equal(error.code, expectedCode, `${name}: ${error.message}`)
    console.log(`PASS  ${name}`)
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
    grant usage on schema auth to anon, authenticated;
    grant execute on function auth.uid() to anon, authenticated;
  `)

  for (const file of migrationFiles) {
    await db.exec(await readFile(`${migrationsDir}${file}`, 'utf8'))
  }

  const userId = '11111111-1111-4111-8111-111111111111'
  await db.query('insert into auth.users (id, email) values ($1, $2)', [
    userId,
    'tester@example.com',
  ])
  await db.exec('set role authenticated')
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [userId])

  const beforeNull = await countResources()
  await expectRejected(
    'NULL 标签元素拒绝整个请求',
    () => createResource('null-tag', ['ok', null]),
    '22023',
  )
  assert.equal(await countResources(), beforeNull, 'NULL 标签失败后不应留下资源')
  console.log('PASS  NULL 标签失败后事务回滚')

  const emptyTags = ['', '   ', 'ok']
  const emptyId = await createResource('empty-tags', emptyTags)
  assert.equal(await countLinks(emptyId), 1, '空标签应被忽略，仅保留 ok')
  console.log('PASS  空字符串/空白标签被忽略')

  const twentyTags = Array.from({ length: 20 }, (_, index) => `tag-${index + 1}`)
  const twentyId = await createResource('twenty-tags', twentyTags)
  assert.equal(await countLinks(twentyId), 20, '20 个标签应全部关联')
  console.log('PASS  恰好 20 个标签可创建')

  const beforeOverflow = await countResources()
  await expectRejected(
    '超过 20 个标签拒绝',
    () => createResource('overflow-tags', [...twentyTags, 'tag-21']),
    '22023',
  )
  assert.equal(await countResources(), beforeOverflow, '标签超限失败后不应留下资源')
  console.log('PASS  标签超限失败后事务回滚')

  console.log('\n6/6 checks passed')
} finally {
  await db.close()
}