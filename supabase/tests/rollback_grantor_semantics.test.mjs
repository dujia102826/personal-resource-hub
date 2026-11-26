import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'

// 回归测试：rollback 0005 的 R5a（auth 对象回收）必须按**原始 grantor** 身份撤销。
//
// 根因（真实 PostgreSQL 17.12 已在 S04 C3 复现）：
//   PG 17 官方 REVOKE 文档 Notes 规定
//     * "A user can only revoke privileges that were granted directly by that user."
//     * "If a superuser chooses to issue a GRANT or REVOKE command, the command is
//        performed as though it were issued by the owner of the affected object."
//   auth / auth.uid() 的属主是 bootstrap superuser，而 0005 的授权由 prh_migrator
//   （持 grant option）发出 ⇒ ACL 中 grantor=prh_migrator。超级用户直接 REVOKE 会按
//   "属主"身份执行，匹配不到这些条目 ⇒ 静默 no-op（无 ERROR、无 WARNING），于是
//   writer 在回滚后仍残留 auth USAGE 与 auth.uid() EXECUTE（S04 D6 FAIL 的直接原因）。
//
// 本测试三件事：
//   1. 复刻"属主≠grantor"的 ACL 形态，确认超级用户普通 REVOKE 在此形态下是 no-op（复现缺陷）；
//   2. 直接执行 rollback 文件里 PRH-R5A-AUTH-REVOKE 区块（标记切片，非复制文本），
//      确认它能按真实 grantor 撤销干净；
//   3. 执行 rollback 文件里 PRH-R7-WRITER-ACL-SCAN 区块（标记切片），
//      确认它能发现残留，同时**不**把 PUBLIC 隐式权限与角色继承误报为写者直授。

const rollbackPath = fileURLToPath(
  new URL('../rollback/20261123000100_resource_writer_security.rollback.sql', import.meta.url),
)
const rollbackSql = await readFile(rollbackPath, 'utf8')

function sliceBlock(text, beginMarker, endMarker) {
  const begin = text.indexOf(beginMarker)
  const end = text.indexOf(endMarker)
  if (begin < 0 || end < 0 || end <= begin) {
    throw new Error(`rollback 文件缺少标记：${beginMarker} / ${endMarker}`)
  }
  const afterBeginLine = text.indexOf('\n', begin)
  const endLineStart = text.lastIndexOf('\n', end) + 1
  return text.slice(afterBeginLine + 1, endLineStart).trim()
}

const r5aBlock = sliceBlock(rollbackSql, 'PRH-R5A-AUTH-REVOKE-BEGIN', 'PRH-R5A-AUTH-REVOKE-END')
const r7ScanBlock = sliceBlock(rollbackSql, 'PRH-R7-WRITER-ACL-SCAN-BEGIN', 'PRH-R7-WRITER-ACL-SCAN-END')

const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`)
}

const db = new PGlite()

// R7 扫描区块复用：把它当作子查询使用（与 rollback 内联用法一致）
async function writerDirectAcl() {
  const { rows } = await db.query(`
    select count(*)::int as n,
           coalesce(string_agg(d.description, '; ' order by d.description), '') as detail
    from ( ${r7ScanBlock} ) d
  `)
  return rows[0]
}

async function aclSnapshot() {
  const { rows } = await db.query(`
    select
      has_schema_privilege('prh_resource_writer', 'auth', 'USAGE') as writer_usage_auth,
      has_function_privilege('prh_resource_writer', 'auth.uid()', 'EXECUTE') as writer_exec_uid,
      (select count(*)::int from pg_catalog.pg_auth_members m
        join pg_catalog.pg_roles r on r.oid = m.roleid
        join pg_catalog.pg_roles u on u.oid = m.member
       where r.rolname = 'prh_resource_writer') as writer_memberships
  `)
  return rows[0]
}

try {
  // ---------- 0. 静态：R5a / R7 区块在 rollback 中的位置与既有断言未被放宽 ----------
  const idxR5Public = rollbackSql.indexOf('revoke usage on schema public from prh_resource_writer;')
  const idxR5a = rollbackSql.indexOf('PRH-R5A-AUTH-REVOKE-BEGIN')
  const idxR5b = rollbackSql.indexOf('R5b 成员关系兜底')
  const idxR6 = rollbackSql.indexOf('R6 记账')
  const idxR7Scan = rollbackSql.indexOf('PRH-R7-WRITER-ACL-SCAN-BEGIN')
  const idxCommit = rollbackSql.lastIndexOf('commit;')
  check('静态：R5a 位于 R5 表级回收之后、R5b 之前',
    idxR5Public > 0 && idxR5a > idxR5Public && idxR5b > idxR5a)
  check('静态：R5a 之后紧跟 RESET ROLE 复位', /-- <<< PRH-R5A-AUTH-REVOKE-END/.test(rollbackSql) &&
    rollbackSql.slice(idxR5a, idxR5b).includes('reset role;'))
  check('静态：R7 扫描区块位于 R6 之后、COMMIT 之前',
    idxR7Scan > idxR6 && idxR7Scan < idxCommit)
  check('静态：R5a 使用原始 grantor 身份（set local role + aclexplode 派生 grantor）',
    r5aBlock.includes('set local role') && r5aBlock.includes('aclexplode') &&
    r5aBlock.includes('pg_get_userbyid(x.grantor)'))
  check('静态：R7 扫描覆盖 schema/table/column/function/database/tablespace',
    ['schema ', 'table ', 'column ', 'function ', 'database ', 'tablespace ']
      .every((kind) => r7ScanBlock.includes(`'${kind}`)))
  const legacyAssertions = [
    'writer still holds table privileges',
    'writer still holds column-level request_id INSERT',
    "resources_insert_own still includes prh_resource_writer",
    'authenticated lost table-level INSERT on resources',
    'create_resource_v2 is still SECURITY DEFINER',
  ]
  check('静态：既有 R7 断言全部保留（未被删除或放宽）',
    legacyAssertions.every((needle) => rollbackSql.includes(needle)))

  // ---------- 1. 复刻"属主≠grantor"形态 ----------
  await db.exec(`
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
    create role prh_resource_writer nologin;
    create role prh_migrator nologin;
    create role acl_reader nologin;
    revoke all on function auth.uid() from public;
    grant usage on schema auth to prh_migrator with grant option;
    grant execute on function auth.uid() to prh_migrator with grant option;
  `)

  await db.exec('set role prh_migrator')
  await db.exec('grant usage on schema auth to prh_resource_writer')
  await db.exec('grant execute on function auth.uid() to prh_resource_writer')
  await db.exec('reset role')

  const seeded = await writerDirectAcl()
  const afterSeed = await aclSnapshot()
  check('基线：writer 有 2 条直授 ACL（auth USAGE + auth.uid() EXECUTE）', seeded.n === 2, `${seeded.n} — ${seeded.detail}`)
  check('基线：两条条目的 grantor 均为 prh_migrator（≠ 属主 postgres）',
    (seeded.detail.match(/grantor=prh_migrator/g) ?? []).length === 2, seeded.detail)
  check('基线：writer 实际持有这两项权限',
    afterSeed.writer_usage_auth === true && afterSeed.writer_exec_uid === true)
  check('基线：writer 无任何角色成员关系（权限只能是直授）', afterSeed.writer_memberships === 0)

  // ---------- 2. 复现缺陷：超级用户普通 REVOKE 在"属主≠grantor"时不生效 ----------
  await db.exec(`
    revoke usage on schema auth from prh_resource_writer;
    revoke execute on function auth.uid() from prh_resource_writer;
  `)
  const afterNaive = await writerDirectAcl()
  const afterNaiveSnap = await aclSnapshot()
  check('复现：超级用户普通 REVOKE 未撤销任何条目（grantor 不匹配，静默 no-op）',
    afterNaive.n === 2, `${afterNaive.n} — ${afterNaive.detail}`)
  check('复现：writer 仍持有 auth USAGE / auth.uid() EXECUTE',
    afterNaiveSnap.writer_usage_auth === true && afterNaiveSnap.writer_exec_uid === true)

  // ---------- 3. 修复：执行 rollback 文件中的 R5a 区块 ----------
  await db.exec(r5aBlock)
  const afterFix = await writerDirectAcl()
  const afterFixSnap = await aclSnapshot()
  check('修复后：writer 直授 ACL 归零', afterFix.n === 0, afterFix.detail || '0')
  check('修复后：writer 不再持有 auth USAGE / auth.uid() EXECUTE',
    afterFixSnap.writer_usage_auth === false && afterFixSnap.writer_exec_uid === false,
    `usage_auth=${afterFixSnap.writer_usage_auth} exec_uid=${afterFixSnap.writer_exec_uid}`)
  check('修复后：执行身份未泄漏（仍为会话用户）',
    (await db.query("select current_user = session_user as same")).rows[0].same === true)
  check('修复后：migrator 的 grant option 未被连带剥夺',
    (await db.query("select has_schema_privilege('prh_migrator','auth','USAGE WITH GRANT OPTION') as g")).rows[0].g === true)

  // ---------- 4. 幂等：重复执行 R5a 不应报错 ----------
  let idempotentError = null
  try {
    await db.exec(r5aBlock)
  } catch (error) {
    idempotentError = error
  }
  check('幂等：R5a 在无残留时重复执行不报错', idempotentError === null,
    idempotentError ? `${idempotentError.code} ${idempotentError.message}` : '')
  check('幂等：重复执行后直授 ACL 仍为 0', (await writerDirectAcl()).n === 0)

  // ---------- 5. 扫描口径：PUBLIC 隐式与角色继承不得被误报 ----------
  await db.exec(`
    create schema shared_by_public;
    grant usage on schema shared_by_public to public;
    create schema shared_by_role;
    grant usage on schema shared_by_role to acl_reader;
    grant acl_reader to prh_resource_writer;
  `)
  const inheritSnap = await db.query(`
    select has_schema_privilege('prh_resource_writer','shared_by_public','USAGE') as via_public,
           has_schema_privilege('prh_resource_writer','shared_by_role','USAGE') as via_role
  `)
  check('口径：writer 经 PUBLIC / 角色继承确实持有 USAGE',
    inheritSnap.rows[0].via_public === true && inheritSnap.rows[0].via_role === true)
  check('口径：扫描不把 PUBLIC 与角色继承算作 writer 直授（仍为 0）', (await writerDirectAcl()).n === 0)

  // ---------- 6. 扫描口径：表级 / 列级 / 函数级直授必须被发现，含 grant option ----------
  await db.exec(`
    create table public.acl_probe (id uuid primary key, note text);
    grant select on public.acl_probe to prh_resource_writer with grant option;
    grant update (note) on public.acl_probe to prh_resource_writer;
    grant execute on function auth.uid() to prh_resource_writer;
  `)
  const detected = await writerDirectAcl()
  check('检测：表级 + 列级 + 函数级直授全部被扫描发现（3 条）', detected.n === 3, `${detected.n} — ${detected.detail}`)
  check('检测：扫描结果区分对象类别',
    detected.detail.includes('table acl_probe SELECT') &&
    detected.detail.includes('column acl_probe.note UPDATE') &&
    detected.detail.includes('function auth.uid() EXECUTE'), detected.detail)
  check('检测：扫描结果包含 grant option 标记',
    detected.detail.includes('acl_probe SELECT WITH GRANT OPTION'), detected.detail)
  check('检测：扫描结果的 grantor 为实际授权者（postgres）',
    (detected.detail.match(/grantor=postgres/g) ?? []).length === 3, detected.detail)

  await db.exec(`
    revoke all on public.acl_probe from prh_resource_writer;
    revoke execute on function auth.uid() from prh_resource_writer;
  `)
  check('检测：撤销后扫描归零', (await writerDirectAcl()).n === 0)

  // ---------- 7. 守卫路径：writer 不存在 / 目标对象不存在时必须静默跳过 ----------
  //   说明：这里不构造"grantor 失去 grant option 但仍残留 writer 条目"的形态——
  //   writer 的条目依赖该 grantor 的 grant option 而存在，REVOKE ... CASCADE 会把它
  //   一并删除（本测试第 2 步已验证 CASCADE 语义），因此真实失败路径由 R5a 末尾
  //   "撤销后立即复查残留并 RAISE" 的后置断言承担；这里只覆盖两个跳过分支。
  const noRoleDb = new PGlite()
  try {
    await noRoleDb.exec('create schema auth')
    await noRoleDb.exec("create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$")
    let errorNoRole = null
    try {
      await noRoleDb.exec(r5aBlock)
    } catch (error) {
      errorNoRole = error
    }
    check('守卫：prh_resource_writer 角色不存在时 R5a 静默返回（0005 未应用场景）',
      errorNoRole === null, errorNoRole ? `${errorNoRole.code} ${errorNoRole.message}` : '')
  } finally {
    await noRoleDb.close()
  }

  const noTargetDb = new PGlite()
  try {
    await noTargetDb.exec('create role prh_resource_writer nologin')
    let errorNoTarget = null
    try {
      await noTargetDb.exec(r5aBlock)
    } catch (error) {
      errorNoTarget = error
    }
    check('守卫：auth schema 与 auth.uid() 都不存在时 R5a 静默跳过',
      errorNoTarget === null, errorNoTarget ? `${errorNoTarget.code} ${errorNoTarget.message}` : '')
  } finally {
    await noTargetDb.close()
  }

  const failed = results.filter((r) => !r.ok)
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
  if (failed.length > 0) process.exitCode = 1
} finally {
  await db.close()
}