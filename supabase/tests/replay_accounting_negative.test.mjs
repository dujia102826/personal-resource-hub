import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { PGlite } from '@electric-sql/pglite'

// S9 记账闸门的**负向反证**（L1 / PGlite）：
//   构造"0005 已回滚"的真实前置状态（reverted_at 非空、函数回到 0004 形态），
//   然后把 S4 的正确 UPSERT（on conflict … do update set reverted_at = null …）
//   在**派生副本**里换成 on conflict (migration) do nothing，
//   真实执行派生迁移，断言：
//     1) 迁移被 S9 的记账闸门当场拒绝，SQLSTATE = P0001，消息含
//        "migration_state still marked as reverted after apply"；
//     2) 失败事务没有留下任何部分应用（记账 / 函数属性 / 策略 / 权限 / 身份全部与执行前一致）；
//     3) 同一前置换用**未修改**的正式迁移则重放成功（证明失败只由"sabotage"造成，
//        不是前状态不合法或环境问题）。
//
// 纪律：本文件不连接真实数据库、不读 env、不起子进程；只读正式 Migration 与 rollback 文件，
//       派生副本只存在于内存，**不落盘、不改原文件**（读取前后比对 SHA-256 自证）。
// 证据等级：PGlite（L1）。真实 PostgreSQL 上的负向反证（L3）尚未执行，本测试不构成 L3 证据。

const migrationsDir = fileURLToPath(new URL('../migrations/', import.meta.url))
const migrationPath = `${migrationsDir}20261123000100_resource_writer_security.sql`
const rollbackPath = fileURLToPath(
  new URL('../rollback/20261123000100_resource_writer_security.rollback.sql', import.meta.url),
)
const baseMigrations = [
  '20261121000100_init_schema.sql',
  '20261121000200_rls_policies.sql',
  '20261121000300_create_resource_rpc.sql',
  '20261122000100_resource_idempotency.sql',
]
const UPSERT_ANCHOR = 'insert into prh_internal.migration_state (migration, prior_function_owner)'
const UPSERT_CLAUSE = /on conflict \(migration\) do update\s+set\s+reverted_at = null,\s+applied_at\s+= now\(\)\s*;/
const SABOTAGED_CLAUSE = 'on conflict (migration) do nothing;'
const S9_ACCOUNTING_MESSAGE = 'migration_state still marked as reverted after apply'

const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`)
}

const countOccurrences = (haystack, needle) => haystack.split(needle).length - 1

// 与 rollback_0005.test.mjs 同口径的按标记切片（切割点取行首，避免留下悬空注释前缀）
function sliceBetween(text, beginMarker, endMarker) {
  const begin = text.indexOf(beginMarker)
  const end = text.indexOf(endMarker)
  if (begin < 0 || end < 0 || end <= begin) {
    throw new Error(`rollback 文件缺少标记：${beginMarker} / ${endMarker}`)
  }
  return text.slice(text.indexOf('\n', begin) + 1, text.lastIndexOf('\n', end) + 1).trim()
}

// 从正式 Migration 中**按语句边界**提取 S4 的 UPSERT 块，再只替换其冲突处理子句。
// 任何"定位不唯一 / 命中数不符 / 替换后与预期不符"都直接抛错 → 测试立即失败。
function buildSabotagedMigration(sql) {
  const anchors = countOccurrences(sql, UPSERT_ANCHOR)
  if (anchors !== 1) {
    throw new Error(`S4 UPSERT 锚点必须唯一，实际命中 ${anchors} 次：${UPSERT_ANCHOR}`)
  }
  const begin = sql.indexOf(UPSERT_ANCHOR)
  const appliedAt = sql.indexOf('applied_at', begin)
  if (appliedAt < 0) throw new Error('S4 UPSERT 块内找不到 applied_at，无法确定语句结尾')
  const end = sql.indexOf(';', appliedAt) + 1
  if (end <= 0) throw new Error('S4 UPSERT 块缺少语句终止符 ;')
  const block = sql.slice(begin, end)

  const clauseHitsInBlock = (block.match(new RegExp(UPSERT_CLAUSE, 'g')) ?? []).length
  const clauseHitsInFile = (sql.match(new RegExp(UPSERT_CLAUSE, 'g')) ?? []).length
  if (clauseHitsInBlock !== 1) {
    throw new Error(`S4 UPSERT 块内 on conflict … do update 子句必须唯一，实际 ${clauseHitsInBlock} 次`)
  }
  if (clauseHitsInFile !== 1) {
    throw new Error(`正式 Migration 内 on conflict … do update 子句必须唯一，实际 ${clauseHitsInFile} 次`)
  }

  const originalClause = block.match(UPSERT_CLAUSE)[0]
  const variantBlock = block.replace(UPSERT_CLAUSE, SABOTAGED_CLAUSE)
  const derived = sql.slice(0, begin) + variantBlock + sql.slice(end)

  return { block, originalClause, variantBlock, derived, begin, end }
}

const sha256 = (text) => createHash('sha256').update(text, 'utf8').digest('hex')

async function functionState(db) {
  const { rows } = await db.query(`
    select prosecdef, pg_get_userbyid(proowner) as owner_name, proconfig
    from pg_proc where oid = 'public.create_resource_v2(text,text,text,text,text,uuid,text[],uuid)'::regprocedure
  `)
  return rows[0]
}

// 结构化快照：把"记账 / 函数 / 策略 / writer 权限 / 直授 ACL / 成员关系 / 角色属性 / 执行身份"
// 逐项压成可逐行比对的字符串数组，用于证明失败事务零残留。
async function snapshot(db, scanBlock) {
  const lines = []
  const push = (tag, row) => lines.push([tag, ...Object.values(row)].join('|'))

  const state = await db.query(`
    select migration, prior_function_owner, applied_at,
           (reverted_at is null) as reverted_is_null, reverted_at
    from prh_internal.migration_state where migration = '20261123000100'
  `)
  for (const row of state.rows) push('MSTATE', row)
  const count = await db.query('select count(*)::int as n from prh_internal.migration_state')
  push('MSTATE_COUNT', count.rows[0])

  const fn = await db.query(`
    select pg_get_userbyid(proowner) as owner_name, prosecdef, proconfig::text as proconfig
    from pg_proc where oid = 'public.create_resource_v2(text,text,text,text,text,uuid,text[],uuid)'::regprocedure
  `)
  push('FUNC', fn.rows[0])

  const policies = await db.query(`
    select polname, polroles::text as roles, polcmd::text as cmd
    from pg_policy order by polname
  `)
  for (const row of policies.rows) push('POLICY', row)

  const tablePrivs = await db.query(`
    select t, p, has_table_privilege('prh_resource_writer', t, p) as ok
    from (values ('public.resources'),('public.tags'),('public.resource_tags'),('public.categories')) v(t)
    cross join (values ('SELECT'),('INSERT'),('UPDATE'),('DELETE')) x(p)
    order by 2,3
  `)
  for (const row of tablePrivs.rows) push('WPRIV', row)

  const colPrivs = await db.query(`
    select v.t, v.c, p, has_column_privilege('prh_resource_writer', v.t, v.c, p) as ok
    from (values ('public.resources','request_id'),('public.resources','title'),('public.tags','name')) v(t,c)
    cross join (values ('SELECT'),('INSERT'),('UPDATE')) x(p)
    order by 2,3,4
  `)
  for (const row of colPrivs.rows) push('WCOL', row)

  const schemaPrivs = await db.query(`
    select s, p, has_schema_privilege('prh_resource_writer', s, p) as ok
    from (values ('public'),('auth'),('prh_internal')) v(s)
    cross join (values ('USAGE'),('CREATE')) x(p)
    order by 2,3
  `)
  for (const row of schemaPrivs.rows) push('WSCHEMA', row)

  const members = await db.query(`
    select count(*)::int as n from pg_auth_members am
    where am.roleid = 'prh_resource_writer'::regrole
  `)
  push('MEMBERS', members.rows[0])

  const role = await db.query(`
    select rolcanlogin, rolsuper, rolinherit, rolbypassrls, rolcreatedb, rolcreaterole
    from pg_roles where rolname = 'prh_resource_writer'
  `)
  push('ROLE', role.rows[0])

  const identity = await db.query('select current_user = session_user as same')
  push('IDENTITY', identity.rows[0])

  // 直授 ACL 全库扫描：复用 rollback 的 R7 扫描区块，口径与生产回滚自检一致
  const direct = await db.query(`
    select count(*)::int as n,
           coalesce(string_agg(d.description, '; ' order by d.description), '') as detail
    from ( ${scanBlock} ) d
  `)
  push('DIRECT_ACL', direct.rows[0])

  return lines
}

function diffLines(before, after) {
  const diffs = []
  const max = Math.max(before.length, after.length)
  for (let i = 0; i < max; i += 1) {
    if (before[i] !== after[i]) diffs.push(`#${i}: ${before[i] ?? '<缺失>'} -> ${after[i] ?? '<缺失>'}`)
  }
  return diffs
}

try {
  // ---------- 0) 派生副本构造（纯文本，不触库） ----------
  const originalBytes = await readFile(migrationPath)
  const migrationSql = originalBytes.toString('utf8')
  const originalHash = createHash('sha256').update(originalBytes).digest('hex')

  let sabotage = null
  let buildError = null
  try {
    sabotage = buildSabotagedMigration(migrationSql)
  } catch (error) {
    buildError = error
  }
  check(
    '能从正式 Migration 唯一定位并提取 S4 UPSERT 块（锚点与 on conflict 子句各唯一命中）',
    buildError === null,
    buildError ? buildError.message : `${sabotage.originalClause.split('\n')[0].trim()} …`,
  )
  if (buildError) throw buildError

  check(
    '派生副本只改冲突处理子句（其余字节完全一致）',
    sabotage.derived.length === migrationSql.length - sabotage.originalClause.length + SABOTAGED_CLAUSE.length &&
      sabotage.derived.startsWith(migrationSql.slice(0, sabotage.begin)) &&
      sabotage.derived.endsWith(migrationSql.slice(sabotage.end)),
    `${sabotage.originalClause.length} B -> ${SABOTAGED_CLAUSE.length} B`,
  )
  check(
    '派生副本中 do update 归零、do nothing 唯一命中',
    countOccurrences(sabotage.derived, 'on conflict (migration) do update') === 0 &&
      countOccurrences(sabotage.derived, SABOTAGED_CLAUSE) === 1,
    `do update=${countOccurrences(sabotage.derived, 'on conflict (migration) do update')}, do nothing=${countOccurrences(sabotage.derived, SABOTAGED_CLAUSE)}`,
  )
  check(
    '派生副本仍保留 S9 记账闸门断言（失败必须来自 S9，而不是语法/其他闸门）',
    countOccurrences(sabotage.derived, S9_ACCOUNTING_MESSAGE) === 1,
    `命中 ${countOccurrences(sabotage.derived, S9_ACCOUNTING_MESSAGE)} 次`,
  )
  check(
    '正式 Migration 文件未被修改（读取前后 SHA-256 一致）',
    sha256((await readFile(migrationPath)).toString('utf8')) === originalHash,
    originalHash,
  )

  // ---------- 1) 构造"已回滚"真实前置状态 ----------
  const db = new PGlite()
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

    for (const file of baseMigrations) {
      await db.exec(await readFile(`${migrationsDir}${file}`, 'utf8'))
    }
    await db.exec(migrationSql)
    const applied = await functionState(db)
    check(
      '基线：正式 0005 已在位（SECURITY DEFINER + writer 属主）',
      applied.prosecdef === true && applied.owner_name === 'prh_resource_writer',
      `${applied.owner_name} prosecdef=${applied.prosecdef}`,
    )

    await db.exec(await readFile(rollbackPath, 'utf8'))

    const pre = await db.query(`
      select prior_function_owner, applied_at, reverted_at,
             (reverted_at is not null) as reverted_not_null
      from prh_internal.migration_state where migration = '20261123000100'
    `)
    const preState = pre.rows[0]
    check(
      '前置：migration_state 存在 1 行且 reverted_at 非空',
      pre.rows.length === 1 && preState.reverted_not_null === true,
      String(preState.reverted_at),
    )
    check(
      '前置：prior_function_owner 未被回滚改写（可安全重放）',
      preState.prior_function_owner === 'postgres',
      String(preState.prior_function_owner),
    )
    const preFn = await functionState(db)
    check(
      '前置：函数回到 0004 形态（owner=prior、prosecdef=false、search_path=""）',
      preFn.prosecdef === false &&
        preFn.owner_name === 'postgres' &&
        Array.isArray(preFn.proconfig) &&
        preFn.proconfig.includes('search_path=""'),
      `${preFn.owner_name} prosecdef=${preFn.prosecdef} ${JSON.stringify(preFn.proconfig)}`,
    )
    const preWriter = await db.query(`
      select has_table_privilege('prh_resource_writer','public.resources','SELECT') as sel,
             has_column_privilege('prh_resource_writer','public.resources','request_id','INSERT') as req_ins,
             (select count(*)::int from pg_auth_members where roleid = 'prh_resource_writer'::regrole) as members
    `)
    check(
      '前置：writer 不持有 resources 表/列权限且成员关系 0 行',
      preWriter.rows[0].sel === false && preWriter.rows[0].req_ins === false && preWriter.rows[0].members === 0,
      JSON.stringify(preWriter.rows[0]),
    )
    const prePolicy = await db.query(`
      select polroles @> array[(select oid from pg_roles where rolname = 'prh_resource_writer')] as includes
      from pg_policy where polname = 'resources_insert_own'
    `)
    check('前置：resources_insert_own 策略不含 writer', prePolicy.rows[0].includes === false)

    const scanBlock = sliceBetween(
      await readFile(rollbackPath, 'utf8'),
      'PRH-R7-WRITER-ACL-SCAN-BEGIN',
      'PRH-R7-WRITER-ACL-SCAN-END',
    )
    const beforeSnapshot = await snapshot(db, scanBlock)
    check('前置快照已采集（用于失败后逐项比对）', beforeSnapshot.length > 40, `${beforeSnapshot.length} 行`)

    // ---------- 2) 执行派生（do nothing）迁移：必须被 S9 拒绝 ----------
    let sabotageError = null
    try {
      await db.exec(sabotage.derived)
    } catch (error) {
      sabotageError = error
    }
    check(
      '派生（do nothing）迁移被当场拒绝：SQLSTATE = P0001',
      sabotageError !== null && sabotageError.code === 'P0001',
      sabotageError ? `${sabotageError.code ?? '无 code'} ${sabotageError.message ?? ''}`.trim() : '未抛错（假绿）',
    )
    check(
      `错误消息指向 S9 记账闸门（含 "${S9_ACCOUNTING_MESSAGE}"）`,
      sabotageError !== null && String(sabotageError.message ?? '').includes(S9_ACCOUNTING_MESSAGE),
      String(sabotageError?.message ?? ''),
    )
    check(
      '失败原因不是其他闸门或语法错误',
      sabotageError !== null &&
        !/syntax error|does not exist|must be SECURITY DEFINER|owner is|search_path must be empty|must not|must be able/.test(
          String(sabotageError.message ?? ''),
        ),
      String(sabotageError?.message ?? '').slice(0, 120),
    )

    // 失败事务后的收敛：显式 rollback（无活动事务时 PG 只发 WARNING）+ 连接可用性自证，
    // 不单纯依赖"db.exec() 抛过错"就宣称状态未变化。
    try {
      await db.exec('rollback')
    } catch {
      // 无活动事务时的报错/告警可忽略；下面的 select 才是可用性证据
    }
    const alive = await db.query('select 1 as ok')
    check('失败事务后连接可用（已显式 rollback 收敛）', alive.rows[0].ok === 1)

    // ---------- 3) 失败后状态逐项核对 ----------
    const afterSnapshot = await snapshot(db, scanBlock)
    const diffs = diffLines(beforeSnapshot, afterSnapshot)
    check(
      '失败事务零残留：记账/函数/策略/权限/直授 ACL/成员/身份逐项与执行前一致',
      diffs.length === 0,
      diffs.length === 0 ? `${afterSnapshot.length} 行完全一致` : diffs.slice(0, 4).join(' ｜ '),
    )

    const post = await db.query(`
      select prior_function_owner, applied_at, reverted_at, (reverted_at is not null) as reverted_not_null
      from prh_internal.migration_state where migration = '20261123000100'
    `)
    check(
      'reverted_at 仍然非空且值未变',
      post.rows[0].reverted_not_null === true &&
        String(post.rows[0].reverted_at) === String(preState.reverted_at),
      `${preState.reverted_at} -> ${post.rows[0].reverted_at}`,
    )
    check(
      'applied_at 未被错误更新',
      String(post.rows[0].applied_at) === String(preState.applied_at),
      `${preState.applied_at} -> ${post.rows[0].applied_at}`,
    )
    const postFn = await functionState(db)
    check(
      '函数 owner / SECURITY DEFINER / search_path 与执行前一致',
      postFn.owner_name === 'postgres' &&
        postFn.prosecdef === false &&
        JSON.stringify(postFn.proconfig) === JSON.stringify(preFn.proconfig),
      `${postFn.owner_name} prosecdef=${postFn.prosecdef}`,
    )
    const postPolicy = await db.query(`
      select polroles @> array[(select oid from pg_roles where rolname = 'prh_resource_writer')] as includes
      from pg_policy where polname = 'resources_insert_own'
    `)
    check('未留下部分应用的策略变化（策略仍不含 writer）', postPolicy.rows[0].includes === false)
    const postAcl = await db.query(`
      select count(*)::int as n from ( ${scanBlock} ) d
    `)
    check('未留下部分授权的 ACL 残留（直授条目 0）', postAcl.rows[0].n === 0, String(postAcl.rows[0].n))

    // ---------- 4) 可重复性：同一反证再执行一次，结论与状态不变 ----------
    let secondError = null
    try {
      await db.exec(sabotage.derived)
    } catch (error) {
      secondError = error
    }
    try {
      await db.exec('rollback')
    } catch {
      // 同上
    }
    const thirdSnapshot = await snapshot(db, scanBlock)
    check(
      '可重复运行：同一派生迁移再次被 P0001 拒绝且状态仍不变',
      secondError !== null &&
        secondError.code === 'P0001' &&
        String(secondError.message ?? '').includes(S9_ACCOUNTING_MESSAGE) &&
        diffLines(beforeSnapshot, thirdSnapshot).length === 0,
      secondError ? String(secondError.code) : '未抛错',
    )

    // ---------- 5) 正向对照：同一前置 + 未修改迁移 → 重放成功 ----------
    let positiveError = null
    try {
      await db.exec(migrationSql)
    } catch (error) {
      positiveError = error
    }
    const finalState = await db.query(`
      select applied_at, reverted_at, (reverted_at is null) as reverted_is_null, prior_function_owner
      from prh_internal.migration_state where migration = '20261123000100'
    `)
    const finalFn = await functionState(db)
    check(
      '正向对照：同一前置换用未修改的正式迁移可成功重放（失败只由 sabotage 造成）',
      positiveError === null,
      positiveError ? `${positiveError.code ?? ''} ${positiveError.message ?? ''}`.trim() : '无错误',
    )
    check(
      '正向对照：重放后 reverted_at 归零、owner 回到 writer、prosecdef=true',
      finalState.rows[0].reverted_is_null === true &&
        finalState.rows[0].prior_function_owner === 'postgres' &&
        finalFn.owner_name === 'prh_resource_writer' &&
        finalFn.prosecdef === true,
      `${finalFn.owner_name} reverted_is_null=${finalState.rows[0].reverted_is_null}`,
    )
  } finally {
    await db.close()
  }

  const failed = results.filter((result) => !result.ok)
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
  if (failed.length > 0) process.exitCode = 1
} catch (error) {
  console.error(`\n测试中止：${error?.stack ?? error}`)
  process.exitCode = 1
}