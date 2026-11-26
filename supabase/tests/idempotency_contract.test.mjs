import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'

// 0005 之后的幂等契约测试（definer 路径）：
//   同 key 同 payload -> 同 id 且不更新 updated_at；
//   同 key 不同 payload -> PT409；
//   跨用户同 key -> 互不影响且互不可见；
//   删除后同 key 重试 -> 新 id，且只留一行；
//   标签顺序变化 -> 指纹不变，仍命中同一资源。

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
const KEY = 'cccccccc-1111-4111-8111-111111111111'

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

async function createAs(userId, payload, requestId) {
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [userId])
  const result = await db.query(
    `select public.create_resource_v2($1, $2, $3, $4, $5, null, $6, $7) as payload`,
    [payload.title, payload.url, 'article', '', '', payload.tags, requestId],
  )
  return result.rows[0].payload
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
    'idem-a@example.test',
    B,
    'idem-b@example.test',
  ])

  await db.exec('set role authenticated')

  const first = await createAs(A, { title: 'Idem', url: 'https://example.test/idem', tags: ['alpha', 'beta'] }, KEY)
  const second = await createAs(A, { title: 'Idem', url: 'https://example.test/idem', tags: ['alpha', 'beta'] }, KEY)
  check('同 key 同 payload 返回同一资源 id', first?.id === second?.id, `${first?.id} / ${second?.id}`)
  check('幂等命中不修改 updated_at', first?.updated_at === second?.updated_at)

  await expectFailure(
    '同 key 不同 payload 返回 PT409',
    () => createAs(A, { title: 'Idem changed', url: 'https://example.test/idem', tags: ['alpha', 'beta'] }, KEY),
    'PT409',
  )

  const reversed = await createAs(A, { title: 'Idem', url: 'https://example.test/idem', tags: ['beta', 'alpha'] }, KEY)
  check('标签顺序不同但 payload 等价 -> 仍命中同一 id', reversed?.id === first?.id)

  const byB = await createAs(B, { title: 'Idem', url: 'https://example.test/idem', tags: ['alpha', 'beta'] }, KEY)
  check('跨用户使用同一 request_id 互不影响', byB?.id !== first?.id, `${byB?.id} vs ${first?.id}`)
  check('B 的资源 user_id 是 B', byB?.user_id === B)

  // 回到 A 的身份再验证可见性（createAs(B) 已把 claim 改成 B）
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [A])
  const visibleToA = await db.query(
    `select count(*)::int as n from public.resources where title = 'Idem' and user_id = $1`,
    [B],
  )
  check('A 无法看到 B 的资源（RLS 隔离）', visibleToA.rows[0].n === 0, String(visibleToA.rows[0].n))

  const ownCount = await db.query(
    `select count(*)::int as n from public.resources where user_id = $1 and request_id = $2`,
    [A, KEY],
  )
  check('A 侧同 key 只有一行', ownCount.rows[0].n === 1, String(ownCount.rows[0].n))

  // 删除后同 key 重试：应得到新资源，且计数仍为 1
  await db.query(`delete from public.resources where user_id = $1 and request_id = $2`, [A, KEY])
  const afterDelete = await createAs(A, { title: 'Idem', url: 'https://example.test/idem', tags: ['alpha', 'beta'] }, KEY)
  check('删除后同 key 重试得到新 id', Boolean(afterDelete?.id) && afterDelete.id !== first?.id)
  const afterCount = await db.query(
    `select count(*)::int as n from public.resources where user_id = $1 and request_id = $2`,
    [A, KEY],
  )
  check('删除后重试只留下 1 行', afterCount.rows[0].n === 1, String(afterCount.rows[0].n))

  // 幂等命中不得重复写标签/关联
  const tagCount = await db.query(
    `select count(*)::int as n
       from public.resource_tags rt
       join public.resources r on r.id = rt.resource_id
      where r.id = $1`,
    [afterDelete.id],
  )
  check('重试后的资源标签关联恰好 2 条', tagCount.rows[0].n === 2, String(tagCount.rows[0].n))

  const failed = results.filter((result) => !result.ok)
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
  if (failed.length > 0) process.exitCode = 1
} finally {
  await db.close()
}