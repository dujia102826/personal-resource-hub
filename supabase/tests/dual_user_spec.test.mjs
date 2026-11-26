import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { SPEC, NAMESPACE } from './pg/scenarios/06-dual-user.mjs'

// PRH · L0（纯静态）测试：S06 双用户隔离 SPEC 的自洽性与"实现依据"交叉核对。
//
// 本套件不连接数据库、不起子进程、不执行任何 SQL：只做两件事
//   1) 校验 SPEC 自身结构（步骤/断言引用闭合、身份界限、禁止项覆盖）；
//   2) 把 SPEC 声称的"实现依据"逐条对回源码文本（0001 / 0002 / 0004 / 0005 / bootstrap.sql），
//      防止 SPEC 用猜测代替实现事实。
//
// 证据等级：L0。它**不能**证明任何隔离成立；隔离证据只可能来自真实 PostgreSQL（L2）。

const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`)
}

const read = (relPath) => readFile(fileURLToPath(new URL(relPath, import.meta.url)), 'utf8')

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

const countOccurrences = (haystack, needle) => haystack.split(needle).length - 1

try {
  // ---------------------------------------------------------------- 结构：基本信息
  check('SPEC.id = S06', SPEC.id === 'S06', SPEC.id)
  check('SPEC.stage = P6', SPEC.stage === 'P6', SPEC.stage)
  check('SPEC 声明证据等级为 L2（目标）', /L2/.test(SPEC.evidenceTier), SPEC.evidenceTier.slice(0, 40) + '…')
  check(
    'SPEC 明确 L1（PGlite）不得替代 L2',
    /L1/.test(SPEC.evidenceTier) && /不能|不得/.test(SPEC.evidenceTier),
  )

  // ---------------------------------------------------------------- 结构：身份
  const identityIds = SPEC.identities.map((i) => i.id)
  check('身份集合恰好是 O / A / B', JSON.stringify(identityIds) === JSON.stringify(['O', 'A', 'B']), identityIds.join(','))
  check(
    'O 明确只承担前置 / fixture / 收尾且不承担隔离断言',
    /不承担任何隔离断言/.test(SPEC.identities[0].description),
  )
  check(
    'A / B 均声明 authenticator → set role authenticated 路径',
    SPEC.identities.slice(1).every((i) => /authenticator/.test(i.description) && /set role authenticated/.test(i.description)),
  )
  check('A / B 是两条独立连接（不共享 GUC）', /独立第二连接/.test(SPEC.identities[2].description))

  // ---------------------------------------------------------------- 结构：步骤与断言闭合
  const steps = SPEC.steps
  const assertions = SPEC.assertions
  const stepIds = steps.map((s) => s.id)
  const assertionIds = assertions.map((a) => a.id)

  check('步骤 id 无重复', new Set(stepIds).size === stepIds.length, `${stepIds.length} steps`)
  check('断言 id 无重复', new Set(assertionIds).size === assertionIds.length, `${assertionIds.length} assertions`)
  check(
    '每个步骤都有 identity / title / sql / expect',
    steps.every((s) => s.identity && s.title && s.sql && s.expect),
  )
  check(
    '步骤的 identity 都在身份集合内',
    steps.every((s) => identityIds.includes(s.identity)),
    [...new Set(steps.map((s) => s.identity))].join(','),
  )

  const referenced = new Set(steps.flatMap((s) => s.assertions ?? []))
  const unknownRefs = [...referenced].filter((id) => !assertionIds.includes(id))
  check('步骤引用的断言 id 全部存在（引用闭合）', unknownRefs.length === 0, unknownRefs.join(',') || 'none')
  const orphans = assertionIds.filter((id) => !referenced.has(id))
  check('没有从未被步骤引用的孤儿断言', orphans.length === 0, orphans.join(',') || 'none')
  check(
    '每条断言都写了 expect 与 evidence',
    assertions.every((a) => a.expect && a.evidence),
  )
  check(
    '每条会失败的断言都写了 onFail（停止而非重试）',
    assertions.every((a) => typeof a.onFail === 'string' && a.onFail.length > 0),
  )

  // ---------------------------------------------------------------- 结构：六个子场景覆盖
  const prefixes = ['R1', 'R2', 'R3', 'R4', 'R5', 'R6']
  for (const prefix of prefixes) {
    const ids = assertionIds.filter((id) => id.startsWith(prefix) && /^R\d[a-z]$/.test(id))
    check(`子场景 ${prefix.replace('R', 'S06-0')} 有断言且被引用`, ids.length > 0 && ids.every((id) => referenced.has(id)), ids.join(','))
  }
  check(
    '步骤标题覆盖 S06-01 … S06-06 六个子场景',
    ['S06-01', 'S06-02', 'S06-03', 'S06-04', 'S06-05', 'S06-06'].every((tag) =>
      steps.some((s) => s.title.includes(tag)),
    ),
  )

  // ---------------------------------------------------------------- 结构：身份界限（禁止 superuser 代跑）
  const roleSteps = steps.filter((s) => /set role/i.test(s.sql))
  check('存在切换角色的步骤（身份路径不是空的）', roleSteps.length > 0, roleSteps.map((s) => s.id).join(','))
  check(
    'O（postgres）步骤里不得出现 set role（禁止 superuser 冒充用户）',
    roleSteps.every((s) => s.identity !== 'O'),
    roleSteps.filter((s) => s.identity === 'O').map((s) => s.id).join(',') || 'none',
  )
  check(
    'A 会话只声明 A 的 claim、B 会话只声明 B 的 claim',
    steps
      .filter((s) => s.identity === 'A' || s.identity === 'B')
      .every((s) => {
        const claims = [...s.sql.matchAll(/set_config\('request\.jwt\.claim\.sub', '([0-9a-f-]{36})'/g)].map((m) => m[1])
        if (claims.length === 0) return true
        return claims.every((c) => c === NAMESPACE.users[s.identity])
      }),
  )
  const claimDecls = countOccurrences(
    steps
      .filter((s) => s.identity === 'A' || s.identity === 'B')
      .map((s) => s.sql)
      .join('\n'),
    "set_config('request.jwt.claim.sub'",
  )
  check('A / B 会话各声明一次 claim（合计 2 次，无重复声明）', claimDecls === 2, String(claimDecls))
  check(
    'O 步骤不做业务写（只允许 fixture 的 auth.users 插入）',
    steps
      .filter((s) => s.identity === 'O')
      .every((s) => !/insert into public\.|update public\.|delete from public\./i.test(s.sql)),
  )

  // ---------------------------------------------------------------- 结构：UUID / request_id 常量
  const ids = NAMESPACE.users
  check('A / B 的 UUID 都是合法 uuid v4', UUID_V4.test(ids.A) && UUID_V4.test(ids.B), `${ids.A} / ${ids.B}`)
  check('A 与 B 的 UUID 不同', ids.A !== ids.B)
  check(
    'request_id 常量都是合法 uuid v4',
    Object.values(NAMESPACE.requestIds).every((v) => UUID_V4.test(v)),
    Object.values(NAMESPACE.requestIds).join(' / '),
  )
  const aKey = NAMESPACE.requestIds.aPrimary
  check(
    '跨用户同 key 的设计成立：A 的 request_id 出现在 B（E12/E15）的步骤文本里',
    steps.filter((s) => s.identity === 'B' && s.sql.includes(aKey)).length >= 2,
  )

  // ---------------------------------------------------------------- 结构：runner 支撑声明
  check('SPEC 声明 runner 已支持双会话（执行器入库）', SPEC.runnerSupport.supported === true)
  check(
    'SPEC 给出执行器组成（≥4 条，且含会话原语与双会话编排）',
    SPEC.runnerSupport.minimalExtension.length >= 4 &&
      /session\.mjs/.test(SPEC.runnerSupport.minimalExtension.join('\n')) &&
      /dual\.mjs/.test(SPEC.runnerSupport.minimalExtension.join('\n')),
  )
  check(
    'SPEC 声明执行仍受闸门与范围约束、--plan 行为不变',
    /闸门|受闸门/.test(SPEC.runnerSupport.notInThisRound) &&
      /--plan/.test(SPEC.runnerSupport.notInThisRound) &&
      /不变/.test(SPEC.runnerSupport.notInThisRound),
  )

  // ---------------------------------------------------------------- 结构：禁止项与停止策略
  const forbidden = SPEC.forbidden.join('\n')
  check('禁止项覆盖：superuser 不得代跑隔离断言', /superuser/.test(forbidden) && /隔离断言|不得代替/.test(forbidden))
  check('禁止项覆盖：不得用 set role 冒充另一个用户', /冒充/.test(forbidden))
  check('禁止项覆盖：不得把 L1 结论标为 L2', /L1/.test(forbidden))
  check('禁止项覆盖：不得重算 fingerprint 替代服务端行为', /fingerprint/.test(forbidden))
  check('禁止项覆盖：不得修改 Migration / rollback', /Migration/.test(forbidden) && /rollback/.test(forbidden))
  check('停止策略条目 ≥ 6', SPEC.stopPolicy.length >= 6, String(SPEC.stopPolicy.length))

  // ---------------------------------------------------------------- 交叉核对：0004 幂等实现
  const m0001 = await read('../migrations/20261121000100_init_schema.sql')
  const m0004 = await read('../migrations/20261122000100_resource_idempotency.sql')
  const m0005 = await read('../migrations/20261123000100_resource_writer_security.sql')
  const m0002 = await read('../migrations/20261121000200_rls_policies.sql')
  const bootstrap = await read('./pg/lib/bootstrap.sql')

  check(
    '0004 的唯一索引确实建在 (user_id, request_id)',
    /create unique index resources_user_request_unique\s+on public\.resources \(user_id, request_id\)/i.test(m0004),
  )
  check('0004 存在 PT409 分支与指定文案', /PT409/.test(m0004) && /request_id already used with different payload/.test(m0004))
  check('0004 的幂等标记 GUC 名与 SPEC 断言一致', /app\.resource_create_v2/.test(m0004) && /app\.resource_create_v2/.test(SPEC.steps.map((s) => s.sql).join('\n')))
  check(
    '0004 的两个触发器都在',
    /resources_request_insert_guard/.test(m0004) && /resources_request_identity_immutable/.test(m0004),
  )
  check('0004 触发器文案与 SPEC 的 R5b 记录口径一致', /request fields are managed by create_resource_v2/.test(m0004))
  check('0004 的 create_resource_v2 从 auth.uid() 取主体（不接受 user_id 入参）', /v_user uuid := auth\.uid\(\)/.test(m0004))
  check(
    '0004 的签名不含 user_id 参数',
    /create or replace function public\.create_resource_v2\(\s*p_title text,/.test(m0004) && !/create or replace function public\.create_resource_v2\([^)]*p_user/.test(m0004),
  )

  // ---------------------------------------------------------------- 交叉核对：0005 列级 ACL
  check('0005 先 revoke insert, update on resources from authenticated', /revoke insert, update on public\.resources from authenticated/.test(m0005))
  const insertGrant = m0005.match(/grant insert \(([^)]*)\)\s*\n\s*on public\.resources to authenticated/)
  check('0005 重新授予 authenticated 的 INSERT 列清单存在', Boolean(insertGrant))
  check(
    '0005 的 INSERT 列清单不含 request_id / request_fingerprint',
    Boolean(insertGrant) && !/request_id|request_fingerprint/.test(insertGrant[1]),
    insertGrant ? insertGrant[1].replace(/\s+/g, ' ') : 'n/a',
  )
  const updateGrant = m0005.match(/grant update \(([^)]*)\)\s*\n\s*on public\.resources to authenticated/)
  check('0005 的 UPDATE 列清单存在且不含幂等字段', Boolean(updateGrant) && !/request_id|request_fingerprint/.test(updateGrant[1]))
  check(
    '0005 只 revoke insert,update（DELETE 仍是表级授权，SPEC 的 R3b 依赖这一点）',
    !/revoke [^;]*delete[^;]*on public\.resources from authenticated/i.test(m0005),
  )

  // ---------------------------------------------------------------- 交叉核对：0001 / 0002 约束与策略
  check('0001 存在跨用户分类引用的触发器文案', /category does not belong to the current user/.test(m0001))
  check('0001 存在复合外键 resources_category_owner_fk', /resources_category_owner_fk/.test(m0001))
  check(
    '0001 的 tags 唯一索引包含 user_id（同名标签可按用户共存）',
    /create unique index tags_user_name_unique[\s\S]{0,120}user_id/.test(m0001),
  )
  check('0001 的 profile 由 on_auth_user_created 生成', /on_auth_user_created/.test(m0001) && /handle_new_user/.test(m0001))
  for (const policy of ['resources_select_own', 'resources_update_own', 'resources_delete_own', 'resource_tags_insert_own', 'profiles_select_own']) {
    check(`0002 存在策略 ${policy}`, m0002.includes(policy))
  }

  // ---------------------------------------------------------------- 交叉核对：bootstrap 身份基座
  check(
    'bootstrap 的 auth.uid() 读取的 GUC 与 SPEC.claimGuc 一致',
    bootstrap.includes(`current_setting('${NAMESPACE.claimGuc}', true)`) && NAMESPACE.claimGuc === 'request.jwt.claim.sub',
    NAMESPACE.claimGuc,
  )
  check('bootstrap 声明 authenticator 为 LOGIN + NOINHERIT', /'authenticator',\s+true,\s+false,/.test(bootstrap))
  check('bootstrap 把三个应用角色授予 authenticator（SET 路径）', /grant anon, authenticated, service_role to authenticator/.test(bootstrap))
  check(
    'bootstrap 期望 authenticator 无 auth schema USAGE / auth.uid() EXECUTE（R0c 的依据）',
    /'authenticator','schema',\s+'auth',\s+'USAGE',\s+false/.test(bootstrap) &&
      /'authenticator','function', 'auth\.uid\(\)',\s+'EXECUTE',\s+false/.test(bootstrap),
  )
  check(
    'bootstrap 明确 authenticated 为 NOLOGIN（只能由 authenticator 切换进入）',
    /'authenticated',\s+false,\s+true,/.test(bootstrap),
  )

  // ---------------------------------------------------------------- 第二轮审查修订：信任边界
  const tb = SPEC.trustBoundary ?? {}
  check('SPEC 声明信任边界（trustBoundary）', Boolean(SPEC.trustBoundary))
  check(
    'trustBoundary 指出 claim 来自自定义 GUC、且会话可自行设置（不是 "被库拒绝的攻击"）',
    /request\.jwt\.claim\.sub/.test(tb.claimSource ?? '') &&
      /任何能登录的会话都可以设置/.test(tb.honestStatement ?? ''),
  )
  check(
    'trustBoundary 明确"原始会话可设 GUC，但不是被库拒绝的攻击"',
    /可以设置/.test(tb.honestStatement ?? '') && /禁止/.test(tb.honestStatement ?? ''),
  )
  check(
    'trustBoundary 把验签/claim 注入归给可信层（PostgREST / Supabase），并标为本轮未验证',
    /PostgREST/.test(tb.whoOwnsVerification ?? '') && /未验证/.test(tb.whoOwnsVerification ?? ''),
  )
  check(
    'trustBoundary 声明 authenticator 是内部凭据、不得给普通 APP 用户',
    /内部/.test(tb.credentialWarning ?? '') && /不得下发给普通 APP 用户/.test(tb.credentialWarning ?? ''),
  )
  check(
    'trustBoundary 说明 A/B 会话是在模拟可信层（不是演示客户端可伪造身份）',
    /模拟可信层/.test(tb.harnessNote ?? ''),
  )

  const outOfScope = SPEC.outOfScope ?? []
  check('SPEC 有 outOfScope（明确未覆盖项）清单', Array.isArray(outOfScope) && outOfScope.length >= 4, String(outOfScope.length))
  check(
    'outOfScope 含 JWT 伪造 / 客户端改 claim / PostgREST 三项',
    outOfScope.some((x) => /JWT/.test(x)) && outOfScope.some((x) => /claim/.test(x)) && outOfScope.some((x) => /PostgREST/.test(x)),
  )
  check(
    'outOfScope 明确"并发 request_id"未覆盖且不得声称已验证',
    outOfScope.some((x) => /并发/.test(x) && /request_id/.test(x) && /未覆盖/.test(x)),
  )

  // 断言层面：不得存在"改 claim 必须失败"这种数据库层断言
  check(
    '没有断言把「会话 claim 被改写」当作数据库层拒绝来断言',
    assertions.every((a) => !/claim/i.test(a.name) && !/(改|伪造).{0,6}claim/i.test(a.onFail ?? '')),
  )
  check(
    'R5 组覆盖四类必须保留的检查（RLS 归属 / ACL 或触发器 / RPC 无入参 / 主体= auth.uid()）',
    ['R5a', 'R5b', 'R5d'].every((id) => assertions.some((a) => a.id === id)) &&
      /user_id/.test(assertions.find((a) => a.id === 'R5d').expect) &&
      /auth\.uid\(\)/.test(assertions.find((a) => a.id === 'R5d').expect) &&
      /row-level security/.test(assertions.find((a) => a.id === 'R5a').expect) &&
      /ACL/.test(assertions.find((a) => a.id === 'R5b').expect),
  )
  check(
    'R5d 明确要求"返回主体 = 可信 auth.uid()"（而不是任意调用者声明值）',
    /可信/.test(assertions.find((a) => a.id === 'R5d').expect),
  )

  // ---------------------------------------------------------------- 第二轮审查修订：双会话纪律
  const discipline = SPEC.sessionDiscipline ?? []
  check('SPEC 有 sessionDiscipline（双会话执行纪律）', Array.isArray(discipline) && discipline.length === 8, String(discipline.length))
  const dText = discipline.join('\n')
  for (const [label, pattern] of [
    ['独立数据库连接', /独立数据库连接/],
    ['各自设置可信 claim', /只设置\*\*自己的\*\*可信测试 claim|自己的可信测试 claim/],
    ['O 只做前置/fixture/只读', /只负责前置快照、fixture 管理与最终\*\*只读\*\*核验|只读\*\*核验/],
    ['隔离断言由 A/B 自身会话执行', /必须由 A\/B \*\*自身会话\*\*执行/],
    ['预期错误独立捕获（防 25P02 污染）', /25P02|savepoint/],
    ['唯一 RUN 前缀', /RUN/],
    ['清理不得由 O 代替 A/B', /不得\*\*代替|不得.*代替 A\/B/],
    ['异常即停止并保留现场', /立即停止并保留现场/],
  ]) {
    check(`sessionDiscipline 覆盖：${label}`, pattern.test(dText))
  }

  // ---------------------------------------------------------------- 第二轮审查修订：P0 六项 + 回滚态处置
  const p0 = SPEC.preconditions.find((p) => p.id === 'P0')
  const p0Text = `${p0.name}\n${p0.expect}\n${p0.note}`
  for (const [label, pattern] of [
    ['reverted_at IS NULL', /reverted_at IS NULL/],
    ['属主 prh_resource_writer', /prh_resource_writer/],
    ['prosecdef = true', /prosecdef = true/],
    ['search_path 为空', /search_path=""/],
    ['21 条策略与预期一致', /21 条/],
    ['writer 必要权限与迁移后状态一致', /writer 权限|writer.*权限/],
  ]) {
    check(`P0 明确要求：${label}`, pattern.test(p0Text))
  }
  check('P0 规定回滚态必须停止、本轮不重放 0005', /本轮不重放 0005/.test(p0.note) && /停止/.test(p0.note))
  check('P0 规定重放 0005 需下一轮单独授权', /单独授权/.test(p0.note))

  // ---------------------------------------------------------------- 第二轮审查修订：禁止项与停止条
  const forbiddenText = SPEC.forbidden.join('\n')
  check(
    '禁止项：不得把「改 claim」写成「伪造 JWT 被库拒绝」',
    /不得把/.test(forbiddenText) && /request\.jwt\.claim\.sub/.test(forbiddenText),
  )
  check('禁止项：不得泄露 / 下发 authenticator 凭据', /authenticator 的口令/.test(forbiddenText) && /不得下发给普通 APP 用户/.test(forbiddenText))
  check('stopPolicy 含"身份声明异常即停止"', SPEC.stopPolicy.some((s) => /身份声明异常/.test(s)))
  check('stopPolicy 含"把改 claim 当依据 → 退回审查"', SPEC.stopPolicy.some((s) => /claim/.test(s) && /审查/.test(s)))

  // ---------------------------------------------------------------- 纪律：SPEC 不承载执行结论
  check(
    'SPEC 未声明任何已执行结论（无 L2 证据字样）',
    !/已执行|PASS（真实/.test(JSON.stringify(SPEC.runnerSupport)) && SPEC.runnerSupport.supported === true,
  )
  const specSource = await read('./pg/scenarios/06-dual-user.mjs')
  const importLines = specSource.match(/^import .*$/gm) ?? []
  check(
    '场景文件只有一条 import，且只指向 _kit（无数据库 / 子进程依赖）',
    importLines.length === 1 && /from '\.\/_kit\.mjs'/.test(importLines[0]),
    importLines.join(' | '),
  )
  check('场景文件不含 require / 动态 import / process.env', !/\brequire\(|await import\(|process\.env/.test(specSource))
  check('场景文件不实例化数据库客户端', !/new PGlite|createClient\(/.test(specSource))
  check('场景文件不含 sudo 提权调用', !/sudo -u postgres/.test(specSource))
} catch (error) {
  check('套件未抛出异常', false, String(error && error.message))
  console.error(error)
}

const failed = results.filter((r) => !r.ok)
console.log('')
console.log(`${results.length - failed.length}/${results.length} checks passed`)
if (failed.length > 0) {
  process.exitCode = 1
}