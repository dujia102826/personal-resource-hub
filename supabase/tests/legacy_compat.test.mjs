import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'

// 0005 兼容性测试：列级 ACL 收紧之后，旧路径必须保持不变。
//   * 旧 create_resource RPC（SECURITY INVOKER，只写 7 列）；
//   * 普通 INSERT（request 字段为 NULL）；
//   * 资源编辑（6 列）与收藏切换；
//   * 标签创建 / 重命名 / 删除；
//   * 跨用户隔离。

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
    'legacy-a@example.test',
    B,
    'legacy-b@example.test',
  ])

  await db.exec('set role authenticated')
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [A])

  // 旧 RPC：一次调用产生 1 资源 / 1 标签 / 1 关联
  const legacy = await db.query(
    `select public.create_resource($1, $2, 'article', $3, $4, null, $5) as id`,
    ['Legacy', 'https://example.test/legacy', 'legacy description', 'legacy note', ['LegacyTag']],
  )
  const legacyId = legacy.rows[0].id
  const legacyCounts = await db.query(
    `select
       (select count(*)::int from public.resources where id = $1) as resources,
       (select count(*)::int from public.tags where name = 'LegacyTag') as tags,
       (select count(*)::int
          from public.resource_tags rt
          join public.resources r on r.id = rt.resource_id
          join public.tags t on t.id = rt.tag_id
         where r.id = $1 and t.name = 'LegacyTag') as links`,
    [legacyId],
  )
  const lc = legacyCounts.rows[0]
  check('旧 create_resource 仍可创建资源', lc.resources === 1, JSON.stringify(lc))
  check('旧 create_resource 仍会创建标签与关联', lc.tags === 1 && lc.links === 1, JSON.stringify(lc))

  // 普通 INSERT（request 字段为 NULL）
  await db.query(
    `insert into public.resources (user_id, title, url, type, description, note)
     values ($1, 'Plain', 'https://example.test/plain', 'tool', 'd', 'n')`,
    [A],
  )
  const plain = await db.query(`select count(*)::int as n from public.resources where title = 'Plain'`)
  check('普通 INSERT 仍然可用', plain.rows[0].n === 1)

  // 编辑 6 列（对应 resourcesService.updateResource）
  await db.query(
    `update public.resources
        set title = 'Plain edited', url = 'https://example.test/edited', type = 'video',
            description = 'd2', note = 'n2', category_id = null
      where title = 'Plain'`,
  )
  const edited = await db.query(
    `select title, url, type, description, note from public.resources where title = 'Plain edited'`,
  )
  check(
    '资源编辑（6 列）仍然可用',
    edited.rows[0]?.url === 'https://example.test/edited' &&
      edited.rows[0]?.type === 'video' &&
      edited.rows[0]?.description === 'd2',
    JSON.stringify(edited.rows[0]),
  )

  // 收藏切换
  await db.query(`update public.resources set is_favorite = true where title = 'Plain edited'`)
  const fav = await db.query(`select is_favorite from public.resources where title = 'Plain edited'`)
  check('收藏切换仍然可用', fav.rows[0].is_favorite === true)

  // 标签重命名 / 删除（标签表未收紧，保持原有表级授权）
  const tagRow = await db.query(`select id from public.tags where name = 'LegacyTag'`)
  await db.query(`update public.tags set name = 'LegacyTagRenamed' where id = $1`, [tagRow.rows[0].id])
  const renamedTag = await db.query(`select count(*)::int as n from public.tags where name = 'LegacyTagRenamed'`)
  check('标签可以重命名', renamedTag.rows[0].n === 1)

  await db.query(`delete from public.tags where name = 'LegacyTagRenamed'`)
  const afterTagDelete = await db.query(
    `select
       (select count(*)::int from public.tags where name = 'LegacyTagRenamed') as tags,
       (select count(*)::int from public.resources where id = $1) as resources,
       (select count(*)::int from public.resource_tags where tag_id is null) as orphan_links`,
    [legacyId],
  )
  const at = afterTagDelete.rows[0]
  check('删除标签后资源仍存在', at.resources === 1, JSON.stringify(at))
  check('删除标签后关联被级联清理', at.tags === 0 && at.orphan_links === 0, JSON.stringify(at))

  // 跨用户隔离
  const visibleToA = await db.query(
    `select count(*)::int as n from public.resources where user_id = $1`,
    [B],
  )
  check('A 看不到 B 的资源', visibleToA.rows[0].n === 0)

  await db.exec('reset role')
  await db.exec('set role authenticated')
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [B])
  const visibleToB = await db.query(`select count(*)::int as n from public.resources`)
  check('B 看不到 A 的资源（B 侧计数为 0）', visibleToB.rows[0].n === 0, String(visibleToB.rows[0].n))

  const deletedByB = await db.query(`delete from public.resources where id = $1 returning id`, [legacyId])
  check('B 不能删除 A 的资源（RLS 使删除匹配 0 行）', deletedByB.rows.length === 0, JSON.stringify(deletedByB.rows))

  await db.exec('reset role')
  const stillThere = await db.query(`select count(*)::int as n from public.resources where id = $1`, [legacyId])
  check('A 的资源在 B 的删除尝试后依然存在', stillThere.rows[0].n === 1, String(stillThere.rows[0].n))

  const failed = results.filter((result) => !result.ok)
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
  if (failed.length > 0) process.exitCode = 1
} finally {
  await db.close()
}