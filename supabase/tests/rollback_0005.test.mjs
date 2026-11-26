import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'

// 0005 回滚完整性测试：
//   应用 0001..0005 -> 回滚 -> 断言函数属性/owner/策略/列权限全部还原，
//   且旧功能（旧 RPC、v2、普通 INSERT）恢复；再重新应用 0005 验证可重入。

const migrationsDir = fileURLToPath(new URL('../migrations/', import.meta.url))
const rollbackPath = fileURLToPath(
  new URL('../rollback/20261123000100_resource_writer_security.rollback.sql', import.meta.url),
)
const migrations = [
  '20261121000100_init_schema.sql',
  '20261121000200_rls_policies.sql',
  '20261121000300_create_resource_rpc.sql',
  '20261122000100_resource_idempotency.sql',
  '20261123000100_resource_writer_security.sql',
]
const A = '11111111-1111-4111-8111-111111111111'

// 从 rollback 文件里按标记切片，复用其 R7 直授 ACL 扫描区块（避免测试另写一份口径）
function sliceBetween(text, beginMarker, endMarker) {
  const begin = text.indexOf(beginMarker)
  const end = text.indexOf(endMarker)
  if (begin < 0 || end < 0 || end <= begin) {
    throw new Error(`rollback 文件缺少标记：${beginMarker} / ${endMarker}`)
  }
  return text.slice(text.indexOf('\n', begin) + 1, text.lastIndexOf('\n', end) + 1).trim()
}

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

async function functionState() {
  const { rows } = await db.query(`
    select prosecdef, pg_get_userbyid(proowner) as owner_name, proconfig
    from pg_proc where oid = 'public.create_resource_v2(text,text,text,text,text,uuid,text[],uuid)'::regprocedure
  `)
  return rows[0]
}

async function writerInInsertPolicy() {
  const { rows } = await db.query(`
    select polroles @> array[(select oid from pg_roles where rolname = 'prh_resource_writer')] as includes
    from pg_policy where polname = 'resources_insert_own'
  `)
  return rows[0]?.includes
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

  await db.query('insert into auth.users (id, email) values ($1, $2)', [A, 'rollback@example.test'])

  // --- 0005 生效时的基线 ---
  const before = await functionState()
  check('0005 已在位：SECURITY DEFINER', before.prosecdef === true)
  check('0005 已在位：owner 是 writer', before.owner_name === 'prh_resource_writer', String(before.owner_name))
  check('0005 已在位：策略包含 writer', (await writerInInsertPolicy()) === true)

  // --- 执行回滚 ---
  await db.exec('reset role')
  await db.exec(await readFile(rollbackPath, 'utf8'))

  const after = await functionState()
  check('回滚后不再是 SECURITY DEFINER', after.prosecdef === false)
  check('回滚后 owner 还原为记录中的原 owner', after.owner_name === 'postgres', String(after.owner_name))
  check(
    '回滚后仍保持空 search_path',
    Array.isArray(after.proconfig) && after.proconfig.includes('search_path=""'),
    JSON.stringify(after.proconfig),
  )
  check('回滚后策略不再包含 writer', (await writerInInsertPolicy()) === false)

  const acl = await db.query(`
    select
      has_table_privilege('authenticated', 'public.resources', 'INSERT') as auth_insert,
      has_column_privilege('authenticated', 'public.resources', 'request_id', 'INSERT') as auth_req_insert,
      has_table_privilege('prh_resource_writer', 'public.resources', 'SELECT') as writer_select,
      has_column_privilege('prh_resource_writer', 'public.resources', 'request_id', 'INSERT') as writer_req_insert,
      has_schema_privilege('prh_resource_writer', 'public', 'USAGE') as writer_usage,
      has_schema_privilege('prh_resource_writer', 'public', 'CREATE') as writer_create
  `)
  const r = acl.rows[0]
  check('回滚后 authenticated 恢复表级 INSERT（0002 模型）', r.auth_insert === true)
  check('回滚后 authenticated 形式上重新持有 request_id 列权限（由 GUC 闸门兜底）', r.auth_req_insert === true)
  check('回滚后 writer 不再持有任何 resources 表权限', r.writer_select === false)
  check('回滚后 writer 不再持有 request_id 列权限', r.writer_req_insert === false)
  // USAGE 仍为 true 属正常：public schema 默认把 USAGE 授予 PUBLIC，rollback 只回收直授项；
  // 真正需要保证的是 writer 无法在 public 下建对象。
  check('回滚后 writer 无法在 public 下建对象', r.writer_create === false)

  // 直授 ACL 全库扫描（复用 rollback R7 的扫描区块，口径与生产回滚自检一致）：
  //   has_* 无法区分"直授 / PUBLIC 隐式 / 角色继承"，而 S04 D6 FAIL 恰恰是 has_*
  //   看不到 grantor 错配留下的直授残留，因此这里必须按 aclexplode 断言。
  const scanBlock = sliceBetween(
    await readFile(rollbackPath, 'utf8'),
    'PRH-R7-WRITER-ACL-SCAN-BEGIN',
    'PRH-R7-WRITER-ACL-SCAN-END',
  )
  const directAcl = await db.query(`
    select count(*)::int as n,
           coalesce(string_agg(d.description, '; ' order by d.description), '') as detail
    from ( ${scanBlock} ) d
  `)
  check(
    '回滚后 writer 无任何直授 ACL 条目（含 auth schema USAGE / auth.uid() EXECUTE）',
    directAcl.rows[0].n === 0,
    directAcl.rows[0].detail || '0',
  )
  check(
    '回滚后执行身份已复位（current_user = session_user，SET LOCAL ROLE 未泄漏）',
    (await db.query('select current_user = session_user as same')).rows[0].same === true,
  )

  const state = await db.query(`
    select prior_function_owner, applied_at, reverted_at
    from prh_internal.migration_state where migration = '20261123000100'
  `)
  check('记账行标记为已回滚', state.rows[0]?.reverted_at !== null)
  check('记账行保留原 owner', state.rows[0]?.prior_function_owner === 'postgres')

  const role = await db.query(`select rolcanlogin, rolbypassrls from pg_roles where rolname = 'prh_resource_writer'`)
  check(
    '回滚不删除角色，且属性仍安全（由部署手册单独审批 DROP）',
    role.rows[0]?.rolcanlogin === false && role.rows[0]?.rolbypassrls === false,
  )

  // --- 回滚后功能验证 ---
  await db.exec('set role authenticated')
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [A])

  const legacy = await db.query(
    `select public.create_resource($1, $2, 'article', '', '', null, $3) as id`,
    ['Rollback Legacy', 'https://example.test/rb-legacy', ['rb-tag']],
  )
  check('回滚后旧 RPC 仍可用', typeof legacy.rows[0].id === 'string')

  const v2 = await db.query(
    `select public.create_resource_v2($1, $2, 'article', '', '', null, '{}'::text[], $3) as payload`,
    ['Rollback V2', 'https://example.test/rb-v2', 'eeeeeeee-1111-4111-8111-111111111111'],
  )
  check('回滚后 v2 仍可用（invoker + 内部 GUC）', v2.rows[0].payload?.id !== undefined)

  await db.query(
    `insert into public.resources (user_id, title, url, type, description, note)
     values ($1, 'Rollback Plain', 'https://example.test/rb-plain', 'article', '', '')`,
    [A],
  )
  const plain = await db.query(`select count(*)::int as n from public.resources where title = 'Rollback Plain'`)
  check('回滚后普通 INSERT 仍可用', plain.rows[0].n === 1)

  await expectFailure(
    '回滚后直写 request 字段被 GUC 闸门拒绝（而非列权限）',
    () =>
      db.query(
        `insert into public.resources (user_id, title, url, type, description, note, request_id, request_fingerprint)
         values ($1, 'rb forged', 'https://example.test/rb-forged', 'article', '', '', $2, 'forged')`,
        [A, 'eeeeeeee-2222-4222-8222-222222222222'],
      ),
    '42501',
  )

  await db.exec('reset role')

  // --- 重新应用 0005（可重入性 + 重放记账） ---
  const beforeReapply = await db.query('select clock_timestamp() as ts')
  await db.exec(await readFile(`${migrationsDir}20261123000100_resource_writer_security.sql`, 'utf8'))
  const reapplied = await functionState()
  check('重新应用 0005 后再次成为 SECURITY DEFINER', reapplied.prosecdef === true)
  check('重新应用后 owner 回到 writer', reapplied.owner_name === 'prh_resource_writer', String(reapplied.owner_name))

  const stateAfterReapply = await db.query(`
    select prior_function_owner, applied_at, reverted_at
    from prh_internal.migration_state where migration = '20261123000100'
  `)
  const s2 = stateAfterReapply.rows[0]
  check('重放后清除 reverted_at（不再谎报已回滚）', s2?.reverted_at === null, String(s2?.reverted_at))
  check(
    '重放后 applied_at 刷新到本次应用时刻',
    new Date(s2?.applied_at).getTime() >= new Date(beforeReapply.rows[0].ts).getTime(),
    `${beforeReapply.rows[0].ts} -> ${s2?.applied_at}`,
  )
  check(
    '重放不覆盖 prior_function_owner（仍为首次应用前的 owner）',
    s2?.prior_function_owner === 'postgres',
    String(s2?.prior_function_owner),
  )

  await db.exec('set role authenticated')
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [A])
  const v2Again = await db.query(
    `select public.create_resource_v2($1, $2, 'article', '', '', null, '{}'::text[], $3) as payload`,
    ['Reapplied V2', 'https://example.test/re-v2', 'eeeeeeee-3333-4333-8333-333333333333'],
  )
  check('重新应用后 v2 仍可创建资源', v2Again.rows[0].payload?.id !== undefined)
  await db.exec('reset role')

  // --- 已在位状态下再应用一次：prior_function_owner 绝不能被当前 owner 覆盖 ---
  // 这是最危险的一条路径：此时 SELECT 算出的 owner 就是 prh_resource_writer，
  // 只要有人往 DO UPDATE 的 set 列表里加了 prior_function_owner，回滚就再也回不去。
  await db.exec(await readFile(`${migrationsDir}20261123000100_resource_writer_security.sql`, 'utf8'))
  const stateThird = await db.query(`
    select prior_function_owner, applied_at, reverted_at
    from prh_internal.migration_state where migration = '20261123000100'
  `)
  const s3 = stateThird.rows[0]
  check(
    '已在位再应用时 prior_function_owner 仍为原 owner',
    s3?.prior_function_owner === 'postgres',
    String(s3?.prior_function_owner),
  )
  check(
    '已在位再应用不产生新的回滚标记',
    s3?.reverted_at === null,
    String(s3?.reverted_at),
  )

  const failed = results.filter((result) => !result.ok)
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
  if (failed.length > 0) process.exitCode = 1
} finally {
  await db.close()
}