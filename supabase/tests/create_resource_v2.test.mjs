import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'

// create_resource_v2 的数据库契约测试。
// PGlite 使用 migration 的原生 pg_catalog.sha256；测试同时验证已知 SHA-256 向量。

const migrationsDir = fileURLToPath(new URL('../migrations/', import.meta.url))
const migrations = [
  '20261121000100_init_schema.sql',
  '20261121000200_rls_policies.sql',
  '20261121000300_create_resource_rpc.sql',
  '20261122000100_resource_idempotency.sql',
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

  const vector = await db.query("select public.sha256_hex('abc') as h")
  check(
    'SHA-256 已知向量 abc',
    vector.rows[0].h === 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    vector.rows[0].h,
  )

  const vectorLong = await db.query(
    "select public.sha256_hex('The quick brown fox jumps over the lazy dog') as h",
  )
  check(
    'SHA-256 已知向量 quick brown fox',
    vectorLong.rows[0].h === 'd7a8fbb307d7809469ca9abcb0082e4f8d5651e46d3cdb762d02d0bf37c9e592',
    vectorLong.rows[0].h,
  )

  const category = await db.query("insert into public.categories (name) values ('V2 Test') returning id")
  const categoryId = category.rows[0].id
  const requestId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  const create = (title, tags, key = requestId, cat = categoryId) =>
    db.query(
      'select public.create_resource_v2($1,$2,$3,$4,$5,$6,$7,$8) as payload',
      [title, 'https://example.test/v2', 'article', 'desc', 'note', cat, tags, key],
    )

  const first = await create('Idempotent Resource', ['React', 'react', ' 文档 '])
  const payload = first.rows[0].payload
  check('V2 返回完整资源 payload', Boolean(payload.id) && payload.title === 'Idempotent Resource')
  check('V2 返回数据库标签并大小写去重', payload.tags.length === 2, payload.tags.join('|'))
  check('V2 返回 user_id 与时间字段', Boolean(payload.user_id && payload.created_at && payload.updated_at))

  const before = await db.query(
    'select (select count(*)::int from public.resources) as resources, (select count(*)::int from public.tags) as tags, (select count(*)::int from public.resource_tags) as links, (select updated_at from public.resources where id=$1) as updated_at',
    [payload.id],
  )

  const second = await create('Idempotent Resource', ['文档', 'React'])
  check('同 key 同 payload 返回同一资源 id', second.rows[0].payload.id === payload.id)
  const after = await db.query(
    'select (select count(*)::int from public.resources) as resources, (select count(*)::int from public.tags) as tags, (select count(*)::int from public.resource_tags) as links, (select updated_at from public.resources where id=$1) as updated_at',
    [payload.id],
  )
  check(
    '幂等命中不重复写入标签或关联',
    after.rows[0].resources === before.rows[0].resources &&
      after.rows[0].tags === before.rows[0].tags &&
      after.rows[0].links === before.rows[0].links,
    JSON.stringify({ before: before.rows[0], after: after.rows[0] }),
  )
  check('幂等命中不修改 updated_at', String(after.rows[0].updated_at) === String(before.rows[0].updated_at))

  const orderKey = 'abababab-abab-4bab-8bab-abababababab'
  const orderFirst = await create('Tag Order', ['alpha-tag', 'beta-tag'], orderKey, null)
  const orderSecond = await create('Tag Order', ['beta-tag', 'alpha-tag'], orderKey, null)
  const orderFingerprints = await db.query(
    'select request_fingerprint from public.resources where user_id=$1 and request_id=$2',
    [A, orderKey],
  )
  check('标签逆序输入返回同一资源', orderFirst.rows[0].payload.id === orderSecond.rows[0].payload.id)
  check('标签逆序输入 fingerprint 非空', Boolean(orderFingerprints.rows[0]?.request_fingerprint))
  check('标签逆序输入不重复写入标签', orderSecond.rows[0].payload.tags.length === 2)
  const orderCounts = await db.query(
    `select
       (select count(*)::int from public.tags where user_id=$1 and lower(name) in ('alpha-tag','beta-tag')) as tags,
       (select count(*)::int from public.resource_tags where resource_id=$2) as links`,
    [A, orderFirst.rows[0].payload.id],
  )
  check('标签逆序输入实际 tags 无重复', orderCounts.rows[0].tags === 2, String(orderCounts.rows[0].tags))
  check('标签逆序输入实际 resource_tags 无重复', orderCounts.rows[0].links === 2, String(orderCounts.rows[0].links))

  const orderKeyA = 'abababab-abab-4bab-8bab-abababababac'
  const orderKeyB = 'abababab-abab-4bab-8bab-abababababad'
  await create('Fingerprint Order', ['alpha-tag', 'beta-tag'], orderKeyA, null)
  await create('Fingerprint Order', ['beta-tag', 'alpha-tag'], orderKeyB, null)
  const orderFingerprintRows = await db.query(
    'select request_fingerprint from public.resources where request_id in ($1,$2) order by request_id',
    [orderKeyA, orderKeyB],
  )
  check(
    '不同 request 的逆序标签产生相同 fingerprint',
    orderFingerprintRows.rows.length === 2 &&
      orderFingerprintRows.rows[0].request_fingerprint === orderFingerprintRows.rows[1].request_fingerprint,
  )

  const versionKey = 'abababab-abab-4bab-8bab-abababababae'
  const versionPayload = await create('Fingerprint Version', ['alpha-tag', 'beta-tag'], versionKey, null)
  const versionExpected = await db.query(
    `select public.sha256_hex(jsonb_build_object(
       'v', 1,
       'title', 'Fingerprint Version',
       'url', 'https://example.test/v2',
       'type', 'article',
       'description', 'desc',
       'note', 'note',
       'category_id', null,
       'tags', jsonb_build_array('alpha-tag', 'beta-tag')
     )::text) as expected`,
  )
  const versionRow = await db.query(
    'select request_fingerprint from public.resources where user_id=$1 and request_id=$2',
    [A, versionKey],
  )
  check('fingerprint 包含 v:1 规范化版本', versionRow.rows[0]?.request_fingerprint === versionExpected.rows[0].expected)
  check('fingerprint 版本测试资源返回完整 payload', versionPayload.rows[0].payload.tags.length === 2)

  await expectFailure(
    '同 key 不同 payload 被拒绝',
    () => create('Different Payload', ['React']),
    'PT409',
  )
  const unchanged = await db.query('select title from public.resources where id=$1', [payload.id])
  check('指纹冲突不修改原资源', unchanged.rows[0].title === 'Idempotent Resource')

  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [B])
  const bResult = await create('B Resource', ['React'], requestId, null)
  check('不同用户同 key 可创建独立资源', Boolean(bResult.rows[0].payload.id) && bResult.rows[0].payload.id !== payload.id)

  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [A])
  await expectFailure(
    '31 字符标签拒绝且无残留',
    () => create('Long Tag', ['a'.repeat(31)], 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),
    '22023',
  )
  const afterInvalid = await db.query(
    "select count(*)::int as n from public.resources where title='Long Tag'",
  )
  check('31 字符标签失败后无资源残留', afterInvalid.rows[0].n === 0)
  const longTagResidue = await db.query(
    'select count(*)::int as n from public.tags where name=$1',
    ['a'.repeat(31)],
  )
  check('31 字符标签失败后无标签残留', longTagResidue.rows[0].n === 0)

  await expectFailure(
    '21 个标签拒绝且无残留',
    () =>
      create(
        'Many Tags',
        Array.from({ length: 21 }, (_, i) => `tag-${i + 1}`),
        'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      ),
    '22023',
  )
  const manyTags = await db.query("select count(*)::int as n from public.resources where title='Many Tags'")
  check('21 个标签失败后无资源残留', manyTags.rows[0].n === 0)
  const manyTagResidue = await db.query(
    "select count(*)::int as n from public.tags where name like 'tag-%'",
  )
  check('21 个标签失败后无标签残留', manyTagResidue.rows[0].n === 0)

  const empty = await create('Empty Tags', ['', '   ', 'ok'], 'dddddddd-dddd-4ddd-8ddd-dddddddddddd')
  check('空标签忽略', empty.rows[0].payload.tags.length === 1, empty.rows[0].payload.tags.join('|'))

  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [B])
  const otherCategory = await db.query("insert into public.categories (name) values ('B Cat') returning id")
  const bCategoryId = otherCategory.rows[0].id
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [A])
  const beforeBadCategory = await db.query('select count(*)::int as n from public.resources')
  await expectFailure(
    '分类不存在/跨用户时整体回滚',
    () => create('Bad Category', ['ok'], 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', bCategoryId),
    '42501',
  )
  const afterBadCategory = await db.query('select count(*)::int as n from public.resources')
  check('分类错误无资源残留', afterBadCategory.rows[0].n === beforeBadCategory.rows[0].n)

  // 模拟标签关联写入失败：暂时撤销 authenticated 对 resource_tags 的 INSERT 权限。
  await db.exec('reset role')
  await db.exec('revoke insert on public.resource_tags from authenticated')
  await db.exec('set role authenticated')
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [A])
  const beforeTagFailure = await db.query(
    "select (select count(*)::int from public.resources) as resources, (select count(*)::int from public.tags) as tags",
  )
  await expectFailure(
    '标签关联失败时整体回滚',
    () => create('Tag Link Failure', ['rollback-tag'], 'ffffffff-ffff-4fff-8fff-ffffffffffff', null),
    '42501',
  )
  await db.exec('reset role')
  await db.exec('grant insert on public.resource_tags to authenticated')
  await db.exec('set role authenticated')
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [A])
  const afterTagFailure = await db.query(
    "select (select count(*)::int from public.resources) as resources, (select count(*)::int from public.tags) as tags, (select count(*)::int from public.resources where title='Tag Link Failure') as failed_resources, (select count(*)::int from public.tags where name='rollback-tag') as failed_tags",
  )
  check(
    '标签关联失败后资源/标签整体回滚',
    afterTagFailure.rows[0].resources === beforeTagFailure.rows[0].resources &&
      afterTagFailure.rows[0].tags === beforeTagFailure.rows[0].tags &&
      afterTagFailure.rows[0].failed_resources === 0 &&
      afterTagFailure.rows[0].failed_tags === 0,
    JSON.stringify(afterTagFailure.rows[0]),
  )

  const oldRpc = await db.query(
    "select public.create_resource('Legacy RPC','https://example.test/legacy','article','','',null,array['legacy']) as id",
  )
  check('旧 create_resource RPC 仍然可用', Boolean(oldRpc.rows[0].id))

  // 普通 authenticated 直接 INSERT：幂等字段为 NULL 仍应成功。
  const normalInsert = await db.query(
    "insert into public.resources (title,url,type) values ('Direct Null','https://example.test/direct','article') returning id",
  )
  check('普通 INSERT（幂等字段 NULL）成功', Boolean(normalInsert.rows[0].id))

  // 直接 INSERT 任一幂等字段都应由 BEFORE INSERT trigger 拒绝。
  const directPayloads = [
    ['仅 request_id', "insert into public.resources (title,url,type,request_id) values ('Direct Key','https://example.test/k','article','11111111-2222-4333-8444-555555555555') returning id"],
    ['仅 fingerprint', "insert into public.resources (title,url,type,request_fingerprint) values ('Direct FP','https://example.test/f','article','deadbeef') returning id"],
    ['同时指定两者', "insert into public.resources (title,url,type,request_id,request_fingerprint) values ('Direct Both','https://example.test/b','article','11111111-2222-4333-8444-666666666666','deadbeef') returning id"],
  ]
  for (const [label, sql] of directPayloads) {
    await expectFailure(
      `普通 INSERT 伪造${label}被拒绝`,
      () => db.query(sql),
      '42501',
    )
  }

  // B 创建自己的 request 记录，A 不能读取，也不能借其 request_id 命中。
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [B])
  const bShared = await create('B Shared Key', ['React'], '99999999-9999-4999-8999-999999999999', null)
  const bSharedId = bShared.rows[0].payload.id
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [A])
  const crossRead = await db.query('select id from public.resources where id=$1', [bSharedId])
  check('A 不能读取 B 的 request 资源', crossRead.rows.length === 0)
  const aSameKey = await create('A Same Key', ['React'], '99999999-9999-4999-8999-999999999999', null)
  check(
    'A 使用 B 的 request_id 只创建自己的资源',
    Boolean(aSameKey.rows[0].payload.id) && aSameKey.rows[0].payload.id !== bSharedId,
  )

  // F2：已有记录的分类后来被删除，预查仍应返回原记录，不重新写标签。
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [A])
  const retryCategory = await db.query("insert into public.categories (name) values ('Retry Category') returning id")
  const retryCategoryId = retryCategory.rows[0].id
  const retryKey = '12121212-1212-4121-8121-121212121212'
  const retryFirst = await create('Category Retry', ['retry-tag'], retryKey, retryCategoryId)
  const retryResourceId = retryFirst.rows[0].payload.id
  await db.query('delete from public.categories where id=$1', [retryCategoryId])
  const retryCountsBefore = await db.query(
    "select (select count(*)::int from public.resource_tags where resource_id=$1) as links, (select count(*)::int from public.tags where name='retry-tag') as tags",
    [retryResourceId],
  )
  const retryAgain = await create('Category Retry', ['retry-tag'], retryKey, retryCategoryId)
  const retryCountsAfter = await db.query(
    "select (select count(*)::int from public.resource_tags where resource_id=$1) as links, (select count(*)::int from public.tags where name='retry-tag') as tags",
    [retryResourceId],
  )
  check('分类删除后同 key 仍返回原记录', retryAgain.rows[0].payload.id === retryResourceId)
  check('分类删除后重试不重复写标签/关联', JSON.stringify(retryCountsAfter.rows[0]) === JSON.stringify(retryCountsBefore.rows[0]))

  // UPDATE 守卫：不得修改 request_id / request_fingerprint。
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [A])
  await expectFailure(
    'UPDATE 禁止修改 request_id',
    () => db.query("update public.resources set request_id='34343434-3434-4343-8343-343434343434' where id=$1", [payload.id]),
    '42501',
  )
  await expectFailure(
    'UPDATE 禁止修改 request_fingerprint',
    () => db.query("update public.resources set request_fingerprint='tampered' where id=$1", [payload.id]),
    '42501',
  )

  const privileges = await db.query(`
    select
      (select prosecdef from pg_proc where proname='create_resource_v2') as definer,
      (select proconfig from pg_proc where proname='create_resource_v2') as settings,
      has_function_privilege('anon','public.create_resource_v2(text,text,text,text,text,uuid,text[],uuid)','execute') as anon_exec,
      has_function_privilege('authenticated','public.create_resource_v2(text,text,text,text,text,uuid,text[],uuid)','execute') as auth_exec
  `)
  check(
    'V2 权限与 search_path 正确',
    privileges.rows[0].definer === false &&
      Number(privileges.rows[0].anon_exec) === 0 &&
      Number(privileges.rows[0].auth_exec) === 1 &&
      Array.isArray(privileges.rows[0].settings) &&
      privileges.rows[0].settings.includes('search_path=""'),
    JSON.stringify(privileges.rows[0]),
  )

  const failed = results.filter((result) => !result.ok)
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
  if (failed.length > 0) process.exitCode = 1
} finally {
  await db.close()
}
