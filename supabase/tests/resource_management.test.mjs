import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'

// 本地数据库契约测试：验证 RLS 下资源更新/删除、0 行结果与级联行为。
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

  const category = await db.query("insert into public.categories (name) values ('Test') returning id")
  const categoryId = category.rows[0].id
  const created = await db.query(
    "select public.create_resource('Original','https://example.test/a','article','desc','note',$1,array['tag']) as id",
    [categoryId],
  )
  const resourceId = created.rows[0].id
  await db.query(
    "insert into public.attachments (resource_id,file_name,storage_path) values ($1,'a.pdf',$2)",
    [resourceId, `${A}/a.pdf`],
  )

  const updated = await db.query(
    "update public.resources set title='Updated', note='changed' where id=$1 returning id, title",
    [resourceId],
  )
  check('资源归属者可更新资源', updated.rows.length === 1 && updated.rows[0].title === 'Updated')

  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [B])

  const crossUpdate = await db.query(
    "update public.resources set title='Hacked' where id=$1 returning id",
    [resourceId],
  )
  check('其他用户更新资源返回 0 行', crossUpdate.rows.length === 0, `rows=${crossUpdate.rows.length}`)

  const crossDelete = await db.query('delete from public.resources where id=$1 returning id', [
    resourceId,
  ])
  check('其他用户删除资源返回 0 行', crossDelete.rows.length === 0, `rows=${crossDelete.rows.length}`)

  const missingDelete = await db.query(
    "delete from public.resources where id='99999999-9999-4999-8999-999999999999' returning id",
  )
  check('删除不存在的资源返回 0 行', missingDelete.rows.length === 0)

  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [A])
  const deleted = await db.query('delete from public.resources where id=$1 returning id', [resourceId])
  check('资源归属者可删除资源', deleted.rows.length === 1)

  const remaining = await db.query(`
    select
      (select count(*)::int from public.resources where id=$1) as resources,
      (select count(*)::int from public.resource_tags where resource_id=$1) as links,
      (select count(*)::int from public.attachments where resource_id=$1) as attachments,
      (select count(*)::int from public.tags where name='tag') as tags
  `, [resourceId])
  check(
    '删除后关联记录级联清理、标签保留',
    remaining.rows[0].resources === 0 &&
      remaining.rows[0].links === 0 &&
      remaining.rows[0].attachments === 0 &&
      remaining.rows[0].tags === 1,
    JSON.stringify(remaining.rows[0]),
  )

  const failed = results.filter((result) => !result.ok)
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
  if (failed.length > 0) process.exitCode = 1
} finally {
  await db.close()
}
