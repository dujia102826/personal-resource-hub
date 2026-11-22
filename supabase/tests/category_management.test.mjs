import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'

// 分类管理数据库契约测试：RLS、唯一约束、跨用户防护、删除分类保留资源。
// 只使用内存 PostgreSQL，不连接 Supabase。

const migrationsDir = fileURLToPath(new URL('../migrations/', import.meta.url))
const migrations = [
  '20261121000100_init_schema.sql',
  '20261121000200_rls_policies.sql',
  '20261121000300_create_resource_rpc.sql',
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
    grant usage on schema auth to anon, authenticated;
    grant execute on function auth.uid() to anon, authenticated;
  `)

  for (const file of migrations) {
    await db.exec(await readFile(`${migrationsDir}${file}`, 'utf8'))
  }

  await db.query('insert into auth.users (id, email) values ($1,$2),($3,$4)', [
    A,
    'a@example.com',
    B,
    'b@example.com',
  ])
  await db.exec('set role authenticated')
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [A])

  const category = await db.query(
    "insert into public.categories (name, description) values ('Category A','desc') returning id",
  )
  const categoryId = category.rows[0].id
  check('用户成功创建自己的分类', Boolean(categoryId))

  const updated = await db.query(
    "update public.categories set name='Category A Edited', description='changed' where id=$1 returning id, name",
    [categoryId],
  )
  check(
    '用户成功编辑自己的分类',
    updated.rows.length === 1 && updated.rows[0].name === 'Category A Edited',
  )

  await expectFailure(
    '分类名称重复被唯一约束拒绝',
    () => db.query("insert into public.categories (name) values (' category a edited ')"),
    '23505',
  )

  await expectFailure(
    '编辑分类不能修改 user_id',
    () =>
      db.query('update public.categories set user_id=$1 where id=$2', [B, categoryId]),
    '42501',
  )

  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [B])

  const crossUpdate = await db.query(
    "update public.categories set name='Hacked' where id=$1 returning id",
    [categoryId],
  )
  check('其他用户编辑分类返回 0 行', crossUpdate.rows.length === 0, `rows=${crossUpdate.rows.length}`)

  const crossDelete = await db.query(
    'delete from public.categories where id=$1 returning id',
    [categoryId],
  )
  check('其他用户删除分类返回 0 行', crossDelete.rows.length === 0, `rows=${crossDelete.rows.length}`)

  await expectFailure(
    '不能把资源关联到其他用户的分类',
    () =>
      db.query(
        "insert into public.resources (title,url,category_id) values ('B resource','https://example.test/b',$1)",
        [categoryId],
      ),
    '42501',
  )

  const bResource = await db.query(
    "select public.create_resource('B resource','https://example.test/b','article','','',null,array[]::text[]) as id",
  )
  const bResourceId = bResource.rows[0].id
  await expectFailure(
    '不能通过更新资源关联其他用户的分类',
    () =>
      db.query('update public.resources set category_id=$1 where id=$2', [
        categoryId,
        bResourceId,
      ]),
    '42501',
  )
  await expectFailure(
    '不能通过更新修改资源的 user_id',
    () =>
      db.query('update public.resources set user_id=$1 where id=$2', [A, bResourceId]),
    '42501',
  )

  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [A])
  const missingDelete = await db.query(
    "delete from public.categories where id='99999999-9999-4999-8999-999999999999' returning id",
  )
  check('删除不存在的分类返回 0 行', missingDelete.rows.length === 0)

  const withResourceCategory = await db.query(
    "insert into public.categories (name) values ('With Resource') returning id",
  )
  const withResourceCategoryId = withResourceCategory.rows[0].id
  const resource = await db.query(
    "select public.create_resource('Kept Resource','https://example.test/keep','article','','',$1,array[]::text[]) as id",
    [withResourceCategoryId],
  )
  const resourceId = resource.rows[0].id

  const deletedCategory = await db.query(
    'delete from public.categories where id=$1 returning id',
    [withResourceCategoryId],
  )
  check('分类归属者可以删除自己的分类', deletedCategory.rows.length === 1)

  const afterDelete = await db.query(
    'select id, category_id, user_id from public.resources where id=$1',
    [resourceId],
  )
  check(
    '删除分类后资源仍然存在',
    afterDelete.rows.length === 1,
    `rows=${afterDelete.rows.length}`,
  )
  check(
    '删除分类后资源 category_id 变为 NULL',
    afterDelete.rows[0]?.category_id === null,
    `category_id=${afterDelete.rows[0]?.category_id}`,
  )
  check(
    '删除分类后资源 user_id 不变',
    afterDelete.rows[0]?.user_id === A,
    `user_id=${afterDelete.rows[0]?.user_id}`,
  )

  const failed = results.filter((result) => !result.ok)
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
  if (failed.length > 0) process.exitCode = 1
} finally {
  await db.close()
}
