import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'

// 标签管理数据库契约测试：唯一性、RLS、跨用户防护、删除级联。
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

  const tagOne = await db.query(
    "insert into public.tags (name) values ('Tag One') returning id",
  )
  const tagOneId = tagOne.rows[0].id
  check('用户成功创建标签', Boolean(tagOneId))

  const tagTwo = await db.query(
    "insert into public.tags (name) values ('Tag Two') returning id",
  )
  const tagTwoId = tagTwo.rows[0].id
  check('用户可以创建多个标签', Boolean(tagTwoId))

  await expectFailure(
    '同一用户大小写和空白重名被拒绝',
    () => db.query("insert into public.tags (name) values (' tag one ')"),
    '23505',
  )

  await expectFailure(
    '编辑标签不能修改 user_id',
    () => db.query('update public.tags set user_id=$1 where id=$2', [B, tagOneId]),
    '42501',
  )

  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [B])

  const tagB = await db.query(
    "insert into public.tags (name) values ('Tag One') returning id",
  )
  check('不同用户可以创建同名标签', Boolean(tagB.rows[0].id) && tagB.rows[0].id !== tagOneId)

  const ownTags = await db.query('select id from public.tags order by id')
  check('B 只能读取自己的标签', ownTags.rows.length === 1, `rows=${ownTags.rows.length}`)

  const crossRead = await db.query('select id from public.tags where id=$1', [tagOneId])
  check('B 不能按 id 读取 A 的标签', crossRead.rows.length === 0)

  const crossRename = await db.query(
    "update public.tags set name='Hacked' where id=$1 returning id",
    [tagOneId],
  )
  check('B 不能重命名 A 的标签', crossRename.rows.length === 0, `rows=${crossRename.rows.length}`)

  const crossDelete = await db.query('delete from public.tags where id=$1 returning id', [tagOneId])
  check('B 不能删除 A 的标签', crossDelete.rows.length === 0, `rows=${crossDelete.rows.length}`)

  const resourceB = await db.query(
    "select public.create_resource('B Resource','https://example.test/b','article','','',null,array[]::text[]) as id",
  )
  const resourceBId = resourceB.rows[0].id
  await expectFailure(
    'B 不能把资源关联到 A 的标签',
    () =>
      db.query('insert into public.resource_tags (resource_id, tag_id) values ($1,$2)', [
        resourceBId,
        tagOneId,
      ]),
    '42501',
  )

  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [A])
  await expectFailure(
    '重命名为已有标签名返回唯一约束错误',
    () => db.query("update public.tags set name='tag two' where id=$1", [tagOneId]),
    '23505',
  )

  const resourceA = await db.query(
    "select public.create_resource('A Resource','https://example.test/a','article','','',null,array['Tag One']) as id",
  )
  const resourceAId = resourceA.rows[0].id
  const linksBefore = await db.query(
    'select count(*)::int as n from public.resource_tags where tag_id=$1',
    [tagOneId],
  )
  check('资源可以关联自己的标签', linksBefore.rows[0].n === 1, `n=${linksBefore.rows[0].n}`)

  const deletedTag = await db.query('delete from public.tags where id=$1 returning id', [tagOneId])
  check('标签归属者可以删除自己的标签', deletedTag.rows.length === 1)

  const afterDelete = await db.query(`
    select
      (select count(*)::int from public.resources where id=$1) as resources,
      (select count(*)::int from public.resource_tags where tag_id=$2) as links
  `, [resourceAId, tagOneId])
  check('删除标签后资源仍然存在', afterDelete.rows[0].resources === 1, JSON.stringify(afterDelete.rows[0]))
  check('删除标签后关联记录被清理', afterDelete.rows[0].links === 0, `links=${afterDelete.rows[0].links}`)

  const missingDelete = await db.query(
    "delete from public.tags where id='99999999-9999-4999-8999-999999999999' returning id",
  )
  check('删除不存在的标签返回 0 行', missingDelete.rows.length === 0)

  const renamed = await db.query(
    "update public.tags set name='Tag Two Renamed' where id=$1 returning id, name",
    [tagTwoId],
  )
  check(
    '标签归属者可以重命名自己的标签',
    renamed.rows.length === 1 && renamed.rows[0].name === 'Tag Two Renamed',
  )

  const failed = results.filter((result) => !result.ok)
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
  if (failed.length > 0) process.exitCode = 1
} finally {
  await db.close()
}
