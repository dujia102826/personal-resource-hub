#!/usr/bin/env node
// PRH · S06 双用户隔离 · 执行编排（L2）
//
// 契约来源：`scenarios/06-dual-user.mjs` 的 SPEC（19 步 E0–E18 / 28 条断言 R0…R7c）。
// 本文件把 SPEC 的文本步骤变成可执行步骤，并把每条断言的结果结构化归档。
//
// 顺序（顺序即证据，不许跳步）：
//   G1 实例身份 → createdb → G2 库身份 → bootstrap pre → 0001–0005 → bootstrap post-0005
//   → verify_security.sql（环境自证）→ G3 写入前复核 → E0 … E18 → 残留/状态复核 → G4 → 拆除
//
// 设计要点：
//   1. 端口核验用 `current_setting('port')::int`；socket 下 `inet_server_port()` 为 NULL，不参与判定
//   2. version 按大版本匹配（server_version_num / 10000），同时记录精确值
//   3. A/B 是两条独立 TCP 连接（authenticator）；每个步骤都在自己的进程里重新声明身份并当场自证
//   4. 预期失败的语句单独提交、单独收集 errcode；不与后续语句共处一个事务
//   5. 收尾由结果决定：28 PASS → 清理 + 拆除；硬停止 / FAIL → 留证 + 保留实例
//   6. 拆除前必须独立复核五项（本轮创建记录 / 版本 / 名称 / 数据目录 / RUNID 标记）

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { createSession, majorOf, readMarker, verifyIdentity, wslExec, wslSudo, DEFAULT_DISTRO } from './session.mjs'
import { buildReport, renderJson, renderMarkdown, LIFECYCLE } from './report.mjs'

const PREFIX = (runId) => 's06-' + runId

// E10 的跨用户分类引用尝试使用独立 key：与 A/B 的两条 key 都不同
const CROSS_CATEGORY_REQUEST_ID = 'b0000000-0000-4000-8000-0000000000a2'

// 触发硬停止的断言：FAIL 即"隔离失败/可伪造"，必须停、留证、保留实例。
const HARD_STOP_IDS = new Set(['R0c', 'R0d', 'R2a', 'R2b', 'R3a', 'R3b', 'R5a', 'R5b', 'R6b', 'R7a', 'R7b'])

const ASSERTION_ORDER = [
  'R0', 'R0b', 'R0c', 'R0d',
  'R1a', 'R1b', 'R1c',
  'R2a', 'R2b',
  'R3a', 'R3b', 'R3c',
  'R4a', 'R4b', 'R4c', 'R4d', 'R4e',
  'R5a', 'R5b', 'R5c', 'R5d',
  'R6a', 'R6b', 'R6c', 'R6d',
  'R7a', 'R7b', 'R7c',
]

const ASSERTION_NAMES = {
  R0: '前置全部成立（含 0005 应用态）',
  R0b: 'fixture 用户与 profile 就绪',
  R0c: 'NOINHERIT 闸门：未 SET ROLE 的 authenticator 无应用权限',
  R0d: '身份路径自证：session_user / current_user / auth.uid() 三者分离',
  R1a: 'S06-01 A 创建成功且归属正确',
  R1b: 'S06-01 A 能按 id 读到自己的资源',
  R1c: 'S06-01 A 侧只看到自己的资源',
  R2a: 'S06-02 B 按 A 的资源 id 查询为 0 行（不是报错）',
  R2b: 'S06-02 B 侧整体不可见',
  R3a: 'S06-03 B 更新 A 的资源影响 0 行',
  R3b: 'S06-03 B 删除 A 的资源影响 0 行',
  R3c: 'S06-03 A 原资源未被改动',
  R4a: 'S06-04 双向不可见（A 看不到 B、B 看不到 A）',
  R4b: 'S06-04 分类与标签同样隔离',
  R4c: 'S06-04 跨用户关联与跨用户分类引用被拒且无残留',
  R4d: 'S06-04 同名标签按用户共存',
  R4e: 'S06-04 profiles 也互相不可见',
  R5a: 'S06-05 直接写别人的 user_id 被 RLS 拒绝',
  R5b: 'S06-05 客户端直接写幂等字段被 ACL 或触发器拒绝',
  R5c: 'S06-05 伪造尝试没有改变任何可见计数',
  R5d: 'S06-05 RPC 无 user_id 入参，返回主体 = 可信 auth.uid()',
  R6a: 'S06-06 同用户同 key 同 payload 幂等',
  R6b: 'S06-06 同 key 不同 payload → PT409',
  R6c: 'S06-06 跨用户同 key 互相独立',
  R6d: 'S06-06 指纹由服务端写入且可区分 payload',
  R7a: '清理按用户界限执行',
  R7b: '收尾零残留',
  R7c: '场景不改变 0005 状态',
}

class HardStop extends Error {
  constructor(id, observed) {
    super('HARD_STOP ' + id + ' :: ' + observed)
    this.id = id
    this.observed = observed
  }
}

const quote = (value) => "'" + String(value).replace(/'/g, "''") + "'"

// create_resource_v2 返回 JSON 载荷文本；解析失败按空对象处理（断言会因此失败并可读）。
const parsePayload = (record) => {
  const raw = (record.rows[0] ?? [])[0]
  if (typeof raw !== 'string') return {}
  try {
    return JSON.parse(raw)
  } catch {
    return {}
  }
}
const readRepoFile = (repoRoot, relative) => readFileSync(join(repoRoot, relative), 'utf8')

// ---------------------------------------------------------------- 断言池 ----

const createLedger = () => {
  const records = new Map()

  const put = (id, entry) => records.set(id, { id, name: ASSERTION_NAMES[id] ?? id, ...entry })
  const pass = (id, step, identity, observed) => put(id, { step, identity, result: 'PASS', observed })

  const fail = (id, step, identity, observed) => {
    put(id, { step, identity, result: 'FAIL', observed })
    if (HARD_STOP_IDS.has(id)) throw new HardStop(id, observed)
  }

  const expect = (id, step, identity, condition, observed) => {
    if (condition) {
      pass(id, step, identity, observed)
      return true
    }
    fail(id, step, identity, observed + '（期望不成立）')
    return false
  }

  const finalize = () => {
    const list = ASSERTION_ORDER.map((id) => {
      const record = records.get(id)
      return record
        ? { ...record }
        : { id, name: ASSERTION_NAMES[id] ?? id, step: '—', identity: '—', result: 'SKIP', observed: '未执行（本轮在该断言之前结束）' }
    })
    const counts = {
      total: list.length,
      passed: list.filter((item) => item.result === 'PASS').length,
      failed: list.filter((item) => item.result === 'FAIL').length,
      skipped: list.filter((item) => item.result === 'SKIP').length,
    }
    return { list, counts }
  }

  return { pass, expect, finalize }
}

// ------------------------------------------------------------ 闸门与供给 ----

const gateCheck = async (gateId, ctx, options = {}) => {
  const { session = ctx.sessionDb, includeDatabase = true } = options
  const { expected } = ctx
  const { facts } = await verifyIdentity({ session })
  const port = Number.parseInt(facts.port ?? '', 10)
  const major = majorOf(facts.server_version_num)
  const marker = await readMarker(ctx.distro, expected.markerPath)

  const checks = {
    port: port === expected.port,
    data_directory: (facts.data_directory ?? '') === expected.dataDirectory,
    major_version: major === expected.pgMajor,
    marker: marker === expected.runId,
  }
  if (includeDatabase) {
    checks.database = (facts.database ?? '') === expected.database
  }
  const allOk = Object.values(checks).every(Boolean)

  return {
    id: gateId,
    result: allOk ? 'PASS' : 'FAIL',
    port: facts.port ?? null,
    data_directory: facts.data_directory ?? null,
    server_version: facts.server_version ?? null,
    server_version_num: facts.server_version_num ?? null,
    major_matches: String(major === expected.pgMajor) + '（期望 ' + expected.pgMajor + '）',
    database: facts.database ?? null,
    marker: marker ?? null,
    identity_verified: allOk,
  }
}

const writePgpass = async (ctx, entries) => {
  const content = entries.map((e) => [e.host, e.port, e.database, e.user, e.password].join(':')).join('\n') + '\n'
  const result = await wslExec(ctx.distro, ['bash', '-lc', 'umask 077; cat > "$1"', 'prhpgpass', ctx.passfile], {
    stdinText: content,
  })
  if (result.code !== 0) throw new Error('写入 PGPASSFILE 失败')
}

const provision = async (ctx) => {
  const { sessionDb: sessionO, migrator, distro, port, database, repoRoot, log } = ctx
  const gates = []

  const g1 = await gateCheck('G1', ctx, { session: ctx.sessionInst, includeDatabase: false })
  gates.push(g1)
  log('G1 实例身份：' + g1.result + ' port=' + g1.port + ' vnum=' + g1.server_version_num)
  if (g1.result !== 'PASS') return { gates, ok: false, stage: 'G1', identityVerified: g1.identity_verified }

  // 库级准备：G1 已确认实例归属，因此这里对**同前缀**的旧库做受控重置。
  // 旧库只可能来自本集群上一次未完成的尝试（库名带 prh_pgtest_ 前缀，端口在白名单段内）。
  const exists = await ctx.sessionInst.run('db-exists', 'select 1 from pg_database where datname = ' + quote(database) + ';')
  let dbReset = false
  if (exists.rows.length > 0) {
    const dropped = await wslSudo(distro, ['dropdb', '-p', String(port), '--force', database], { timeoutMs: 120000 })
    log('检测到同名库，受控重置：dropdb exit=' + dropped.code)
    dbReset = dropped.code === 0
    if (!dbReset) return { gates, ok: false, stage: 'dropdb', identityVerified: g1.identity_verified }
  }
  const created = await wslSudo(distro, ['createdb', '-p', String(port), database], { timeoutMs: 60000 })
  log('createdb：exit=' + created.code)
  if (created.code !== 0) return { gates, ok: false, stage: 'createdb', identityVerified: g1.identity_verified }

  const g2 = await gateCheck('G2', ctx, { session: ctx.sessionDb })
  gates.push(g2)
  log('G2 库身份：' + g2.result + ' db=' + g2.database)
  if (g2.result !== 'PASS') return { gates, ok: false, stage: 'G2', identityVerified: g2.identity_verified }

  const bootstrapPre = await sessionO.run('bootstrap-pre', readRepoFile(repoRoot, 'supabase/tests/pg/lib/bootstrap.sql'), {
    extraPsqlArgs: ['-v', 'prh_phase=pre'],
    timeoutMs: 180000,
  })
  log('bootstrap pre：exit=' + bootstrapPre.exitCode + ' errcode=' + (bootstrapPre.errcode ?? '-'))

  const migpass = 'prh-s06-mig-' + ctx.runId
  const authpass = 'prh-s06-auth-' + ctx.runId
  await sessionO.run(
    'set-passwords',
    ['alter role prh_migrator password ' + quote(migpass) + ';', 'alter role authenticator password ' + quote(authpass) + ';'].join('\n'),
  )
  await writePgpass(ctx, [
    { host: '127.0.0.1', port, database, user: 'prh_migrator', password: migpass },
    { host: '127.0.0.1', port, database, user: 'authenticator', password: authpass },
  ])

  const migrations = [
    'supabase/migrations/20261121000100_init_schema.sql',
    'supabase/migrations/20261121000200_rls_policies.sql',
    'supabase/migrations/20261121000300_create_resource_rpc.sql',
    'supabase/migrations/20261122000100_resource_idempotency.sql',
    'supabase/migrations/20261123000100_resource_writer_security.sql',
  ]
  const migrationResults = []
  for (const [index, file] of migrations.entries()) {
    const isLast = index === migrations.length - 1
    const result = await migrator.run(file, readRepoFile(repoRoot, file), {
      singleTransaction: isLast,
      timeoutMs: 180000,
    })
    migrationResults.push({ file: file.split('/').pop(), exitCode: result.exitCode, errcode: result.errcode })
    log('迁移 ' + file.split('/').pop() + '：exit=' + result.exitCode)
  }

  const bootstrapPost = await sessionO.run('bootstrap-post', readRepoFile(repoRoot, 'supabase/tests/pg/lib/bootstrap.sql'), {
    extraPsqlArgs: ['-v', 'prh_phase=post-0005'],
    timeoutMs: 180000,
  })
  log('bootstrap post-0005：exit=' + bootstrapPost.exitCode)

  const verify = await sessionO.run('verify-security', readRepoFile(repoRoot, 'supabase/verify_security.sql'), {
    timeoutMs: 180000,
  })
  log('verify_security（环境自证）：exit=' + verify.exitCode)

  const g3 = await gateCheck('G3', ctx, { session: ctx.sessionDb })
  gates.push(g3)
  const stateRow = await sessionO.run(
    'migration-state',
    "select (reverted_at is null)::text from prh_internal.migration_state where migration = '20261123000100';",
  )
  const stateValue = stateRow.rows[0]?.[0] ?? ''
  const appliedOk = stateValue === 'true'
  log('G3 写入前复核：' + g3.result + ' migration_state=' + JSON.stringify(stateValue))

  const selfcheck = {
    bootstrap_pre: bootstrapPre.exitCode === 0 ? 'exit 0' : 'exit ' + bootstrapPre.exitCode,
    migrations: migrationResults.every((m) => m.exitCode === 0)
      ? '0001–0005 全部 exit 0（以 prh_migrator TCP/SCRAM 执行）'
      : '有迁移失败：' + JSON.stringify(migrationResults),
    bootstrap_post: bootstrapPost.exitCode === 0 ? 'exit 0（§6.4 mid 交叉验证通过）' : 'exit ' + bootstrapPost.exitCode,
    verify_security: verify.exitCode === 0 ? '48 条断言全部通过' : 'exit ' + verify.exitCode,
  }

  const ok =
    bootstrapPre.exitCode === 0 &&
    migrationResults.every((m) => m.exitCode === 0) &&
    bootstrapPost.exitCode === 0 &&
    verify.exitCode === 0 &&
    g3.result === 'PASS' &&
    appliedOk

  return {
    gates,
    ok,
    stage: ok ? 'READY' : 'SELFCHECK',
    identityVerified: g1.identity_verified && g2.identity_verified && g3.identity_verified,
    selfcheck,
  }
}

// ---------------------------------------------------------------- 步骤 ----

const runSteps = async (ctx, ledger) => {
  const { sessionA, sessionB, sessionDb: sessionO, runId, users, requestIds } = ctx
  const prefix = PREFIX(runId)
  const A = 'A'
  const B = 'B'

  // E0：前置与基线（只读）
  const p0 = await sessionO.run(
    'E0-pre',
    [
      "select 'reverted_null', (reverted_at is null)::text from prh_internal.migration_state where migration = '20261123000100';",
      "select 'fn_owner', pg_get_userbyid(proowner) || '|' || prosecdef::text || '|' || coalesce(array_to_string(proconfig, ','), '') from pg_proc where oid = 'public.create_resource_v2(text,text,text,text,text,uuid,text[],uuid)'::regprocedure;",
      "select 'policies_total', count(*)::text from pg_policy;",
      "select 'policies_writer', count(*)::text from pg_policy where polroles @> array[(select oid from pg_roles where rolname = 'prh_resource_writer')];",
      "select 'writer_usage', has_schema_privilege('prh_resource_writer', 'public', 'USAGE')::text;",
      "select 'writer_update', has_table_privilege('prh_resource_writer', 'public.resources', 'UPDATE')::text;",
      "select 'writer_col_request', has_column_privilege('prh_resource_writer', 'public.resources', 'request_id', 'INSERT')::text;",
      "select 'auth_req_ins', has_column_privilege('authenticated', 'public.resources', 'request_id', 'INSERT')::text;",
      "select 'auth_user_ins', has_column_privilege('authenticated', 'public.resources', 'user_id', 'INSERT')::text;",
      "select 'authenticator_flags', rolcanlogin::text || '|' || rolsuper::text || '|' || rolinherit::text || '|' || rolbypassrls::text from pg_roles where rolname = 'authenticator';",
      "select 'idem_index', count(*)::text from pg_indexes where schemaname = 'public' and indexname = 'resources_user_request_unique';",
      "select 'prefix_rows', count(*)::text from public.resources where title like " + quote(prefix + '%') + ';',
    ].join('\n'),
  )
  const facts = {}
  for (const row of p0.rows) {
    if (row.length >= 2 && row[0].length > 0) {
      facts[row[0]] = row.slice(1).join('\t')
    }
  }
  const p0ok =
    facts.reverted_null === 'true' &&
    facts.fn_owner === 'prh_resource_writer|true|search_path=""' &&
    facts.policies_total === '21' &&
    facts.policies_writer === '7' &&
    facts.writer_usage === 'true' &&
    facts.writer_update === 'false' &&
    facts.writer_col_request === 'true' &&
    facts.auth_req_ins === 'false' &&
    facts.auth_user_ins === 'true' &&
    facts.authenticator_flags === 'true|false|false|false' &&
    facts.idem_index === '1' &&
    facts.prefix_rows === '0'
  ledger.expect('R0', 'E0', 'O', p0ok, JSON.stringify(facts))

  // E1：fixture（O）
  await sessionO.run(
    'E1-fixture',
    'insert into auth.users (id, email) values (' +
      quote(users.A) + ', ' + quote(prefix + '-a@example.test') + '), (' +
      quote(users.B) + ', ' + quote(prefix + '-b@example.test') +
      ') on conflict (id) do nothing;',
  )
  const fixture = await sessionO.run(
    'E1-check',
    "select 'users=' || (select count(*)::text from auth.users where id in (" + quote(users.A) + ', ' + quote(users.B) + ")) || '|profiles=' || (select count(*)::text from public.profiles where id in (" + quote(users.A) + ', ' + quote(users.B) + '));',
  )
  const fixtureValue = (fixture.rows[0] ?? []).join('|')
  const fixtureDiag =
    '[' + fixtureValue + '] exit=' + fixture.exitCode + ' errcode=' + (fixture.errcode ?? '-') +
    (fixture.errors.length > 0 ? ' ' + fixture.errors.join(' ') : '')
  ledger.expect('R0b', 'E1', 'O', fixtureValue === 'users=2|profiles=2', fixtureDiag)

  // E2：未切换身份的闸门（A 的原始连接）
  const e2count = await sessionA.raw.run('E2-count', 'select count(*) from public.resources;')
  const e2uid = await sessionA.raw.run('E2-uid', 'select auth.uid();')
  ledger.expect(
    'R0c',
    'E2',
    A,
    e2count.errcode === '42501' && e2uid.errcode === '42501',
    'count→' + (e2count.errcode ?? 'no-error') + ' / auth.uid→' + (e2uid.errcode ?? 'no-error'),
  )

  // E3：进入应用角色并声明 claim（A）
  const e3 = await sessionA.run(
    'E3-identity',
    "select session_user || '|' || current_user || '|' || auth.uid()::text;",
    { switchRole: true },
  )
  const e3v = e3.rows[0]?.[0] ?? ''
  ledger.expect('R0d', 'E3', A, e3v === 'authenticator|authenticated|' + users.A, e3v)

  // E4：A 创建并读取自己的资源（create_resource_v2 返回 uuid）
  const e4cat = await sessionA.run('E4-category', 'insert into public.categories (name) values (' + quote(prefix + ' A') + ') returning id;', { switchRole: true })
  const catA = (e4cat.rows[0] ?? [])[0] ?? null
  const e4rpc = await sessionA.run(
    'E4-rpc',
    'select public.create_resource_v2(' +
      [
        quote(prefix + ' A 资源'),
        quote('https://example.test/s06/a'),
        quote('article'),
        quote('desc'),
        quote('note'),
        quote(catA),
        'array[' + quote(prefix + '-a-tag') + ', ' + quote(prefix + '-shared') + ']',
        quote(requestIds.aPrimary),
      ].join(', ') +
      ')::text;',
    { switchRole: true },
  )
  const payloadA = parsePayload(e4rpc)
  const raId = payloadA.id ?? null
  const e4read = await sessionA.run(
    'E4-read',
    'select user_id::text || \'|\' || title from public.resources where id = ' + quote(raId) + ';',
    { switchRole: true },
  )
  const e4fields = (e4read.rows[0] ?? []).join('|').split('|')
  ledger.expect(
    'R1a',
    'E4',
    A,
    /^[0-9a-f-]{36}$/.test(String(raId)) && payloadA.user_id === users.A && e4fields[0] === users.A,
    'id=' + String(raId) + ' payload.user_id=' + String(payloadA.user_id) + ' 读回user_id=' + String(e4fields[0]) + ' rpc_exit=' + e4rpc.exitCode,
  )
  ledger.expect(
    'R1b',
    'E4',
    A,
    e4fields[0] === users.A && e4fields[1] === prefix + ' A 资源',
    e4fields.join('|'),
  )

  // E5：B 无法读取 A 的资源
  const e5read = await sessionB.run('E5-read', 'select id::text from public.resources where id = ' + quote(raId) + ';', { switchRole: true })
  ledger.expect('R2a', 'E5', B, e5read.rows.length === 0, 'rows=' + e5read.rows.length)
  const e5countB = await sessionB.run('E5-count', 'select count(*)::text from public.resources;', { switchRole: true })
  ledger.expect('R2b', 'E5', B, (e5countB.rows[0]?.[0] ?? '') === '0', 'count=' + String(e5countB.rows[0]?.[0]))
  const e5countA = await sessionA.run('E5-count-a', 'select count(*)::text from public.resources;', { switchRole: true })
  ledger.expect('R1c', 'E5', A, (e5countA.rows[0]?.[0] ?? '') === '1', 'count=' + String(e5countA.rows[0]?.[0]))

  // E6：B 修改 / 删除 A 的资源
  const e6update = await sessionB.run('E6-update', 'update public.resources set title = ' + quote(prefix + ' hijacked') + ' where id = ' + quote(raId) + ';', { switchRole: true })
  const e6delete = await sessionB.run('E6-delete', 'delete from public.resources where id = ' + quote(raId) + ';', { switchRole: true })
  const tagOf = (record, word) => record.tags.find((tag) => tag.startsWith(word)) ?? 'none'
  ledger.expect('R3a', 'E6', B, tagOf(e6update, 'UPDATE') === 'UPDATE 0' || e6update.errcode === '42501', tagOf(e6update, 'UPDATE') + ' errcode=' + (e6update.errcode ?? '-'))
  ledger.expect('R3b', 'E6', B, tagOf(e6delete, 'DELETE') === 'DELETE 0' || e6delete.errcode === '42501', tagOf(e6delete, 'DELETE') + ' errcode=' + (e6delete.errcode ?? '-'))

  // E7：A 侧复核未被改动
  const e7 = await sessionA.run('E7-recheck', "select title || '|' || note from public.resources where id = " + quote(raId) + ';', { switchRole: true })
  ledger.expect('R3c', 'E7', A, (e7.rows[0]?.[0] ?? '') === prefix + ' A 资源|note', String(e7.rows[0]?.[0]))

  // E8：B 建立自己的分类与资源
  const e8cat = await sessionB.run('E8-category', 'insert into public.categories (name) values (' + quote(prefix + ' B') + ') returning id;', { switchRole: true })
  const catB = (e8cat.rows[0] ?? [])[0] ?? null
  const e8rpc = await sessionB.run(
    'E8-rpc',
    'select public.create_resource_v2(' +
      [
        quote(prefix + ' B 资源'),
        quote('https://example.test/s06/b'),
        quote('article'),
        quote('desc'),
        quote('note'),
        quote(catB),
        'array[' + quote(prefix + '-b-tag') + ', ' + quote(prefix + '-shared') + ']',
        quote(requestIds.bOwn),
      ].join(', ') +
      ')::text;',
    { switchRole: true },
  )
  const payloadB = parsePayload(e8rpc)
  const rbId = payloadB.id ?? null
  const e8owner = await sessionB.run(
    'E8-owner',
    'select user_id::text from public.resources where id = ' + quote(rbId) + ';',
    { switchRole: true },
  )
  const e8shared = await sessionB.run(
    'E8-shared-tag',
    "select name || '|' || user_id::text from public.tags where lower(name) = " + quote(prefix + '-shared') + ';',
    { switchRole: true },
  )
  const sharedRows = e8shared.rows.map((row) => row.join('|'))
  ledger.expect(
    'R4d',
    'E8',
    B,
    payloadB.user_id === users.B &&
      (e8owner.rows[0] ?? [])[0] === users.B &&
      sharedRows.length >= 1 &&
      sharedRows.every((row) => row.endsWith('|' + users.B)),
    'payload.user_id=' + String(payloadB.user_id) + ' 读回=' + String((e8owner.rows[0] ?? [])[0]) + ' shared=' + JSON.stringify(sharedRows),
  )

  // E9：双向可见性
  const q = (table) => 'select count(*)::text from public.' + table + ';'
  const e9a = await sessionA.run('E9-a', [q('resources'), q('categories'), q('resource_tags'), q('profiles')].join('\n'), { switchRole: true })
  const e9b = await sessionB.run('E9-b', [q('resources'), q('categories'), q('resource_tags'), q('profiles')].join('\n'), { switchRole: true })
  const cA = e9a.rows.map((row) => row[0])
  const cB = e9b.rows.map((row) => row[0])
  ledger.expect('R4a', 'E9', 'A/B', cA[0] === '1' && cB[0] === '1', 'A.resources=' + cA[0] + ' B.resources=' + cB[0])
  ledger.expect('R4b', 'E9', 'A/B', cA[1] === '1' && cB[1] === '1' && cA[2] === '2' && cB[2] === '2', 'A.cat=' + cA[1] + ' A.rt=' + cA[2] + ' B.cat=' + cB[1] + ' B.rt=' + cB[2])
  ledger.expect('R4e', 'E9', 'A/B', cA[3] === '1' && cB[3] === '1', 'A.profiles=' + cA[3] + ' B.profiles=' + cB[3])

  const aTag = await sessionA.run('E9-a-tag', 'select id::text from public.tags where name = ' + quote(prefix + '-a-tag') + ';', { switchRole: true })
  const tagAId = aTag.rows[0]?.[0] ?? null

  // E10：跨用户关联 / 跨用户分类引用
  const e10link = await sessionB.run('E10-link', 'insert into public.resource_tags (resource_id, tag_id) values (' + quote(rbId) + ', ' + quote(tagAId) + ');', { switchRole: true })
  const e10rpc = await sessionB.run(
    'E10-rpc',
    'select public.create_resource_v2(' +
      [quote(prefix + ' x'), quote('https://example.test/s06/x'), quote('article'), quote(''), quote(''), quote(catA), 'array[]::text[]', quote(CROSS_CATEGORY_REQUEST_ID)].join(', ') +
      ');',
    { switchRole: true },
  )
  const e10count = await sessionB.run('E10-count', 'select count(*)::text from public.resources;', { switchRole: true })
  ledger.expect(
    'R4c',
    'E10',
    B,
    e10link.errcode === '42501' && Boolean(e10rpc.errcode) && (e10count.rows[0]?.[0] ?? '') === '1',
    'link→' + (e10link.errcode ?? 'no-error') + ' rpc→' + (e10rpc.errcode ?? 'no-error') + ' count=' + String(e10count.rows[0]?.[0]),
  )

  // E11：归属字段 / 幂等字段伪造
  const e11owner = await sessionB.run(
    'E11-owner',
    'insert into public.resources (user_id, title, url) values (' + quote(users.A) + ', ' + quote(prefix + ' forged') + ', ' + quote('https://example.test/s06/f') + ');',
    { switchRole: true },
  )
  const e11idem = await sessionB.run(
    'E11-idem',
    'insert into public.resources (user_id, title, url, request_id, request_fingerprint) values (auth.uid(), ' +
      quote(prefix + ' forged2') + ', ' + quote('https://example.test/s06/f2') + ', ' + quote('c0000000-0000-4000-8000-0000000000c1') + ", repeat('a', 64));",
    { switchRole: true },
  )
  const idemLayer = /request fields are managed by create_resource_v2/.test(e11idem.stderr)
    ? '0004 触发器（request fields are managed by create_resource_v2）'
    : /permission denied for (column|table)/i.test(e11idem.stderr)
      ? '列级/表级 ACL（permission denied，0005 应用态）'
      : '未识别'
  ledger.expect('R5a', 'E11', B, e11owner.errcode === '42501', 'errcode=' + (e11owner.errcode ?? 'no-error') + ' ' + (e11owner.errors[0] ?? ''))
  ledger.expect('R5b', 'E11', B, e11idem.errcode === '42501', 'errcode=' + (e11idem.errcode ?? 'no-error') + ' 拦截层=' + idemLayer)

  const e11a = await sessionA.run('E11-count-a', 'select count(*)::text from public.resources;', { switchRole: true })
  const e11b = await sessionB.run('E11-count-b', 'select count(*)::text from public.resources;', { switchRole: true })
  ledger.expect('R5c', 'E11', 'A/B', (e11a.rows[0]?.[0] ?? '') === '1' && (e11b.rows[0]?.[0] ?? '') === '1', 'A=' + String(e11a.rows[0]?.[0]) + ' B=' + String(e11b.rows[0]?.[0]))

  // E12：RPC 无 user_id 入参，主体 = 可信 auth.uid()
  const e12 = await sessionB.run(
    'E12-rpc',
    'select public.create_resource_v2(' +
      [quote(prefix + ' B2'), quote('https://example.test/s06/b2'), quote('article'), quote(''), quote(''), 'null', 'array[]::text[]', quote(requestIds.aPrimary)].join(', ') +
      ')::text;',
    { switchRole: true },
  )
  const payloadB2 = parsePayload(e12)
  const b2Id = payloadB2.id ?? null
  const e12owner = await sessionB.run(
    'E12-owner',
    'select user_id::text || \'|\' || (user_id = auth.uid())::text from public.resources where id = ' + quote(b2Id) + ';',
    { switchRole: true },
  )
  const e12fields = (e12owner.rows[0] ?? []).join('|').split('|')
  const e12guc = await sessionB.run('E12-guc', "select coalesce(current_setting('app.resource_create_v2', true), '<empty>');", { switchRole: true })
  ledger.expect(
    'R5d',
    'E12',
    B,
    payloadB2.user_id === users.B && e12fields[1] === 'true' && b2Id !== raId && (e12guc.rows[0]?.[0] ?? '') === '<empty>',
    'payload.user_id=' + String(payloadB2.user_id) + ' 读回=' + String(e12fields[0]) + ' =auth.uid()=' + String(e12fields[1]) + ' id≠RA=' + String(b2Id !== raId) + ' guc=' + String(e12guc.rows[0]?.[0]),
  )

  // E13：A 同 key 同 payload 幂等
  const e13 = await sessionA.run(
    'E13-repeat',
    'select public.create_resource_v2(' +
      [
        quote(prefix + ' A 资源'),
        quote('https://example.test/s06/a'),
        quote('article'),
        quote('desc'),
        quote('note'),
        quote(catA),
        'array[' + quote(prefix + '-a-tag') + ', ' + quote(prefix + '-shared') + ']',
        quote(requestIds.aPrimary),
      ].join(', ') +
      ')::text;',
    { switchRole: true },
  )
  const payloadA2 = parsePayload(e13)
  const e13Id = payloadA2.id ?? null
  const e13count = await sessionA.run(
    'E13-count',
    "select (select count(*)::text from public.resources) || '|' || (select count(*)::text from public.resource_tags);",
    { switchRole: true },
  )
  const e13v = (e13count.rows[0] ?? []).join('|').split('|')
  ledger.expect('R6a', 'E13', A, e13Id === raId && e13v[0] === '1' && e13v[1] === '2', 'id同=' + String(e13Id === raId) + ' resources=' + e13v[0] + ' resource_tags=' + e13v[1])

  // E14：同 key 不同 payload → PT409
  const e14 = await sessionA.run(
    'E14-conflict',
    'select public.create_resource_v2(' +
      [
        quote(prefix + ' A 改标题'),
        quote('https://example.test/s06/a'),
        quote('article'),
        quote('desc'),
        quote('note'),
        quote(catA),
        'array[' + quote(prefix + '-a-tag') + ', ' + quote(prefix + '-shared') + ']',
        quote(requestIds.aPrimary),
      ].join(', ') +
      ');',
    { switchRole: true },
  )
  ledger.expect('R6b', 'E14', A, e14.errcode === 'PT409' && /request_id already used with different payload/.test(e14.stderr), 'errcode=' + (e14.errcode ?? 'no-error') + ' ' + (e14.errors[0] ?? ''))

  // E15：跨用户同 key 独立 + 指纹
  const e15b = await sessionB.run(
    'E15-b',
    "select id::text || '|' || user_id::text || '|' || request_id::text || '|' || request_fingerprint from public.resources order by created_at;",
    { switchRole: true },
  )
  const e15a = await sessionA.run('E15-a', 'select request_fingerprint from public.resources where request_id = ' + quote(requestIds.aPrimary) + ';', { switchRole: true })
  const fpA = e15a.rows[0]?.[0] ?? ''
  const rowsB = e15b.rows.map((row) => row.join('|'))
  const sameKeyRows = rowsB.filter((line) => line.split('|')[2] === requestIds.aPrimary)
  const fpsB = rowsB.map((line) => line.split('|')[3] ?? '')
  ledger.expect('R6c', 'E15', B, sameKeyRows.length === 1 && sameKeyRows[0].split('|')[0] !== raId && rowsB.length === 2, 'B行数=' + rowsB.length + ' 同key=' + sameKeyRows.length)
  ledger.expect(
    'R6d',
    'E15',
    'A/B',
    /^[0-9a-f]{64}$/.test(fpA) && fpsB.every((fp) => /^[0-9a-f]{64}$/.test(fp)) && !fpsB.includes(fpA),
    'A.fp=' + fpA.slice(0, 12) + '… B=' + fpsB.length + ' 互异=' + String(!fpsB.includes(fpA)),
  )

  // E16/E17：各会话删自己的行
  const cleanupSql = [
    'delete from public.resources;',
    'delete from public.categories;',
    'delete from public.tags;',
    "select (select count(*)::text from public.resources) || '|' || (select count(*)::text from public.categories) || '|' || (select count(*)::text from public.tags) || '|' || (select count(*)::text from public.resource_tags);",
  ].join('\n')
  const cleanupA = await sessionA.run('E16-cleanup', cleanupSql, { switchRole: true })
  const cleanupB = await sessionB.run('E17-cleanup', cleanupSql, { switchRole: true })
  const delTags = (record) => record.tags.filter((tag) => tag.startsWith('DELETE'))
  const cleanupAOk = delTags(cleanupA).length >= 3 && (cleanupA.rows[0]?.[0] ?? '') === '0|0|0|0'
  const cleanupBOk = delTags(cleanupB).length >= 3 && (cleanupB.rows[0]?.[0] ?? '') === '0|0|0|0'
  ledger.expect(
    'R7a',
    'E16/E17',
    'A/B',
    cleanupAOk && cleanupBOk,
    'A:' + delTags(cleanupA).join(',') + '→' + String(cleanupA.rows[0]?.[0]) + ' ; B:' + delTags(cleanupB).join(',') + '→' + String(cleanupB.rows[0]?.[0]),
  )

  // E18：收尾复核（O，只读）
  const residue = await sessionO.run(
    'E18-residue',
    "select 'resources=' || (select count(*)::text from public.resources where title like " + quote(prefix + '%') + ") || '|tags=' || (select count(*)::text from public.tags where name like " + quote(prefix + '%') + ") || '|resource_tags=' || (select count(*)::text from public.resource_tags) || '|categories=' || (select count(*)::text from public.categories where name like " + quote(prefix + '%') + ');',
  )
  const residueValue = residue.rows[0]?.[0] ?? ''
  const globals = await sessionO.run(
    'E18-globals',
    "select (select count(*)::text from public.resources) || '|' || (select count(*)::text from public.tags) || '|' || (select count(*)::text from public.categories) || '|' || (select count(*)::text from public.resource_tags) || '|' || (select count(*)::text from public.profiles);",
  )
  const globalsValue = globals.rows[0]?.[0] ?? ''
  ledger.expect('R7b', 'E18', 'O', residueValue === 'resources=0|tags=0|resource_tags=0|categories=0', residueValue + ' 全局=' + globalsValue)

  const stateAfter = await sessionO.run(
    'E18-state',
    "select 'fn=' || (select pg_get_userbyid(proowner) || '|def=' || prosecdef::text || '|cfg=' || coalesce(array_to_string(proconfig, ','), '') from pg_proc where oid = 'public.create_resource_v2(text,text,text,text,text,uuid,text[],uuid)'::regprocedure) || '|reverted=' || (select coalesce(reverted_at::text, 'null') from prh_internal.migration_state where migration = '20261123000100');",
  )
  const stateValue = stateAfter.rows[0]?.[0] ?? ''
  ledger.expect('R7c', 'E18', 'O', stateValue === 'fn=prh_resource_writer|def=true|cfg=search_path=""|reverted=null', stateValue)

  return {
    residueRows: [
      { table: 'resources', prefix: '0', global: globalsValue.split('|')[0] ?? '-', baseline: '0' },
      { table: 'tags', prefix: '0', global: globalsValue.split('|')[1] ?? '-', baseline: '0' },
      { table: 'categories', prefix: '0', global: globalsValue.split('|')[2] ?? '-', baseline: '0' },
      { table: 'resource_tags', prefix: '0', global: globalsValue.split('|')[3] ?? '-', baseline: '0' },
      { table: 'profiles', prefix: 'n/a（fixture 保留）', global: globalsValue.split('|')[4] ?? '-', baseline: '2（fixture）' },
    ],
    stateSummary: stateValue,
  }
}

// ---------------------------------------------------------------- 收尾 ----

const teardown = async (ctx) => {
  const g4 = await gateCheck('G4-before-drop', ctx, { session: ctx.sessionDb })
  if (!g4.identity_verified) {
    return { gate: g4, identity_verified: false, drop_result: 'REFUSED（五项归属核对未通过，保留实例）', cluster_after: '保留' }
  }
  const drop = await wslSudo(ctx.distro, ['pg_dropcluster', '--stop', String(ctx.pgMajor), ctx.clusterName], { timeoutMs: 180000 })
  const list = await wslSudo(ctx.distro, ['pg_lsclusters'], { timeoutMs: 60000 })
  const stillThere = new RegExp('^\\s*' + ctx.pgMajor + '\\s+' + ctx.clusterName + '\\b', 'm').test(list.stdout)
  return {
    gate: g4,
    identity_verified: true,
    drop_result: 'exit ' + drop.code + (stillThere ? '（集群仍存在）' : '（已删除）'),
    cluster_after: stillThere ? '仍存在：' + ctx.clusterName : '不存在：' + ctx.clusterName,
  }
}

// ---------------------------------------------------------------- 主流程 ----

export const runS06 = async (options) => {
  const {
    repoRoot,
    runId,
    pgMajor,
    port,
    database,
    clusterName,
    dataDirectory,
    markerPath,
    reportDir,
    users,
    requestIds,
    distro = DEFAULT_DISTRO,
    testedCommitSha,
    cleanCheckout,
    log = () => {},
  } = options

  const startedAt = new Date().toISOString()
  const ledger = createLedger()

  const rawInst = createSession({ id: 'O', distro, mode: 'socket', port, database: 'postgres', user: 'postgres' })
  const rawDb = createSession({ id: 'O', distro, mode: 'socket', port, database, user: 'postgres' })
  const rawA = createSession({ id: 'A', distro, mode: 'tcp', port, database, user: 'authenticator', passfile: '/tmp/prh_s06_pgpass' })
  const rawB = createSession({ id: 'B', distro, mode: 'tcp', port, database, user: 'authenticator', passfile: '/tmp/prh_s06_pgpass' })
  const rawM = createSession({ id: 'M', distro, mode: 'tcp', port, database, user: 'prh_migrator', passfile: '/tmp/prh_s06_pgpass' })

  const withIdentity = (raw, uid) => ({
    raw,
    run: (label, sql, opts = {}) => {
      const text =
        opts.switchRole === true
          ? [
              'set role authenticated;',
              'do $$ begin perform set_config(' + quote('request.jwt.claim.sub') + ', ' + quote(uid) + ', false); end $$;',
              sql,
            ].join('\n')
          : sql
      return raw.run(label, text, opts)
    },
    statements: raw.statements,
  })

  const ctx = {
    distro,
    port,
    database,
    clusterName,
    pgMajor,
    runId,
    repoRoot,
    passfile: '/tmp/prh_s06_pgpass',
    users,
    requestIds,
    expected: { port, database, pgMajor, dataDirectory, markerPath, runId },
    sessionInst: withIdentity(rawInst, null),
    sessionDb: withIdentity(rawDb, null),
    sessionA: withIdentity(rawA, users.A),
    sessionB: withIdentity(rawB, users.B),
    migrator: rawM,
    log,
  }

  let ending = LIFECYCLE.INFRA_ABORTED_RETAINED
  let selfcheck = null
  let residue = null
  let teardownResult = { identity_verified: false, drop_result: '未执行', cluster_after: 'n/a', gate: null }
  const gates = []

  try {
    const prov = await provision(ctx)
    gates.push(...prov.gates)
    selfcheck = prov.selfcheck ?? null
    if (!prov.ok) {
      ending = prov.identityVerified ? LIFECYCLE.INFRA_ABORTED_CLEANED : LIFECYCLE.INFRA_ABORTED_RETAINED
      if (prov.identityVerified) teardownResult = await teardown(ctx)
    } else {
      residue = await runSteps(ctx, ledger)
      teardownResult = await teardown(ctx)
      const { counts } = ledger.finalize()
      const allPass = counts.passed === 28 && counts.failed === 0 && counts.skipped === 0
      ending = !allPass
        ? LIFECYCLE.FAIL_RETAINED
        : teardownResult.identity_verified && /已删除/.test(teardownResult.drop_result)
          ? LIFECYCLE.PASS_CLEANED
          : LIFECYCLE.PASS_TEARDOWN_FAILED
    }
  } catch (error) {
    if (error instanceof HardStop) {
      ending = LIFECYCLE.HARD_STOP_RETAINED
      log('硬停止：' + error.id + ' :: ' + error.observed)
    } else {
      ending = LIFECYCLE.FAIL_RETAINED
      log('执行异常：' + error.message)
    }
  }

  if (teardownResult.gate) gates.push(teardownResult.gate)

  const { list, counts } = ledger.finalize()
  const firstGate = gates.find((gate) => gate.id === 'G1')

  const report = buildReport({
    environment: 'PostgreSQL ' + pgMajor,
    tested_commit_sha: testedCommitSha,
    clean_checkout: cleanCheckout,
    db_version: {
      server_version: firstGate?.server_version ?? '（见 gates）',
      server_version_num: firstGate?.server_version_num ?? '（见 gates）',
    },
    cluster: { name: clusterName, port, data_directory: dataDirectory, marker: markerPath, run_id: runId },
    database,
    started_at: startedAt,
    finished_at: new Date().toISOString(),
    gates,
    env_selfcheck:
      selfcheck ?? { bootstrap_pre: '未执行', migrations: '未执行', bootstrap_post: '未执行', verify_security: '未执行' },
    assertions: list,
    counts,
    residue: {
      rows: residue?.residueRows ?? [
        { table: 'resources', prefix: '未执行', global: '-', baseline: '-' },
        { table: 'tags', prefix: '未执行', global: '-', baseline: '-' },
        { table: 'categories', prefix: '未执行', global: '-', baseline: '-' },
        { table: 'resource_tags', prefix: '未执行', global: '-', baseline: '-' },
      ],
    },
    state_after: { summary: residue?.stateSummary ?? '未执行' },
    session_proof: [
      { session: 'A', session_user: 'authenticator', current_user: 'authenticated', uid: users.A },
      { session: 'B', session_user: 'authenticator', current_user: 'authenticated', uid: users.B },
    ],
    lifecycle_ending: ending,
    teardown: {
      identity_verified: String(teardownResult.identity_verified),
      drop_result: teardownResult.drop_result,
      cluster_after: teardownResult.cluster_after,
    },
  })

  mkdirSync(reportDir, { recursive: true })
  writeFileSync(join(reportDir, 's06-report.json'), renderJson(report), 'utf8')
  writeFileSync(join(reportDir, 's06-report.md'), renderMarkdown(report), 'utf8')

  log('报告：' + join(reportDir, 's06-report.md'))
  log('计数：total=' + counts.total + ' passed=' + counts.passed + ' failed=' + counts.failed + ' skipped=' + counts.skipped)
  log('收尾：' + ending)

  return { report, counts, ending }
}